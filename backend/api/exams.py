import random
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Tuple, Union

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from backend.core.auth import (
    ensure_course_manage_access,
    ensure_student_course_access,
    get_current_user,
    require_roles,
)
from backend.core.constants import calculate_grade
from backend.core.dependencies import get_vision_service
from backend.database.models import (
    Course,
    Exam,
    ExamAttempt,
    Question,
    User,
    ViolationLog,
    course_groups,
)
from backend.database.session import get_async_session
from backend.schemas.db_schema import (
    AttemptAnswersPatch,
    AttemptSessionResponse,
    AttemptSubmitRequest,
    AttemptSubmitResponse,
    ExamAdminResponse,
    ExamCreate,
    ExamStudentListItem,
    ExamUpdate,
    QuestionAdminResponse,
    QuestionStudentResponse,
    StudentAttemptSummary,
)
from backend.services.behavior_service import score_attempt_behavior
from backend.services.psychometrics_service import analyze_exam_quality
from backend.services.vision_service import VisionService

router = APIRouter(prefix="/exams", tags=["Exams"])
attempts_router = APIRouter(prefix="/attempts", tags=["Exam Attempts"])


def _ensure_aware(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _grade_answers(questions: List[Question], answers: Dict[str, int]) -> Tuple[int, int, int]:
    total_questions = len(questions)
    if total_questions == 0:
        return 0, 0, 0

    total_points = sum(max(1, q.points) for q in questions)
    earned_points = 0
    correct_count = 0

    for q in questions:
        raw_ans = answers.get(str(q.id))
        if raw_ans is None and q.id in answers:  # defensive
            raw_ans = answers.get(q.id)
        if raw_ans is not None:
            try:
                if int(raw_ans) == q.correct_option_index:
                    correct_count += 1
                    earned_points += max(1, q.points)
            except (TypeError, ValueError):
                pass

    score_pct = int(round((earned_points / total_points) * 100)) if total_points > 0 else 0
    return score_pct, correct_count, total_questions


def _serialize_admin_exam(exam: Exam) -> ExamAdminResponse:
    questions = sorted(exam.questions or [], key=lambda q: (q.order_index, q.id))
    return ExamAdminResponse(
        id=exam.id,
        course_id=exam.course_id,
        course_code=exam.course.code if exam.course else None,
        course_title=exam.course.title if exam.course else None,
        title=exam.title,
        description=exam.description,
        exam_type=exam.exam_type,
        duration_minutes=exam.duration_minutes,
        passing_score=exam.passing_score,
        max_attempts=exam.max_attempts,
        proctoring_enabled=exam.proctoring_enabled,
        shuffle_questions=exam.shuffle_questions,
        is_published=exam.is_published,
        available_from=exam.available_from,
        available_until=exam.available_until,
        created_at=exam.created_at,
        questions=[QuestionAdminResponse.model_validate(q) for q in questions],
    )


def _serialize_student_exam_item(
    exam: Exam, user_attempts: List[ExamAttempt]
) -> ExamStudentListItem:
    sorted_atts = sorted(user_attempts, key=lambda a: a.started_at, reverse=True)
    non_invalidated = [a for a in sorted_atts if a.status != "invalidated"]
    in_prog = next((a for a in sorted_atts if a.status == "in_progress"), None)
    latest = sorted_atts[0] if sorted_atts else None
    latest_summary = None
    if latest:
        letter, _ = calculate_grade(latest.score)
        latest_summary = StudentAttemptSummary(
            id=latest.id,
            status=latest.status,
            review_status=latest.review_status,
            score=latest.score,
            letter_grade=letter,
            trust_score=latest.trust_score,
            started_at=latest.started_at,
            submitted_at=latest.submitted_at,
        )
    return ExamStudentListItem(
        id=exam.id,
        course_id=exam.course_id,
        course_code=exam.course.code if exam.course else None,
        course_title=exam.course.title if exam.course else None,
        title=exam.title,
        description=exam.description,
        exam_type=exam.exam_type,
        duration_minutes=exam.duration_minutes,
        passing_score=exam.passing_score,
        max_attempts=exam.max_attempts,
        proctoring_enabled=exam.proctoring_enabled,
        is_published=exam.is_published,
        available_from=exam.available_from,
        available_until=exam.available_until,
        questions_count=len(exam.questions or []),
        attempts_used=len(non_invalidated),
        in_progress_attempt_id=in_prog.id if in_prog else None,
        latest_attempt=latest_summary,
        created_at=exam.created_at,
    )


def _build_session_response(
    attempt: ExamAttempt, exam: Exam, shuffle: bool = False
) -> AttemptSessionResponse:
    now = datetime.now(timezone.utc)
    expires_at = _ensure_aware(attempt.expires_at)
    remaining_seconds = (
        max(0, int((expires_at - now).total_seconds())) if expires_at is not None else None
    )
    questions = sorted(exam.questions or [], key=lambda q: (q.order_index, q.id))
    if shuffle and len(questions) > 1:
        rng = random.Random(attempt.id)
        questions = list(questions)
        rng.shuffle(questions)

    return AttemptSessionResponse(
        attempt_id=attempt.id,
        exam_id=exam.id,
        course_id=exam.course_id,
        exam_title=exam.title,
        exam_type=exam.exam_type,
        duration_minutes=exam.duration_minutes,
        passing_score=exam.passing_score,
        proctoring_enabled=exam.proctoring_enabled,
        status=attempt.status,
        started_at=attempt.started_at,
        expires_at=attempt.expires_at,
        remaining_seconds=remaining_seconds,
        trust_score=attempt.trust_score,
        answers={str(k): int(v) for k, v in (attempt.answers or {}).items()},
        questions=[QuestionStudentResponse.model_validate(q) for q in questions],
    )


async def _finalize_attempt(
    db: AsyncSession,
    attempt: ExamAttempt,
    exam: Exam,
    answers: Dict[str, int],
    question_timings: Optional[Dict[str, dict]] = None,
    forced_status: Optional[str] = None,
    vision_svc: Optional[VisionService] = None,
) -> ExamAttempt:
    from backend.api.proctoring import clear_proctoring_attempt_cache

    now = datetime.now(timezone.utc)
    questions = list(exam.questions or [])
    norm_answers = {str(k): int(v) for k, v in (answers or {}).items() if v is not None}
    score_pct, correct_count, total_questions = _grade_answers(questions, norm_answers)

    if question_timings:
        merged_timings = dict(attempt.question_timings or {})
        for k, v in question_timings.items():
            if isinstance(v, dict):
                merged_timings[str(k)] = v
        attempt.question_timings = merged_timings

    expires_at = _ensure_aware(attempt.expires_at)
    final_status = forced_status
    if not final_status:
        if expires_at is not None and now > expires_at + timedelta(seconds=60):
            final_status = "expired"
        else:
            final_status = "submitted"

    attempt.answers = norm_answers
    attempt.score = score_pct
    attempt.correct_count = correct_count
    attempt.total_questions = total_questions
    attempt.status = final_status
    attempt.submitted_at = now

    # Load violations for this attempt and compute behavioral anomaly metrics
    v_res = await db.execute(
        select(ViolationLog).where(ViolationLog.attempt_id == attempt.id)
    )
    attempt_violations = list(v_res.scalars().all())
    attempt.behavioral_metrics = score_attempt_behavior(attempt, attempt_violations)

    await db.commit()
    await db.refresh(attempt)

    clear_proctoring_attempt_cache(attempt.id)
    if vision_svc is not None:
        vision_svc.clear_attempt(attempt.id)
    return attempt


@router.get("", response_model=Union[List[ExamAdminResponse], List[ExamStudentListItem]])
async def get_exams(
    course_id: Optional[int] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_async_session),
):
    stmt = (
        select(Exam)
        .join(Course, Exam.course_id == Course.id)
        .options(selectinload(Exam.course), selectinload(Exam.questions))
        .order_by(Exam.created_at.desc())
    )
    if course_id is not None:
        stmt = stmt.where(Exam.course_id == course_id)

    if current_user.role == "teacher":
        stmt = stmt.where(Course.teacher_id == current_user.id)
    elif current_user.role == "student":
        if current_user.group_id is None:
            return []
        stmt = (
            stmt.join(course_groups, Course.id == course_groups.c.course_id)
            .where(course_groups.c.group_id == current_user.group_id)
            .where(Exam.is_published.is_(True))
        )

    res = await db.execute(stmt)
    exams = res.scalars().unique().all()

    if current_user.role in ("admin", "teacher"):
        return [_serialize_admin_exam(e) for e in exams]

    attempts_map: dict[int, List[ExamAttempt]] = {}
    if exams:
        exam_ids = [e.id for e in exams]
        att_res = await db.execute(
            select(ExamAttempt).where(
                ExamAttempt.user_id == current_user.id,
                ExamAttempt.exam_id.in_(exam_ids),
            )
        )
        for att in att_res.scalars().all():
            attempts_map.setdefault(att.exam_id, []).append(att)

    return [_serialize_student_exam_item(e, attempts_map.get(e.id, [])) for e in exams]


