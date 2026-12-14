from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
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
from backend.database.models import (
    Course,
    Exam,
    ExamAttempt,
    Group,
    Lecture,
    LectureProgress,
    User,
    course_groups,
)
from backend.database.session import get_async_session
from backend.schemas.db_schema import (
    CourseCreate,
    CourseDetailResponse,
    CourseResponse,
    CourseUpdate,
    ExamStudentListItem,
    GroupShort,
    LectureResponse,
    StudentAttemptSummary,
)

router = APIRouter(prefix="/courses", tags=["Courses"])


def _serialize_course(
    course: Course,
    completed_lectures_count: int = 0,
    published_exams_only: bool = False,
) -> CourseResponse:
    exams_list = course.exams or []
    if published_exams_only:
        exams_count = sum(1 for e in exams_list if e.is_published)
    else:
        exams_count = len(exams_list)
    return CourseResponse(
        id=course.id,
        code=course.code,
        title=course.title,
        description=course.description,
        credits=course.credits,
        semester=course.semester,
        teacher_id=course.teacher_id,
        teacher_name=course.teacher.full_name if course.teacher else None,
        groups=[GroupShort(id=g.id, name=g.name) for g in (course.groups or [])],
        lectures_count=len(course.lectures or []),
        exams_count=exams_count,
        completed_lectures_count=completed_lectures_count,
        created_at=course.created_at,
    )


async def _load_course_full(db: AsyncSession, course_id: int) -> Course | None:
    res = await db.execute(
        select(Course)
        .where(Course.id == course_id)
        .options(
            selectinload(Course.teacher),
            selectinload(Course.groups),
            selectinload(Course.lectures),
            selectinload(Course.exams).selectinload(Exam.questions),
        )
    )
    return res.scalars().first()


@router.get("", response_model=List[CourseResponse])
async def list_courses(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_async_session),
):
    stmt = (
        select(Course)
        .options(
            selectinload(Course.teacher),
            selectinload(Course.groups),
            selectinload(Course.lectures),
            selectinload(Course.exams),
        )
        .order_by(Course.created_at.desc())
    )
    if current_user.role == "teacher":
        stmt = stmt.where(Course.teacher_id == current_user.id)
    elif current_user.role == "student":
        if current_user.group_id is None:
            return []
        stmt = stmt.join(course_groups, Course.id == course_groups.c.course_id).where(
            course_groups.c.group_id == current_user.group_id
        )

    res = await db.execute(stmt)
    courses = res.scalars().unique().all()

    completed_by_course: dict[int, int] = {}
    if current_user.role == "student" and courses:
        prog_res = await db.execute(
            select(LectureProgress)
            .where(LectureProgress.user_id == current_user.id, LectureProgress.completed.is_(True))
        )
        completed_lecture_ids = {p.lecture_id for p in prog_res.scalars().all()}
        for c in courses:
            completed_by_course[c.id] = sum(
                1 for lec in (c.lectures or []) if lec.id in completed_lecture_ids
            )

    return [
        _serialize_course(
            c,
            completed_lectures_count=completed_by_course.get(c.id, 0),
            published_exams_only=(current_user.role == "student"),
        )
        for c in courses
    ]


@router.get("/{course_id}", response_model=CourseDetailResponse)
async def get_course_detail(
    course_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_async_session),
):
    course = await _load_course_full(db, course_id)
    if not course:
        raise HTTPException(status_code=404, detail="Дисциплина не найдена")

    ensure_student_course_access(course, current_user)

    # Lecture progress for student
    progress_map: dict[int, LectureProgress] = {}
    if current_user.role == "student":
        lec_ids = [l.id for l in course.lectures]
        if lec_ids:
            prog_res = await db.execute(
                select(LectureProgress).where(
                    LectureProgress.user_id == current_user.id,
                    LectureProgress.lecture_id.in_(lec_ids),
                )
            )
            progress_map = {p.lecture_id: p for p in prog_res.scalars().all()}

    lectures_resp = [
        LectureResponse(
            id=lec.id,
            course_id=lec.course_id,
            title=lec.title,
            description=lec.description,
            media_url=lec.media_url,
            media_type=lec.media_type,
            order_index=lec.order_index,
            duration_seconds=lec.duration_seconds,
            watched_seconds=progress_map[lec.id].watched_seconds if lec.id in progress_map else 0,
            completed=progress_map[lec.id].completed if lec.id in progress_map else False,
            created_at=lec.created_at,
        )
        for lec in sorted(course.lectures, key=lambda x: (x.order_index, x.id))
    ]

    # Student attempts for exams in this course
    attempts_by_exam: dict[int, List[ExamAttempt]] = {}
    exam_list = sorted(course.exams, key=lambda x: x.created_at, reverse=True)
    if current_user.role == "student":
        exam_list = [e for e in exam_list if e.is_published]
        exam_ids = [e.id for e in exam_list]
        if exam_ids:
            att_res = await db.execute(
                select(ExamAttempt)
                .where(ExamAttempt.user_id == current_user.id, ExamAttempt.exam_id.in_(exam_ids))
                .order_by(ExamAttempt.started_at.desc())
            )
            for att in att_res.scalars().all():
                attempts_by_exam.setdefault(att.exam_id, []).append(att)

    exams_resp: List[ExamStudentListItem] = []
    for ex in exam_list:
        user_atts = attempts_by_exam.get(ex.id, [])
        non_invalidated = [a for a in user_atts if a.status != "invalidated"]
        in_prog = next((a for a in user_atts if a.status == "in_progress"), None)
        latest = user_atts[0] if user_atts else None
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
        exams_resp.append(
            ExamStudentListItem(
                id=ex.id,
                course_id=ex.course_id,
                course_code=course.code,
                course_title=course.title,
                title=ex.title,
                description=ex.description,
                exam_type=ex.exam_type,
                duration_minutes=ex.duration_minutes,
                passing_score=ex.passing_score,
                max_attempts=ex.max_attempts,
                proctoring_enabled=ex.proctoring_enabled,
                is_published=ex.is_published,
                available_from=ex.available_from,
                available_until=ex.available_until,
                questions_count=len(ex.questions or []),
                attempts_used=len(non_invalidated),
                in_progress_attempt_id=in_prog.id if in_prog else None,
                latest_attempt=latest_summary,
                created_at=ex.created_at,
            )
        )

    completed_count = sum(1 for l in lectures_resp if l.completed)
    return CourseDetailResponse(
        course=_serialize_course(
            course,
            completed_lectures_count=completed_count,
            published_exams_only=(current_user.role == "student"),
        ),
        lectures=lectures_resp,
        exams=exams_resp,
    )


