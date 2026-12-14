import asyncio
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from jwt import PyJWTError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from backend.core.auth import require_roles
from backend.core.constants import VIOLATION_META
from backend.core.dependencies import (
    get_face_id_service,
    get_s3_service,
    get_vision_service,
)
from backend.core.logger import logger
from backend.core.security import decode_access_token
from backend.database.models import ExamAttempt, User, ViolationLog
from backend.database.session import async_session_maker, get_async_session
from backend.schemas.dtos import (
    CalibrateRequest,
    CalibrateResponse,
    FrameRequest,
    FrameWarning,
    PreflightCheckRequest,
    ProctoringResponse,
)
from backend.services.face_id_service import FaceIdService
from backend.services.s3_service import S3Service
from backend.services.vision_service import VisionService
from backend.utils.image_utils import decode_base64_to_cv2, encode_cv2_to_jpeg

router = APIRouter(prefix="/proctoring", tags=["Video Proctoring"])
ws_router = APIRouter(tags=["WebSocket Proctoring"])

# Per-attempt frame counter & mismatch streak for periodic ArcFace verification
_attempt_frame_counts: Dict[int, int] = {}
_attempt_id_mismatch_streaks: Dict[int, int] = {}


def clear_proctoring_attempt_cache(attempt_id: int) -> None:
    _attempt_frame_counts.pop(attempt_id, None)
    _attempt_id_mismatch_streaks.pop(attempt_id, None)


async def record_violation(
    db: AsyncSession,
    attempt: ExamAttempt,
    violation_type: str,
    details: Optional[str] = None,
    screenshot_url: Optional[str] = None,
    question_id: Optional[int] = None,
) -> ViolationLog:
    meta = VIOLATION_META.get(violation_type, {"weight": 10, "severity": "medium"})
    log = ViolationLog(
        attempt_id=attempt.id,
        user_id=attempt.user_id,
        exam_id=attempt.exam_id,
        question_id=question_id,
        violation_type=violation_type,
        severity=meta["severity"],
        details=details,
        screenshot_url=screenshot_url,
    )
    db.add(log)
    attempt.trust_score = max(0, attempt.trust_score - meta["weight"])
    return log


async def _get_active_student_attempt(
    db: AsyncSession, attempt_id: int, student_id: int
) -> ExamAttempt:
    res = await db.execute(
        select(ExamAttempt)
        .where(ExamAttempt.id == attempt_id, ExamAttempt.user_id == student_id)
        .options(selectinload(ExamAttempt.exam))
    )
    attempt = res.scalars().first()
    if not attempt:
        raise HTTPException(status_code=404, detail="Попытка не найдена")
    if attempt.status != "in_progress":
        raise HTTPException(status_code=400, detail="Попытка уже завершена")
    return attempt


async def _process_attempt_frame(
    db: AsyncSession,
    attempt: ExamAttempt,
    user: User,
    image_base64: str,
    question_id: Optional[int],
    vision_svc: VisionService,
    face_id_svc: FaceIdService,
    s3_service: S3Service,
) -> ProctoringResponse:
    img_np = decode_base64_to_cv2(image_base64)
    result = await asyncio.to_thread(vision_svc.process_frame, img_np, attempt.id)
    warnings = list(result["warnings"])

    identity_similarity: Optional[float] = None
    frame_idx = _attempt_frame_counts.get(attempt.id, 0) + 1
    _attempt_frame_counts[attempt.id] = frame_idx

    if (
        user.face_embedding
        and face_id_svc.available
        and result["person_count"] >= 1
        and (frame_idx == 1 or frame_idx % 5 == 0)
    ):
        face_res = await asyncio.to_thread(
            face_id_svc.verify_face, img_np, user.face_embedding
        )
        if face_res["checked"]:
            identity_similarity = face_res["similarity"]
            if not face_res["verified"]:
                streak = _attempt_id_mismatch_streaks.get(attempt.id, 0) + 1
                _attempt_id_mismatch_streaks[attempt.id] = streak
                if streak >= 2:
                    warnings.append(
                        {
                            "type": "IDENTITY_MISMATCH",
                            "details": f"Лицо в кадре не совпадает с эталоном (сходство {round((identity_similarity or 0.0) * 100, 1)}%)",
                        }
                    )
            else:
                _attempt_id_mismatch_streaks[attempt.id] = 0

    if warnings:
        screenshot_url: Optional[str] = None
        try:
            jpeg_bytes = await asyncio.to_thread(encode_cv2_to_jpeg, img_np)
            screenshot_url = await asyncio.to_thread(
                s3_service.upload_file,
                jpeg_bytes,
                "frame.jpg",
                "image/jpeg",
                f"violations/{attempt.id}",
            )
        except Exception as exc:
            logger.warning(f"Не удалось сохранить скриншот нарушения в S3: {exc}")

        for w in warnings:
            await record_violation(
                db,
                attempt,
                w["type"],
                details=w.get("details"),
                screenshot_url=screenshot_url,
                question_id=question_id,
            )
        await db.commit()

    return ProctoringResponse(
        status="success",
        person_count=result["person_count"],
        head_direction=result["head_direction"],
        gaze_direction=result.get("gaze_direction", "Center"),
        mouth_open=result.get("mouth_open", False),
        identity_similarity=identity_similarity,
        warnings=[FrameWarning(**w) for w in warnings],
        trust_score=attempt.trust_score,
    )