@router.get("/{exam_id}", response_model=Union[ExamAdminResponse, ExamStudentListItem])
async def get_exam_detail(
    exam_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_async_session),
):
    res = await db.execute(
        select(Exam)
        .where(Exam.id == exam_id)
        .options(
            selectinload(Exam.course).selectinload(Course.groups),
            selectinload(Exam.questions),
        )
    )
    exam = res.scalars().first()
    if not exam:
        raise HTTPException(status_code=404, detail="Экзамен не найден")

    if current_user.role in ("admin", "teacher"):
        ensure_course_manage_access(exam.course, current_user)
        return _serialize_admin_exam(exam)

    ensure_student_course_access(exam.course, current_user)
    if not exam.is_published:
        raise HTTPException(status_code=404, detail="Экзамен не опубликован")

    att_res = await db.execute(
        select(ExamAttempt).where(
            ExamAttempt.user_id == current_user.id,
            ExamAttempt.exam_id == exam.id,
        )
    )
    return _serialize_student_exam_item(exam, list(att_res.scalars().all()))


@router.post("", response_model=ExamAdminResponse, status_code=status.HTTP_201_CREATED)
async def create_exam(
    exam_in: ExamCreate,
    current_user: User = Depends(require_roles("admin", "teacher")),
    db: AsyncSession = Depends(get_async_session),
):
    course = await db.get(Course, exam_in.course_id)
    if not course:
        raise HTTPException(status_code=404, detail="Дисциплина не найдена")
    ensure_course_manage_access(course, current_user)

    for idx, q in enumerate(exam_in.questions):
        if q.correct_option_index >= len(q.options):
            raise HTTPException(
                status_code=400,
                detail=f"Вопрос {idx + 1}: индекс правильного ответа выходит за пределы вариантов",
            )

    new_exam = Exam(
        course_id=exam_in.course_id,
        title=exam_in.title.strip(),
        description=exam_in.description,
        exam_type=exam_in.exam_type,
        duration_minutes=exam_in.duration_minutes,
        passing_score=exam_in.passing_score,
        max_attempts=exam_in.max_attempts,
        proctoring_enabled=exam_in.proctoring_enabled,
        shuffle_questions=exam_in.shuffle_questions,
        is_published=exam_in.is_published,
        available_from=exam_in.available_from,
        available_until=exam_in.available_until,
    )
    db.add(new_exam)
    await db.flush()

    for idx, q in enumerate(exam_in.questions):
        db.add(
            Question(
                exam_id=new_exam.id,
                text=q.text.strip(),
                options=q.options,
                correct_option_index=q.correct_option_index,
                media_url=q.media_url,
                points=q.points,
                order_index=q.order_index if q.order_index else idx,
            )
        )

    await db.commit()
    res = await db.execute(
        select(Exam)
        .where(Exam.id == new_exam.id)
        .options(selectinload(Exam.course), selectinload(Exam.questions))
    )
    return _serialize_admin_exam(res.scalars().first())


