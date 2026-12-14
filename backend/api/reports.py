from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from backend.core.auth import ensure_course_manage_access, require_roles
from backend.core.constants import calculate_grade
from backend.database.models import Course, Exam, ExamAttempt, Group, User, ViolationLog
from backend.database.session import get_async_session
from backend.schemas.db_schema import AttemptReviewRequest

router = APIRouter(tags=["Proctoring Center & Analytics"])


def _risk_level(trust_score: int) -> str:
    if trust_score >= 80:
        return "low"
    if trust_score >= 50:
        return "medium"
    return "high"


@router.get("/proctoring/attempts")
async def list_proctoring_attempts(
    course_id: Optional[int] = Query(default=None),
    exam_id: Optional[int] = Query(default=None),
    group_id: Optional[int] = Query(default=None),
    review_status: Optional[str] = Query(default=None),
    risk_level: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("admin", "teacher")),
    db: AsyncSession = Depends(get_async_session),
):
    stmt = (
        select(ExamAttempt)
        .join(Exam, ExamAttempt.exam_id == Exam.id)
        .join(Course, Exam.course_id == Course.id)
        .join(User, ExamAttempt.user_id == User.id)
        .options(
            selectinload(ExamAttempt.user).selectinload(User.group),
            selectinload(ExamAttempt.exam).selectinload(Exam.course),
            selectinload(ExamAttempt.violations),
        )
        .order_by(ExamAttempt.started_at.desc())
    )

    if current_user.role == "teacher":
        stmt = stmt.where(Course.teacher_id == current_user.id)
    if course_id is not None:
        stmt = stmt.where(Course.id == course_id)
    if exam_id is not None:
        stmt = stmt.where(Exam.id == exam_id)
    if group_id is not None:
        stmt = stmt.where(User.group_id == group_id)
    if review_status:
        stmt = stmt.where(ExamAttempt.review_status == review_status)
    if search and search.strip():
        q = f"%{search.strip().lower()}%"
        stmt = stmt.where(
            func.lower(User.full_name).like(q)
            | func.lower(User.username).like(q)
            | func.lower(Exam.title).like(q)
            | func.lower(Course.code).like(q)
        )

    res = await db.execute(stmt)
    attempts = res.scalars().unique().all()

    items = []
    for att in attempts:
        r_level = _risk_level(att.trust_score)
        if risk_level and r_level != risk_level:
            continue
        letter, _ = calculate_grade(att.score)
        student = att.user
        exam = att.exam
        course = exam.course if exam else None
        items.append(
            {
                "id": att.id,
                "user_id": att.user_id,
                "student_username": student.username if student else "",
                "student_name": student.full_name if student else "",
                "group_id": student.group_id if student else None,
                "group_name": student.group.name if student and student.group else None,
                "course_id": course.id if course else None,
                "course_code": course.code if course else "",
                "course_title": course.title if course else "",
                "exam_id": att.exam_id,
                "exam_title": exam.title if exam else "",
                "exam_type": exam.exam_type if exam else "quiz",
                "passing_score": exam.passing_score if exam else 50,
                "status": att.status,
                "review_status": att.review_status,
                "review_comment": att.review_comment,
                "score": att.score,
                "letter_grade": letter,
                "correct_count": att.correct_count,
                "total_questions": att.total_questions,
                "trust_score": att.trust_score,
                "anomaly_score": (att.behavioral_metrics or {}).get("anomaly_score", 0),
                "is_anomalous": bool((att.behavioral_metrics or {}).get("is_anomalous", False)),
                "risk_level": r_level,
                "violation_count": len(att.violations or []),
                "started_at": att.started_at.isoformat() if att.started_at else None,
                "submitted_at": att.submitted_at.isoformat() if att.submitted_at else None,
            }
        )

    return items


@router.get("/proctoring/attempts/{attempt_id}")
async def get_proctoring_attempt_detail(
    attempt_id: int,
    current_user: User = Depends(require_roles("admin", "teacher")),
    db: AsyncSession = Depends(get_async_session),
):
    res = await db.execute(
        select(ExamAttempt)
        .where(ExamAttempt.id == attempt_id)
        .options(
            selectinload(ExamAttempt.user).selectinload(User.group),
            selectinload(ExamAttempt.exam).selectinload(Exam.course),
            selectinload(ExamAttempt.exam).selectinload(Exam.questions),
            selectinload(ExamAttempt.violations),
        )
    )
    att = res.scalars().first()
    if not att:
        raise HTTPException(status_code=404, detail="Попытка не найдена")
    ensure_course_manage_access(att.exam.course, current_user)

    student = att.user
    exam = att.exam
    course = exam.course
    letter, gpa_pts = calculate_grade(att.score)

    questions = sorted(exam.questions or [], key=lambda q: (q.order_index, q.id))
    answers = att.answers or {}
    breakdown = []
    for q in questions:
        stud_ans = answers.get(str(q.id))
        if stud_ans is None and q.id in answers:
            stud_ans = answers.get(q.id)
        stud_idx = int(stud_ans) if stud_ans is not None else None
        breakdown.append(
            {
                "question_id": q.id,
                "text": q.text,
                "media_url": q.media_url,
                "options": q.options,
                "correct_option_index": q.correct_option_index,
                "student_option_index": stud_idx,
                "is_correct": stud_idx is not None and stud_idx == q.correct_option_index,
                "points": q.points,
            }
        )

    violations = sorted(att.violations or [], key=lambda v: v.timestamp)
    return {
        "attempt": {
            "id": att.id,
            "user_id": att.user_id,
            "student_username": student.username if student else "",
            "student_name": student.full_name if student else "",
            "group_name": student.group.name if student and student.group else None,
            "course_id": course.id if course else None,
            "course_code": course.code if course else "",
            "course_title": course.title if course else "",
            "exam_id": exam.id,
            "exam_title": exam.title,
            "exam_type": exam.exam_type,
            "passing_score": exam.passing_score,
            "status": att.status,
            "review_status": att.review_status,
            "review_comment": att.review_comment,
            "score": att.score,
            "letter_grade": letter,
            "gpa_points": gpa_pts,
            "correct_count": att.correct_count,
            "total_questions": att.total_questions,
            "trust_score": att.trust_score,
            "risk_level": _risk_level(att.trust_score),
            "behavioral_metrics": att.behavioral_metrics or {},
            "question_timings": att.question_timings or {},
            "started_at": att.started_at.isoformat() if att.started_at else None,
            "submitted_at": att.submitted_at.isoformat() if att.submitted_at else None,
        },
        "violations": [
            {
                "id": v.id,
                "question_id": v.question_id,
                "violation_type": v.violation_type,
                "severity": v.severity,
                "details": v.details,
                "screenshot_url": v.screenshot_url,
                "timestamp": v.timestamp.isoformat() if v.timestamp else None,
            }
            for v in violations
        ],
        "question_breakdown": breakdown,
    }