@router.post("/preflight-check", response_model=CalibrateResponse)
async def preflight_check(
    request: PreflightCheckRequest,
    current_user: User = Depends(require_roles("student")),
    vision_svc: VisionService = Depends(get_vision_service),
    face_id_svc: FaceIdService = Depends(get_face_id_service),
):
    try:
        img_np = decode_base64_to_cv2(request.image_base64)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    result = await asyncio.to_thread(vision_svc.check_preflight, img_np)

    identity_verified: Optional[bool] = None
    identity_similarity: Optional[float] = None
    if result["calibrated"] and current_user.face_embedding and face_id_svc.available:
        face_res = await asyncio.to_thread(
            face_id_svc.verify_face, img_np, current_user.face_embedding
        )
        if face_res["checked"]:
            identity_verified = face_res["verified"]
            identity_similarity = face_res["similarity"]
            if not face_res["verified"]:
                result["calibrated"] = False
                result["message"] = (
                    f"Лицо не совпадает с вашим профилем Face ID (сходство {round((identity_similarity or 0.0) * 100, 1)}%)."
                )

    return CalibrateResponse(
        **result,
        identity_verified=identity_verified,
        identity_similarity=identity_similarity,
    )


@router.post("/calibrate", response_model=CalibrateResponse)
async def calibrate_posture(
    request: CalibrateRequest,
    current_user: User = Depends(require_roles("student")),
    db: AsyncSession = Depends(get_async_session),
    vision_svc: VisionService = Depends(get_vision_service),
):
    attempt = await _get_active_student_attempt(db, request.attempt_id, current_user.id)
    try:
        img_np = decode_base64_to_cv2(request.image_base64)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    result = await asyncio.to_thread(vision_svc.calibrate_attempt, img_np, attempt.id)
    return CalibrateResponse(**result)


@router.post("/analyze-frame", response_model=ProctoringResponse)
async def analyze_frame_endpoint(
    request: FrameRequest,
    current_user: User = Depends(require_roles("student")),
    db: AsyncSession = Depends(get_async_session),
    vision_svc: VisionService = Depends(get_vision_service),
    face_id_svc: FaceIdService = Depends(get_face_id_service),
    s3_service: S3Service = Depends(get_s3_service),
):
    attempt = await _get_active_student_attempt(db, request.attempt_id, current_user.id)
    try:
        return await _process_attempt_frame(
            db,
            attempt,
            current_user,
            request.image_base64,
            request.question_id,
            vision_svc,
            face_id_svc,
            s3_service,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@ws_router.websocket("/ws/proctoring/{attempt_id}")
async def proctoring_websocket(
    websocket: WebSocket,
    attempt_id: int,
):
    token = websocket.query_params.get("token")
    if not token:
        await websocket.close(code=4001)
        return

    try:
        payload = decode_access_token(token)
        user_id = int(payload.get("sub"))
    except (PyJWTError, TypeError, ValueError):
        await websocket.close(code=4001)
        return

    async with async_session_maker() as db:
        user = await db.get(User, user_id)
        if not user or not user.is_active or user.role != "student":
            await websocket.close(code=4003)
            return
        attempt = await db.get(ExamAttempt, attempt_id)
        if not attempt or attempt.user_id != user.id or attempt.status != "in_progress":
            await websocket.close(code=4004)
            return

    await websocket.accept()
    vision_svc = get_vision_service()
    face_id_svc = get_face_id_service()
    s3_service = get_s3_service()

    try:
        while True:
            msg: Dict[str, Any] = await websocket.receive_json()
            msg_type = msg.get("type")

            async with async_session_maker() as db:
                user = await db.get(User, user_id)
                attempt = await db.get(ExamAttempt, attempt_id)
                if not user or not attempt or attempt.status != "in_progress":
                    await websocket.send_json({"type": "closed", "reason": "attempt_inactive"})
                    await websocket.close(code=4004)
                    return

                if msg_type == "frame":
                    image_b64 = msg.get("image_base64", "")
                    q_id = msg.get("question_id")
                    try:
                        resp = await _process_attempt_frame(
                            db,
                            attempt,
                            user,
                            image_b64,
                            int(q_id) if q_id is not None else None,
                            vision_svc,
                            face_id_svc,
                            s3_service,
                        )
                        await websocket.send_json(
                            {"type": "frame_result", **resp.model_dump(mode="json")}
                        )
                    except ValueError as exc:
                        await websocket.send_json({"type": "error", "detail": str(exc)})

                elif msg_type == "event":
                    v_type = msg.get("violation_type")
                    if v_type in VIOLATION_META:
                        q_id = msg.get("question_id")
                        await record_violation(
                            db,
                            attempt,
                            v_type,
                            details=msg.get("details"),
                            question_id=int(q_id) if q_id is not None else None,
                        )
                        await db.commit()
                        await websocket.send_json(
                            {"type": "event_ack", "trust_score": attempt.trust_score}
                        )

                elif msg_type == "telemetry":
                    timings = msg.get("question_timings")
                    if isinstance(timings, dict):
                        merged = dict(attempt.question_timings or {})
                        for k, v in timings.items():
                            if isinstance(v, dict):
                                merged[str(k)] = v
                        attempt.question_timings = merged
                        await db.commit()
                    await websocket.send_json({"type": "telemetry_ack"})
    except WebSocketDisconnect:
        return
