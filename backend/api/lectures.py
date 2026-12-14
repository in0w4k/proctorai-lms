import asyncio
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from backend.core.auth import (
    ensure_course_manage_access,
    ensure_student_course_access,
    get_current_user,
    require_roles,
)
from backend.core.dependencies import get_s3_service
from backend.database.models import Course, Lecture, LectureProgress, User, course_groups
from backend.database.session import get_async_session
from backend.schemas.db_schema import (
    LectureCreate,
    LectureProgressUpdate,
    LectureResponse,
    LectureUpdate,
)
from backend.services.s3_service import S3Service

router = APIRouter(prefix="/lectures", tags=["Lectures"])


def _serialize_lecture(lec: Lecture, prog: Optional[LectureProgress] = None) -> LectureResponse:
    return LectureResponse(
        id=lec.id,
        course_id=lec.course_id,
        title=lec.title,
        description=lec.description,
        media_url=lec.media_url,
        media_type=lec.media_type,
        order_index=lec.order_index,
        duration_seconds=lec.duration_seconds,
        watched_seconds=prog.watched_seconds if prog else 0,
        completed=prog.completed if prog else False,
        created_at=lec.created_at,
    )


@router.get("", response_model=List[LectureResponse])
async def get_lectures(
    course_id: Optional[int] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_async_session),
):
    stmt = (
        select(Lecture)
        .join(Course, Lecture.course_id == Course.id)
        .order_by(Lecture.order_index.asc(), Lecture.created_at.desc())
    )
    if course_id is not None:
        stmt = stmt.where(Lecture.course_id == course_id)

    if current_user.role == "teacher":
        stmt = stmt.where(Course.teacher_id == current_user.id)
    elif current_user.role == "student":
        if current_user.group_id is None:
            return []
        stmt = stmt.join(course_groups, Course.id == course_groups.c.course_id).where(
            course_groups.c.group_id == current_user.group_id
        )

    res = await db.execute(stmt)
    lectures = res.scalars().unique().all()

    prog_map: dict[int, LectureProgress] = {}
    if current_user.role == "student" and lectures:
        lec_ids = [l.id for l in lectures]
        prog_res = await db.execute(
            select(LectureProgress).where(
                LectureProgress.user_id == current_user.id,
                LectureProgress.lecture_id.in_(lec_ids),
            )
        )
        prog_map = {p.lecture_id: p for p in prog_res.scalars().all()}

    return [_serialize_lecture(l, prog_map.get(l.id)) for l in lectures]


@router.post("", response_model=LectureResponse, status_code=status.HTTP_201_CREATED)
async def create_lecture(
    lecture_in: LectureCreate,
    current_user: User = Depends(require_roles("admin", "teacher")),
    db: AsyncSession = Depends(get_async_session),
):
    course = await db.get(Course, lecture_in.course_id)
    if not course:
        raise HTTPException(status_code=404, detail="Дисциплина не найдена")
    ensure_course_manage_access(course, current_user)

    new_lecture = Lecture(
        course_id=lecture_in.course_id,
        title=lecture_in.title.strip(),
        description=lecture_in.description,
        media_url=lecture_in.media_url.strip(),
        media_type=lecture_in.media_type,
        order_index=lecture_in.order_index,
        duration_seconds=lecture_in.duration_seconds,
    )
    db.add(new_lecture)
    await db.commit()
    await db.refresh(new_lecture)
    return _serialize_lecture(new_lecture)


@router.put("/{lecture_id}", response_model=LectureResponse)
async def update_lecture(
    lecture_id: int,
    lecture_in: LectureUpdate,
    current_user: User = Depends(require_roles("admin", "teacher")),
    db: AsyncSession = Depends(get_async_session),
):
    res = await db.execute(
        select(Lecture).where(Lecture.id == lecture_id).options(selectinload(Lecture.course))
    )
    lecture = res.scalars().first()
    if not lecture:
        raise HTTPException(status_code=404, detail="Лекция не найдена")
    ensure_course_manage_access(lecture.course, current_user)

    if lecture_in.title is not None:
        lecture.title = lecture_in.title.strip()
    if lecture_in.description is not None:
        lecture.description = lecture_in.description
    if lecture_in.media_url is not None:
        lecture.media_url = lecture_in.media_url.strip()
    if lecture_in.media_type is not None:
        lecture.media_type = lecture_in.media_type
    if lecture_in.order_index is not None:
        lecture.order_index = lecture_in.order_index
    if "duration_seconds" in lecture_in.model_fields_set:
        lecture.duration_seconds = lecture_in.duration_seconds

    await db.commit()
    await db.refresh(lecture)
    return _serialize_lecture(lecture)


@router.delete("/{lecture_id}")
async def delete_lecture(
    lecture_id: int,
    current_user: User = Depends(require_roles("admin", "teacher")),
    db: AsyncSession = Depends(get_async_session),
    s3_service: S3Service = Depends(get_s3_service),
):
    res = await db.execute(
        select(Lecture).where(Lecture.id == lecture_id).options(selectinload(Lecture.course))
    )
    lecture = res.scalars().first()
    if not lecture:
        raise HTTPException(status_code=404, detail="Лекция не найдена")
    ensure_course_manage_access(lecture.course, current_user)

    media_url = lecture.media_url
    await db.delete(lecture)
    await db.commit()

    if media_url:
        await asyncio.to_thread(s3_service.delete_by_url, media_url)

    return {"status": "success", "message": "Лекция удалена"}


@router.put("/{lecture_id}/progress")
async def update_lecture_progress(
    lecture_id: int,
    payload: LectureProgressUpdate,
    current_user: User = Depends(require_roles("student")),
    db: AsyncSession = Depends(get_async_session),
):
    res = await db.execute(
        select(Lecture)
        .where(Lecture.id == lecture_id)
        .options(selectinload(Lecture.course).selectinload(Course.groups))
    )
    lecture = res.scalars().first()
    if not lecture:
        raise HTTPException(status_code=404, detail="Лекция не найдена")
    ensure_student_course_access(lecture.course, current_user)

    prog_res = await db.execute(
        select(LectureProgress).where(
            LectureProgress.user_id == current_user.id,
            LectureProgress.lecture_id == lecture_id,
        )
    )
    prog = prog_res.scalars().first()
    if prog:
        prog.watched_seconds = max(prog.watched_seconds, payload.watched_seconds)
        prog.completed = prog.completed or payload.completed
    else:
        prog = LectureProgress(
            user_id=current_user.id,
            lecture_id=lecture_id,
            watched_seconds=payload.watched_seconds,
            completed=payload.completed,
        )
        db.add(prog)

    await db.commit()
    await db.refresh(prog)
    return {
        "lecture_id": lecture_id,
        "watched_seconds": prog.watched_seconds,
        "completed": prog.completed,
    }
