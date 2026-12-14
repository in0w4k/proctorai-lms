import asyncio
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from backend.core.auth import get_current_user
from backend.core.dependencies import get_face_id_service, get_s3_service
from backend.core.logger import logger
from backend.core.security import create_access_token, get_password_hash, verify_password
from backend.database.models import Group, User
from backend.database.session import get_async_session
from backend.schemas.user_schema import (
    AuthUserPayload,
    ChangePasswordRequest,
    FaceReferenceRequest,
    LoginRequest,
    LoginResponse,
    PublicGroupOption,
    RegisterRequest,
)
from backend.services.face_id_service import FaceIdService
from backend.services.s3_service import S3Service
from backend.utils.image_utils import decode_base64_to_cv2, encode_cv2_to_jpeg

router = APIRouter(prefix="/auth", tags=["Auth"])


def _to_auth_payload(user: User) -> AuthUserPayload:
    return AuthUserPayload(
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
    )


@router.post("/login", response_model=LoginResponse)
async def login(credentials: LoginRequest, db: AsyncSession = Depends(get_async_session)):
    identifier = credentials.username.strip()
    result = await db.execute(
        select(User)
        .where(or_(User.username == identifier, User.email == identifier))
        .options(selectinload(User.group))
    )
    user = result.scalars().first()

    if not user or not verify_password(credentials.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Неверный логин или пароль",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Учётная запись деактивирована",
        )

    access_token = create_access_token(data={"sub": str(user.id), "role": user.role})
    return LoginResponse(
        access_token=access_token,
        user=_to_auth_payload(user),
    )


@router.get("/groups", response_model=List[PublicGroupOption])
async def list_registration_groups(db: AsyncSession = Depends(get_async_session)):
    res = await db.execute(select(Group).order_by(Group.name.asc()))
    return [
        PublicGroupOption(id=g.id, name=g.name, faculty=g.faculty)
        for g in res.scalars().all()
    ]


@router.post("/register", response_model=LoginResponse, status_code=status.HTTP_201_CREATED)
async def register(payload: RegisterRequest, db: AsyncSession = Depends(get_async_session)):
    username = payload.username.strip()
    full_name = payload.full_name.strip()
    email = payload.email.strip().lower() if payload.email and payload.email.strip() else None

    if len(username) < 3:
        raise HTTPException(status_code=400, detail="Логин должен содержать минимум 3 символа")
    if len(full_name) < 2:
        raise HTTPException(status_code=400, detail="Укажите корректное ФИО")

    existing = (
        await db.execute(select(User).where(User.username == username))
    ).scalars().first()
    if existing:
        raise HTTPException(status_code=400, detail="Пользователь с таким логином уже существует")

    if email:
        existing_email = (
            await db.execute(select(User).where(User.email == email))
        ).scalars().first()
        if existing_email:
            raise HTTPException(status_code=400, detail="Пользователь с таким email уже существует")

    group_obj = None
    if payload.group_id is not None:
        group_obj = await db.get(Group, payload.group_id)
        if not group_obj:
            raise HTTPException(status_code=400, detail="Указанная учебная группа не найдена")

    new_user = User(
        username=username,
        full_name=full_name,
        email=email,
        hashed_password=get_password_hash(payload.password),
        role="student",
        group_id=group_obj.id if group_obj else None,
        is_active=True,
    )
    db.add(new_user)
    await db.commit()

    refreshed = (
        await db.execute(
            select(User).where(User.id == new_user.id).options(selectinload(User.group))
        )
    ).scalars().first()
    assert refreshed is not None

    access_token = create_access_token(data={"sub": str(refreshed.id), "role": refreshed.role})
    return LoginResponse(
        access_token=access_token,
        user=_to_auth_payload(refreshed),
    )


@router.get("/me", response_model=AuthUserPayload)
async def get_me(current_user: User = Depends(get_current_user)):
    return _to_auth_payload(current_user)


@router.post("/change-password")
async def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_async_session),
):
    if not verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Текущий пароль указан неверно",
        )
    current_user.hashed_password = get_password_hash(payload.new_password)
    await db.commit()
    return {"status": "success", "message": "Пароль успешно изменён"}


@router.post("/me/face-reference", response_model=AuthUserPayload)
async def upload_face_reference(
    payload: FaceReferenceRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_async_session),
    face_id_svc: FaceIdService = Depends(get_face_id_service),
    s3_service: S3Service = Depends(get_s3_service),
):
    if not face_id_svc.available:
        raise HTTPException(
            status_code=503,
            detail="Сервис распознавания лиц ArcFace временно недоступен",
        )

    try:
        img_np = decode_base64_to_cv2(payload.image_base64)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    embedding = await asyncio.to_thread(face_id_svc.extract_embedding, img_np)
    if embedding is None:
        raise HTTPException(
            status_code=400,
            detail="Лицо на снимке не обнаружено. Сделайте фото при хорошем освещении прямо в камеру.",
        )

    photo_url = current_user.reference_photo_url
    try:
        jpeg_bytes = await asyncio.to_thread(encode_cv2_to_jpeg, img_np, 85)
        photo_url = await asyncio.to_thread(
            s3_service.upload_file,
            jpeg_bytes,
            f"user_{current_user.id}.jpg",
            "image/jpeg",
            "faces",
        )
    except Exception as exc:
        logger.warning(f"Не удалось сохранить эталонное фото в S3: {exc}")

    current_user.face_embedding = embedding
    current_user.reference_photo_url = photo_url
    await db.commit()

    res = await db.execute(
        select(User).where(User.id == current_user.id).options(selectinload(User.group))
    )
    return _to_auth_payload(res.scalars().first())
