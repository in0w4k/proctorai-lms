from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from backend.core.auth import require_roles
from backend.core.security import get_password_hash
from backend.database.models import Group, User
from backend.database.session import get_async_session
from backend.schemas.db_schema import UserCreate, UserResponse, UserUpdate

router = APIRouter(prefix="/users", tags=["Users"])


def _serialize_user(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        username=user.username,
        full_name=user.full_name,
        email=user.email,
        role=user.role,
        group_id=user.group_id,
        group_name=user.group.name if user.group else None,
        is_active=user.is_active,
        has_face_reference=bool(user.face_embedding),
        reference_photo_url=user.reference_photo_url,
        created_at=user.created_at,
    )


@router.get("", response_model=List[UserResponse])
async def get_users(
    role: Optional[str] = Query(default=None),
    group_id: Optional[int] = Query(default=None),
    search: Optional[str] = Query(default=None),
    _: User = Depends(require_roles("admin", "teacher")),
    db: AsyncSession = Depends(get_async_session),
):
    stmt = select(User).options(selectinload(User.group)).order_by(User.id.desc())
    if role:
        stmt = stmt.where(User.role == role)
    if group_id is not None:
        stmt = stmt.where(User.group_id == group_id)
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                User.username.ilike(q),
                User.full_name.ilike(q),
                User.email.ilike(q),
            )
        )
    result = await db.execute(stmt)
    return [_serialize_user(u) for u in result.scalars().all()]


@router.post("", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
async def create_user(
    user_in: UserCreate,
    _: User = Depends(require_roles("admin")),
    db: AsyncSession = Depends(get_async_session),
):
    username = user_in.username.strip()
    existing = await db.execute(select(User).where(User.username == username))
    if existing.scalars().first():
        raise HTTPException(status_code=400, detail="Пользователь с таким логином уже существует")

    email = user_in.email.strip() if user_in.email else None
    if email:
        existing_email = await db.execute(select(User).where(User.email == email))
        if existing_email.scalars().first():
            raise HTTPException(status_code=400, detail="Пользователь с таким email уже существует")

    if user_in.group_id is not None:
        group = await db.get(Group, user_in.group_id)
        if not group:
            raise HTTPException(status_code=404, detail="Указанная группа не найдена")

    new_user = User(
        username=username,
        full_name=user_in.full_name.strip(),
        email=email,
        hashed_password=get_password_hash(user_in.password),
        role=user_in.role,
        group_id=user_in.group_id if user_in.role == "student" else None,
        is_active=user_in.is_active,
    )
    db.add(new_user)
    await db.commit()

    res = await db.execute(
        select(User).where(User.id == new_user.id).options(selectinload(User.group))
    )
    return _serialize_user(res.scalars().first())


@router.put("/{user_id}", response_model=UserResponse)
async def update_user(
    user_id: int,
    user_in: UserUpdate,
    current_user: User = Depends(require_roles("admin")),
    db: AsyncSession = Depends(get_async_session),
):
    res = await db.execute(
        select(User).where(User.id == user_id).options(selectinload(User.group))
    )
    user = res.scalars().first()
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь не найден")

    if user_id == current_user.id:
        if user_in.is_active is False:
            raise HTTPException(status_code=400, detail="Нельзя деактивировать самого себя")
        if user_in.role is not None and user_in.role != "admin":
            raise HTTPException(status_code=400, detail="Нельзя изменить собственную роль администратора")

    if user_in.username is not None:
        username = user_in.username.strip()
        dup = await db.execute(select(User).where(User.username == username, User.id != user_id))
        if dup.scalars().first():
            raise HTTPException(status_code=400, detail="Логин уже занят")
        user.username = username

    if user_in.full_name is not None:
        user.full_name = user_in.full_name.strip()

    if user_in.email is not None:
        email = user_in.email.strip() or None
        if email:
            dup_email = await db.execute(select(User).where(User.email == email, User.id != user_id))
            if dup_email.scalars().first():
                raise HTTPException(status_code=400, detail="Email уже занят")
        user.email = email

    if user_in.password:
        user.hashed_password = get_password_hash(user_in.password)

    if user_in.role is not None:
        user.role = user_in.role

    if "group_id" in user_in.model_fields_set:
        if user_in.group_id is not None:
            group = await db.get(Group, user_in.group_id)
            if not group:
                raise HTTPException(status_code=404, detail="Указанная группа не найдена")
        user.group_id = user_in.group_id if user.role == "student" else None

    if user_in.is_active is not None:
        user.is_active = user_in.is_active

    await db.commit()
    res = await db.execute(
        select(User).where(User.id == user.id).options(selectinload(User.group))
    )
    return _serialize_user(res.scalars().first())


@router.delete("/{user_id}")
async def delete_user(
    user_id: int,
    current_user: User = Depends(require_roles("admin")),
    db: AsyncSession = Depends(get_async_session),
):
    if user_id == current_user.id:
        raise HTTPException(status_code=400, detail="Нельзя удалить собственную учётную запись")

    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь не найден")

    await db.delete(user)
    await db.commit()
    return {"status": "success", "message": "Пользователь и все его данные удалены"}