@router.put("/{exam_id}", response_model=ExamAdminResponse)
async def update_exam(
    exam_id: int,
    exam_in: ExamUpdate,
    current_user: User = Depends(require_roles("admin", "teacher")),
    db: AsyncSession = Depends(get_async_session),
):
    res = await db.execute(
        select(Exam)
        .where(Exam.id == exam_id)
        .options(selectinload(Exam.course), selectinload(Exam.questions))
    )
    exam = res.scalars().first()
    if not exam:
        raise HTTPException(status_code=404, detail="Экзамен не найден")
    ensure_course_manage_access(exam.course, current_user)

    if exam_in.course_id is not None and exam_in.course_id != exam.course_id:
        new_course = await db.get(Course, exam_in.course_id)
        if not new_course:
            raise HTTPException(status_code=404, detail="Дисциплина не найдена")
        ensure_course_manage_access(new_course, current_user)
        exam.course_id = exam_in.course_id

    for field in (
        "title",
        "description",
        "exam_type",
        "duration_minutes",
        "passing_score",
        "max_attempts",
        "proctoring_enabled",
        "shuffle_questions",
        "is_published",
        "available_from",
        "available_until",
    ):
        val = getattr(exam_in, field)
        if field in exam_in.model_fields_set and val is not None:
            setattr(exam, field, val.strip() if isinstance(val, str) and field == "title" else val)
        elif field in exam_in.model_fields_set and field in ("description", "available_from", "available_until"):
            setattr(exam, field, val)

    if exam_in.questions is not None:
        for idx, q in enumerate(exam_in.questions):
            if q.correct_option_index >= len(q.options):
                raise HTTPException(
                    status_code=400,
                    detail=f"Вопрос {idx + 1}: индекс правильного ответа выходит за пределы вариантов",
                )

        existing_map = {q.id: q for q in exam.questions}
        keep_ids = set()
        for idx, q in enumerate(exam_in.questions):
            if q.id and q.id in existing_map:
                existing_q = existing_map[q.id]
                existing_q.text = q.text.strip()
                existing_q.options = q.options
                existing_q.correct_option_index = q.correct_option_index
                existing_q.media_url = q.media_url
                existing_q.points = q.points
                existing_q.order_index = idx
                keep_ids.add(existing_q.id)
            else:
                new_q = Question(
                    exam_id=exam.id,
                    text=q.text.strip(),
                    options=q.options,
                    correct_option_index=q.correct_option_index,
                    media_url=q.media_url,
                    points=q.points,
                    order_index=idx,
                )
                db.add(new_q)

        to_delete_ids = [qid for qid in existing_map if qid not in keep_ids]
        if to_delete_ids:
            await db.execute(delete(Question).where(Question.id.in_(to_delete_ids)))

    await db.commit()
    res = await db.execute(
        select(Exam)
        .where(Exam.id == exam.id)
        .options(selectinload(Exam.course), selectinload(Exam.questions))
    )
    return _serialize_admin_exam(res.scalars().first())