@router.patch("/proctoring/attempts/{attempt_id}/review")
async def review_attempt(
    attempt_id: int,
    payload: AttemptReviewRequest,
    current_user: User = Depends(require_roles("admin", "teacher")),
    db: AsyncSession = Depends(get_async_session),
):
    res = await db.execute(
        select(ExamAttempt)
        .where(ExamAttempt.id == attempt_id)
        .options(selectinload(ExamAttempt.exam).selectinload(Exam.course))
    )
    att = res.scalars().first()
    if not att:
        raise HTTPException(status_code=404, detail="Попытка не найдена")
    ensure_course_manage_access(att.exam.course, current_user)

    if payload.allow_retake:
        att.status = "invalidated"
        att.review_status = "rejected"
    else:
        att.review_status = payload.review_status

    att.review_comment = payload.review_comment
    await db.commit()
    return {
        "status": "success",
        "attempt_id": att.id,
        "attempt_status": att.status,
        "review_status": att.review_status,
        "review_comment": att.review_comment,
    }


@router.get("/analytics/overview")
async def get_analytics_overview(
    current_user: User = Depends(require_roles("admin", "teacher")),
    db: AsyncSession = Depends(get_async_session),
):
    att_stmt = (
        select(ExamAttempt)
        .join(Exam, ExamAttempt.exam_id == Exam.id)
        .join(Course, Exam.course_id == Course.id)
    )
    if current_user.role == "teacher":
        att_stmt = att_stmt.where(Course.teacher_id == current_user.id)

    att_res = await db.execute(att_stmt)
    attempts = list(att_res.scalars().all())

    v_stmt = (
        select(ViolationLog.violation_type, func.count(ViolationLog.id))
        .join(Exam, ViolationLog.exam_id == Exam.id)
        .join(Course, Exam.course_id == Course.id)
        .group_by(ViolationLog.violation_type)
    )
    if current_user.role == "teacher":
        v_stmt = v_stmt.where(Course.teacher_id == current_user.id)
    v_res = await db.execute(v_stmt)
    violations_by_type = [{"type": t, "count": c} for t, c in v_res.all()]

    c_stmt = select(func.count(Course.id))
    if current_user.role == "teacher":
        c_stmt = c_stmt.where(Course.teacher_id == current_user.id)
    courses_count = (await db.execute(c_stmt)).scalar() or 0

    users_count = (await db.execute(select(func.count(User.id)))).scalar() or 0
    students_count = (
        await db.execute(select(func.count(User.id)).where(User.role == "student"))
    ).scalar() or 0
    groups_count = (await db.execute(select(func.count(Group.id)))).scalar() or 0

    graded = [a for a in attempts if a.score is not None and a.status in ("submitted", "expired")]
    avg_score = round(sum(a.score for a in graded) / len(graded), 1) if graded else 0.0
    avg_trust = round(sum(a.trust_score for a in attempts) / len(attempts), 1) if attempts else 100.0
    flagged_count = sum(1 for a in attempts if a.review_status in ("flagged", "rejected") or a.trust_score < 60)

    buckets = [
        {"range": "0-49%", "count": sum(1 for a in graded if a.score < 50)},
        {"range": "50-69%", "count": sum(1 for a in graded if 50 <= a.score < 70)},
        {"range": "70-89%", "count": sum(1 for a in graded if 70 <= a.score < 90)},
        {"range": "90-100%", "count": sum(1 for a in graded if a.score >= 90)},
    ]

    return {
        "kpis": {
            "users_count": users_count,
            "students_count": students_count,
            "groups_count": groups_count,
            "courses_count": courses_count,
            "attempts_count": len(attempts),
            "flagged_count": flagged_count,
            "average_score": avg_score,
            "average_trust_score": avg_trust,
        },
        "violations_by_type": violations_by_type,
        "score_distribution": buckets,
    }
