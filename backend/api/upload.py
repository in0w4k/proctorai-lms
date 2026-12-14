import asyncio
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from backend.core.auth import require_roles
from backend.core.dependencies import get_s3_service
from backend.database.models import User
from backend.services.s3_service import S3Service

router = APIRouter(prefix="/upload", tags=["Uploads"])

ALLOWED_VIDEO_EXT = {".mp4", ".webm", ".mov", ".mkv"}
ALLOWED_IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
ALLOWED_DOC_EXT = {".pdf"}

MAX_VIDEO_BYTES = 250 * 1024 * 1024
MAX_OTHER_BYTES = 25 * 1024 * 1024


@router.post("")
async def upload_media(
    file: UploadFile = File(...),
    _: User = Depends(require_roles("admin", "teacher")),
    s3_service: S3Service = Depends(get_s3_service),
):
    filename = file.filename or "file.bin"
    ext = Path(filename).suffix.lower()

    if ext in ALLOWED_VIDEO_EXT:
        max_bytes = MAX_VIDEO_BYTES
        media_kind = "video"
    elif ext in ALLOWED_IMAGE_EXT:
        max_bytes = MAX_OTHER_BYTES
        media_kind = "image"
    elif ext in ALLOWED_DOC_EXT:
        max_bytes = MAX_OTHER_BYTES
        media_kind = "pdf"
    else:
        raise HTTPException(
            status_code=400,
            detail="Недопустимый формат файла. Разрешены: MP4, WEBM, MOV, MKV, JPG, PNG, WEBP, GIF, PDF",
        )

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="Файл пуст")
    if len(file_bytes) > max_bytes:
        limit_mb = max_bytes // (1024 * 1024)
        raise HTTPException(
            status_code=413,
            detail=f"Размер файла превышает лимит ({limit_mb} МБ)",
        )

    try:
        media_url = await asyncio.to_thread(
            s3_service.upload_file,
            file_bytes,
            filename,
            file.content_type or "application/octet-stream",
            "media",
        )
        return {"status": "success", "url": media_url, "media_type": media_kind}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Ошибка загрузки файла: {exc}")
