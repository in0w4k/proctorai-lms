import asyncio
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from backend.api.proctoring import _get_active_student_attempt, record_violation
from backend.core.auth import require_roles
from backend.core.dependencies import get_audio_service
from backend.core.logger import logger
from backend.database.models import User
from backend.database.session import get_async_session
from backend.schemas.dtos import AudioProctoringResponse
from backend.services.audio_service import AudioService

router = APIRouter(prefix="/proctoring", tags=["Audio Proctoring"])


@router.post("/analyze-audio", response_model=AudioProctoringResponse)
async def analyze_audio_endpoint(
    file: UploadFile = File(...),
    attempt_id: int = Form(...),
    question_id: Optional[int] = Form(default=None),
    current_user: User = Depends(require_roles("student")),
    db: AsyncSession = Depends(get_async_session),
    audio_svc: AudioService = Depends(get_audio_service),
):
    attempt = await _get_active_student_attempt(db, attempt_id, current_user.id)
    audio_bytes = await file.read()
    if not audio_bytes:
        return AudioProctoringResponse(
            status="success",
            speech_detected=False,
            vad_triggered=False,
            text="",
            trust_score=attempt.trust_score,
        )

    try:
        if hasattr(audio_svc, "analyze_audio"):
            analysis = await asyncio.to_thread(audio_svc.analyze_audio, audio_bytes)
            transcribed_text = analysis.get("text", "")
            vad_triggered = bool(analysis.get("vad_triggered", False))
        else:
            transcribed_text = await asyncio.to_thread(audio_svc.transcribe_audio, audio_bytes)
            vad_triggered = bool(transcribed_text)
    except Exception as exc:
        logger.error(f"Ошибка распознавания аудио для попытки {attempt.id}: {exc}")
        raise HTTPException(status_code=500, detail="Ошибка обработки аудио")

    speech_detected = bool(transcribed_text)
    if speech_detected:
        await record_violation(
            db,
            attempt,
            "SPEECH_DETECTED",
            details=transcribed_text,
            question_id=question_id,
        )
        await db.commit()
        logger.info(
            f"[АУДИО-НАРУШЕНИЕ] student={current_user.id} attempt={attempt.id}: {transcribed_text}"
        )

    return AudioProctoringResponse(
        status="success",
        speech_detected=speech_detected,
        vad_triggered=vad_triggered,
        text=transcribed_text,
        trust_score=attempt.trust_score,
    )