@router.delete("/{exam_id}")
async def delete_exam(
    exam_id: int,
    current_user: User = Depends(require_roles("admin", "teacher")),
    db: AsyncSession = Depends(get_async_session),
):
    res = await db.execute(
        select(Exam).where(Exam.id == exam_id).options(selectinload(Exam.course))
    )
    exam = res.scalars().first()
    if not exam:
        raise HTTPException(status_code=404, detail="Экзамен не найден")
    ensure_course_manage_access(exam.course, current_user)

    await db.delete(exam)
    await db.commit()
    return {"status": "success", "message": "Экзамен удалён"}


@router.post("/{exam_id}/start", response_model=AttemptSessionResponse)
async def start_exam(
    exam_id: int,
    current_user: User = Depends(require_roles("student")),
    db: AsyncSession = Depends(get_async_session),
    vision_svc: VisionService = Depends(get_vision_service),
):
    res = await db.execute(
        select(Exam)
        .where(Exam.id == exam_id)
        .options(
            selectinload(Exam.course).selectinload(Course.groups),
            selectinload(Exam.questions),
        )
    )
    exam = res.scalars().first()
    if not exam:
        raise HTTPException(status_code=404, detail="Экзамен не найден")
    ensure_student_course_access(exam.course, current_user)

    if not exam.is_published:
        raise HTTPException(status_code=403, detail="Экзамен ещё не опубликован")

    now = datetime.now(timezone.utc)
    avail_from = _ensure_aware(exam.available_from)
    avail_until = _ensure_aware(exam.available_until)
    if avail_from and now < avail_from:
        raise HTTPException(status_code=403, detail="Экзамен ещё не открыт для прохождения")
    if avail_until and now > avail_until:
        raise HTTPException(status_code=403, detail="Срок сдачи экзамена истёк")

    if not exam.questions:
        raise HTTPException(status_code=400, detail="В экзамене пока нет вопросов")

    att_res = await db.execute(
        select(ExamAttempt)
        .where(ExamAttempt.user_id == current_user.id, ExamAttempt.exam_id == exam_id)
        .order_by(ExamAttempt.started_at.desc())
    )
    user_attempts = list(att_res.scalars().all())

    in_progress = next((a for a in user_attempts if a.status == "in_progress"), None)
    if in_progress:
        exp = _ensure_aware(in_progress.expires_at)
        if exp is None or now <= exp:
            return _build_session_response(in_progress, exam, shuffle=exam.shuffle_questions)
        await _finalize_attempt(
            db,
            in_progress,
            exam,
            in_progress.answers or {},
            forced_status="expired",
            vision_svc=vision_svc,
        )

    used_attempts = sum(1 for a in user_attempts if a.status != "invalidated")
    if used_attempts >= exam.max_attempts:
        raise HTTPException(
            status_code=403,
            detail="Лимит попыток для этого экзамена исчерпан",
        )

    expires_at = now + timedelta(minutes=exam.duration_minutes)
    new_attempt = ExamAttempt(
        user_id=current_user.id,
        exam_id=exam.id,
        status="in_progress",
        review_status="pending",
        total_questions=len(exam.questions),
        answers={},
        trust_score=100,
        started_at=now,
        expires_at=expires_at,
    )
    db.add(new_attempt)
    await db.commit()
    await db.refresh(new_attempt)
    return _build_session_response(new_attempt, exam, shuffle=exam.shuffle_questions)


