from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from backend.core.auth import require_roles
from backend.core.constants import calculate_grade
from backend.database.models import (
    Course,
    Exam,
    ExamAttempt,
    LectureProgress,
    User,
    course_groups,
)
from backend.database.session import get_async_session

router = APIRouter(prefix="/students/me", tags=["Student Portal"])


@router.get("/dashboard")
async def get_student_dashboard(
    current_user: User = Depends(require_roles("student")),
    db: AsyncSession = Depends(get_async_session),
):
    courses = []
    if current_user.group_id is not None:
        c_res = await db.execute(
            select(Course)
            .join(course_groups, Course.id == course_groups.c.course_id)
            .where(course_groups.c.group_id == current_user.group_id)
            .options(
                selectinload(Course.teacher),
                selectinload(Course.lectures),
                selectinload(Course.exams).selectinload(Exam.questions),
            )
        )
        courses = c_res.scalars().unique().all()

    all_lectures = [lec for c in courses for lec in (c.lectures or [])]
    lectures_total = len(all_lectures)
    lectures_completed = 0
    if all_lectures:
        p_res = await db.execute(
            select(LectureProgress).where(
                LectureProgress.user_id == current_user.id,
                LectureProgress.completed.is_(True),
            )
        )
        completed_ids = {p.lecture_id for p in p_res.scalars().all()}
        lectures_completed = sum(1 for lec in all_lectures if lec.id in completed_ids)

    att_res = await db.execute(
        select(ExamAttempt)
        .where(ExamAttempt.user_id == current_user.id)
        .options(selectinload(ExamAttempt.exam).selectinload(Exam.course))
        .order_by(ExamAttempt.started_at.desc())
    )
    attempts = list(att_res.scalars().all())
    attempts_by_exam: dict[int, list[ExamAttempt]] = {}
    for att in attempts:
        attempts_by_exam.setdefault(att.exam_id, []).append(att)

    upcoming_exams = []
    for c in courses:
        for ex in (c.exams or []):
            if not ex.is_published:
                continue
            ex_atts = attempts_by_exam.get(ex.id, [])
            non_inv = [a for a in ex_atts if a.status != "invalidated"]
            in_prog = next((a for a in ex_atts if a.status == "in_progress"), None)
            if in_prog or len(non_inv) < ex.max_attempts:
                upcoming_exams.append(
                    {
                        "id": ex.id,
                        "course_id": c.id,
                        "course_code": c.code,
                        "course_title": c.title,
                        "title": ex.title,
                        "exam_type": ex.exam_type,
                        "duration_minutes": ex.duration_minutes,
                        "proctoring_enabled": ex.proctoring_enabled,
                        "attempts_used": len(non_inv),
                        "max_attempts": ex.max_attempts,
                        "in_progress_attempt_id": in_prog.id if in_prog else None,
                        "available_until": ex.available_until.isoformat() if ex.available_until else None,
                    }
                )

    graded = [
        a for a in attempts if a.status in ("submitted", "expired") and a.score is not None
    ]
    avg_score = round(sum(a.score for a in graded) / len(graded), 1) if graded else 0.0

    # Weighted GPA across graded attempts (by course credits)
    total_weighted = 0.0
    total_credits = 0
    recent_attempts = []
    for a in graded:
        credits = a.exam.course.credits if a.exam and a.exam.course else 5
        letter, gpa_pts = calculate_grade(a.score)
        total_weighted += gpa_pts * credits
        total_credits += credits

    gpa = round(total_weighted / total_credits, 2) if total_credits > 0 else 0.0

    for a in graded[:8]:
        letter, gpa_pts = calculate_grade(a.score)
        recent_attempts.append(
            {
                "id": a.id,
                "exam_id": a.exam_id,
                "exam_title": a.exam.title if a.exam else "",
                "exam_type": a.exam.exam_type if a.exam else "quiz",
                "course_code": a.exam.course.code if a.exam and a.exam.course else "",
                "course_title": a.exam.course.title if a.exam and a.exam.course else "",
                "score": a.score,
                "letter_grade": letter,
                "gpa_points": gpa_pts,
                "passed": (a.score or 0) >= (a.exam.passing_score if a.exam else 50),
                "trust_score": a.trust_score,
                "review_status": a.review_status,
                "submitted_at": a.submitted_at.isoformat() if a.submitted_at else None,
            }
        )

    return {
        "kpis": {
            "gpa": gpa,
            "average_score": avg_score,
            "courses_count": len(courses),
            "lectures_completed": lectures_completed,
            "lectures_total": lectures_total,
            "available_exams_count": len(upcoming_exams),
            "completed_exams_count": len(graded),
        },
        "upcoming_exams": upcoming_exams,
        "recent_attempts": recent_attempts,
    }


@router.get("/grades")
async def get_student_grades(
    current_user: User = Depends(require_roles("student")),
    db: AsyncSession = Depends(get_async_session),
):
    att_res = await db.execute(
        select(ExamAttempt)
        .where(
            ExamAttempt.user_id == current_user.id,
            ExamAttempt.status != "in_progress",
        )
        .options(selectinload(ExamAttempt.exam).selectinload(Exam.course))
        .order_by(ExamAttempt.submitted_at.desc(), ExamAttempt.started_at.desc())
    )
    attempts = list(att_res.scalars().all())

    items = []
    total_weighted = 0.0
    total_credits = 0
    for a in attempts:
        course = a.exam.course if a.exam else None
        credits = course.credits if course else 5
        letter, gpa_pts = calculate_grade(a.score)
        if a.status in ("submitted", "expired") and a.score is not None:
            total_weighted += gpa_pts * credits
            total_credits += credits
        items.append(
            {
                "id": a.id,
                "exam_id": a.exam_id,
                "course_id": course.id if course else None,
                "course_code": course.code if course else "—",
                "course_title": course.title if course else "—",
                "credits": credits,
                "semester": course.semester if course else "—",
                "exam_title": a.exam.title if a.exam else "—",
                "exam_type": a.exam.exam_type if a.exam else "quiz",
                "status": a.status,
                "review_status": a.review_status,
                "review_comment": a.review_comment,
                "score": a.score,
                "letter_grade": letter,
                "gpa_points": gpa_pts,
                "passed": (a.score or 0) >= (a.exam.passing_score if a.exam else 50),
                "correct_count": a.correct_count,
                "total_questions": a.total_questions,
                "trust_score": a.trust_score,
                "started_at": a.started_at.isoformat() if a.started_at else None,
                "submitted_at": a.submitted_at.isoformat() if a.submitted_at else None,
            }
        )

    gpa = round(total_weighted / total_credits, 2) if total_credits > 0 else 0.0
    return {
        "summary": {
            "gpa": gpa,
            "total_credits": total_credits,
            "attempts_count": len(items),
        },
        "items": items,
    }
