from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from backend.core.auth import get_current_user, require_roles
from backend.database.models import Group, User
from backend.database.session import get_async_session
from backend.schemas.db_schema import GroupCreate, GroupResponse, GroupUpdate

router = APIRouter(prefix="/groups", tags=["Groups"])


@router.get("", response_model=List[GroupResponse])
async def get_groups(
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_async_session),
):
    counts_res = await db.execute(
        select(User.group_id, func.count(User.id))
        .where(User.group_id.is_not(None), User.role == "student")
        .group_by(User.group_id)
    )
    counts_map = {gid: cnt for gid, cnt in counts_res.all()}

    res = await db.execute(select(Group).order_by(Group.name.asc()))
    groups = res.scalars().all()
    return [
        GroupResponse(
            id=g.id,
            name=g.name,
            faculty=g.faculty,
            course_year=g.course_year,
            created_at=g.created_at,
            student_count=counts_map.get(g.id, 0),
        )
        for g in groups
    ]


@router.post("", response_model=GroupResponse, status_code=status.HTTP_201_CREATED)
async def create_group(
    group_in: GroupCreate,
    _: User = Depends(require_roles("admin")),
    db: AsyncSession = Depends(get_async_session),
):
    name = group_in.name.strip()
    existing = await db.execute(select(Group).where(Group.name == name))
    if existing.scalars().first():
        raise HTTPException(status_code=400, detail="Группа с таким названием уже существует")

    new_group = Group(
        name=name,
        faculty=group_in.faculty.strip() if group_in.faculty else None,
        course_year=group_in.course_year,
    )
    db.add(new_group)
    await db.commit()
    await db.refresh(new_group)
    return GroupResponse(
        id=new_group.id,
        name=new_group.name,
        faculty=new_group.faculty,
        course_year=new_group.course_year,
        created_at=new_group.created_at,
        student_count=0,
    )


@router.put("/{group_id}", response_model=GroupResponse)
async def update_group(
    group_id: int,
    group_in: GroupUpdate,
    _: User = Depends(require_roles("admin")),
    db: AsyncSession = Depends(get_async_session),
):
    group = await db.get(Group, group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Группа не найдена")

    if group_in.name is not None:
        name = group_in.name.strip()
        dup = await db.execute(select(Group).where(Group.name == name, Group.id != group_id))
        if dup.scalars().first():
            raise HTTPException(status_code=400, detail="Группа с таким названием уже существует")
        group.name = name

    if group_in.faculty is not None:
        group.faculty = group_in.faculty.strip() or None
    if group_in.course_year is not None:
        group.course_year = group_in.course_year

    await db.commit()
    await db.refresh(group)

    cnt_res = await db.execute(
        select(func.count(User.id)).where(User.group_id == group_id, User.role == "student")
    )
    student_count = cnt_res.scalar() or 0
    return GroupResponse(
        id=group.id,
        name=group.name,
        faculty=group.faculty,
        course_year=group.course_year,
        created_at=group.created_at,
        student_count=student_count,
    )


@router.delete("/{group_id}")
async def delete_group(
    group_id: int,
    _: User = Depends(require_roles("admin")),
    db: AsyncSession = Depends(get_async_session),
):
    group = await db.get(Group, group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Группа не найдена")

    await db.delete(group)
    await db.commit()
    return {"status": "success", "message": "Группа удалена"}