@router.post("", response_model=CourseResponse, status_code=status.HTTP_201_CREATED)
async def create_course(
    course_in: CourseCreate,
    current_user: User = Depends(require_roles("admin", "teacher")),
    db: AsyncSession = Depends(get_async_session),
):
    code = course_in.code.strip().upper()
    existing = await db.execute(select(Course).where(Course.code == code))
    if existing.scalars().first():
        raise HTTPException(status_code=400, detail="Дисциплина с таким кодом уже существует")

    teacher_id = current_user.id if current_user.role == "teacher" else course_in.teacher_id
    if teacher_id is not None:
        teacher = await db.get(User, teacher_id)
        if not teacher or teacher.role not in ("teacher", "admin"):
            raise HTTPException(status_code=400, detail="Преподаватель не найден")

    groups: List[Group] = []
    if course_in.group_ids:
        grp_res = await db.execute(select(Group).where(Group.id.in_(course_in.group_ids)))
        groups = list(grp_res.scalars().all())

    new_course = Course(
        code=code,
        title=course_in.title.strip(),
        description=course_in.description,
        credits=course_in.credits,
        semester=course_in.semester.strip(),
        teacher_id=teacher_id,
    )
    new_course.groups = groups
    db.add(new_course)
    await db.commit()

    full = await _load_course_full(db, new_course.id)
    return _serialize_course(full)


@router.put("/{course_id}", response_model=CourseResponse)
async def update_course(
    course_id: int,
    course_in: CourseUpdate,
    current_user: User = Depends(require_roles("admin", "teacher")),
    db: AsyncSession = Depends(get_async_session),
):
    course = await _load_course_full(db, course_id)
    if not course:
        raise HTTPException(status_code=404, detail="Дисциплина не найдена")
    ensure_course_manage_access(course, current_user)

    if course_in.code is not None:
        code = course_in.code.strip().upper()
        dup = await db.execute(select(Course).where(Course.code == code, Course.id != course_id))
        if dup.scalars().first():
            raise HTTPException(status_code=400, detail="Дисциплина с таким кодом уже существует")
        course.code = code

    if course_in.title is not None:
        course.title = course_in.title.strip()
    if course_in.description is not None:
        course.description = course_in.description
    if course_in.credits is not None:
        course.credits = course_in.credits
    if course_in.semester is not None:
        course.semester = course_in.semester.strip()

    if current_user.role == "admin" and "teacher_id" in course_in.model_fields_set:
        if course_in.teacher_id is not None:
            teacher = await db.get(User, course_in.teacher_id)
            if not teacher or teacher.role not in ("teacher", "admin"):
                raise HTTPException(status_code=400, detail="Преподаватель не найден")
        course.teacher_id = course_in.teacher_id

    if course_in.group_ids is not None:
        if course_in.group_ids:
            grp_res = await db.execute(select(Group).where(Group.id.in_(course_in.group_ids)))
            course.groups = list(grp_res.scalars().all())
        else:
            course.groups = []

    await db.commit()
    full = await _load_course_full(db, course.id)
    return _serialize_course(full)


@router.delete("/{course_id}")
async def delete_course(
    course_id: int,
    current_user: User = Depends(require_roles("admin", "teacher")),
    db: AsyncSession = Depends(get_async_session),
):
    course = await db.get(Course, course_id)
    if not course:
        raise HTTPException(status_code=404, detail="Дисциплина не найдена")
    ensure_course_manage_access(course, current_user)

    await db.delete(course)
    await db.commit()
    return {"status": "success", "message": "Дисциплина удалена"}