@attempts_router.get("/{attempt_id}", response_model=AttemptSessionResponse)
async def get_attempt_session(
    attempt_id: int,
    current_user: User = Depends(require_roles("student")),
    db: AsyncSession = Depends(get_async_session),
):
    res = await db.execute(
        select(ExamAttempt)
        .where(ExamAttempt.id == attempt_id, ExamAttempt.user_id == current_user.id)
        .options(selectinload(ExamAttempt.exam).selectinload(Exam.questions))
    )
    attempt = res.scalars().first()
    if not attempt:
        raise HTTPException(status_code=404, detail="Попытка не найдена")
    if attempt.status != "in_progress":
        raise HTTPException(status_code=400, detail="Эта попытка уже завершена")

    return _build_session_response(attempt, attempt.exam, shuffle=attempt.exam.shuffle_questions)


@attempts_router.patch("/{attempt_id}/answers")
async def save_attempt_answers(
    attempt_id: int,
    payload: AttemptAnswersPatch,
    current_user: User = Depends(require_roles("student")),
    db: AsyncSession = Depends(get_async_session),
):
    attempt = await db.get(ExamAttempt, attempt_id)
    if not attempt or attempt.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Попытка не найдена")
    if attempt.status != "in_progress":
        raise HTTPException(status_code=400, detail="Попытка уже завершена")

    merged = dict(attempt.answers or {})
    for k, v in payload.answers.items():
        merged[str(k)] = int(v)
    attempt.answers = merged

    if payload.question_timings:
        merged_t = dict(attempt.question_timings or {})
        for k, v in payload.question_timings.items():
            if isinstance(v, dict):
                merged_t[str(k)] = v
        attempt.question_timings = merged_t

    await db.commit()
    return {"status": "saved", "answered_count": len(merged)}


@attempts_router.post("/{attempt_id}/submit", response_model=AttemptSubmitResponse)
async def submit_attempt(
    attempt_id: int,
    payload: AttemptSubmitRequest,
    current_user: User = Depends(require_roles("student")),
    db: AsyncSession = Depends(get_async_session),
    vision_svc: VisionService = Depends(get_vision_service),
):
    res = await db.execute(
        select(ExamAttempt)
        .where(ExamAttempt.id == attempt_id, ExamAttempt.user_id == current_user.id)
        .options(selectinload(ExamAttempt.exam).selectinload(Exam.questions))
    )
    attempt = res.scalars().first()
    if not attempt:
        raise HTTPException(status_code=404, detail="Попытка не найдена")
    if attempt.status != "in_progress":
        raise HTTPException(status_code=400, detail="Попытка уже завершена")

    merged_answers = dict(attempt.answers or {})
    for k, v in payload.answers.items():
        merged_answers[str(k)] = int(v)

    finalized = await _finalize_attempt(
        db,
        attempt,
        attempt.exam,
        merged_answers,
        question_timings=payload.question_timings,
        vision_svc=vision_svc,
    )
    letter, gpa_pts = calculate_grade(finalized.score)
    passed = (finalized.score or 0) >= attempt.exam.passing_score

    return AttemptSubmitResponse(
        attempt_id=finalized.id,
        exam_id=finalized.exam_id,
        status=finalized.status,
        score=finalized.score or 0,
        letter_grade=letter,
        gpa_points=gpa_pts,
        passed=passed,
        correct_count=finalized.correct_count,
        total_questions=finalized.total_questions,
        trust_score=finalized.trust_score,
        submitted_at=finalized.submitted_at,
    )


@router.get("/{exam_id}/analytics")
async def get_exam_psychometrics(
    exam_id: int,
    current_user: User = Depends(require_roles("admin", "teacher")),
    db: AsyncSession = Depends(get_async_session),
):
    res = await db.execute(
        select(Exam)
        .where(Exam.id == exam_id)
        .options(selectinload(Exam.course), selectinload(Exam.questions))
    )
    exam = res.scalars().first()
    if not exam:
        raise HTTPException(status_code=404, detail="Экзамен не найден")
    ensure_course_manage_access(exam.course, current_user)

    att_res = await db.execute(
        select(ExamAttempt).where(ExamAttempt.exam_id == exam_id)
    )
    attempts = list(att_res.scalars().all())

    v_res = await db.execute(
        select(ViolationLog).where(ViolationLog.exam_id == exam_id)
    )
    violations = list(v_res.scalars().all())

    return analyze_exam_quality(exam, list(exam.questions or []), attempts, violations)
