import logging
from functools import lru_cache
from pathlib import Path
from typing import List, Literal

from dotenv import load_dotenv
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

from backend.core.constants import FILE_ENCODER

BASE_DIR = Path(__file__).resolve().parent.parent
ENV_FILE = BASE_DIR / ".env"

if ENV_FILE.exists():
    load_dotenv(ENV_FILE)
else:
    logging.warning("Отсутствует файл .env в backend/, используются переменные окружения.")


class _ProjectBaseSettings(BaseSettings):
    """Базовые настройки."""

    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        env_file_encoding=FILE_ENCODER,
        populate_by_name=True,
        extra="ignore",
    )


class DataBaseSettings(_ProjectBaseSettings):
    database_url: str = Field(..., alias="DATABASE_URL")


class S3Settings(_ProjectBaseSettings):
    endpoint_url: str = Field(..., alias="S3_ENDPOINT_URL")
    public_url: str = Field(default="http://127.0.0.1:9000", alias="S3_PUBLIC_URL")
    access_key: str = Field(..., alias="S3_ACCESS_KEY")
    secret_key: str = Field(..., alias="S3_SECRET_KEY")
    bucket: str = Field(..., alias="S3_BUCKET")


class AppSettings(_ProjectBaseSettings):
    environment: Literal["local", "dev", "prod"] = Field(default="local", validation_alias="APP_ENV")
    app_name: str = Field(default="ProctorAI LMS")
    debug: bool = Field(default=False, validation_alias="APP_DEBUG")
    secret_key: str = Field(..., alias="SECRET_KEY", min_length=16)
    cors_origins_raw: str = Field(
        default="http://localhost:5173,http://127.0.0.1:5173",
        alias="CORS_ORIGINS",
    )
    whisper_model_size: str = Field(default="small", alias="WHISPER_MODEL_SIZE")
    whisper_allowed_languages_raw: str = Field(
        default="ru,kk,en",
        alias="WHISPER_ALLOWED_LANGUAGES",
    )
    yolo_model_name: str = Field(default="yolo11s.pt", alias="YOLO_MODEL_NAME")
    face_id_enabled: bool = Field(default=True, alias="FACE_ID_ENABLED")
    face_id_threshold: float = Field(default=0.40, alias="FACE_ID_THRESHOLD")
    initial_admin_username: str = Field(default="admin", alias="INITIAL_ADMIN_USERNAME")
    initial_admin_password: str = Field(default="adminpassword", alias="INITIAL_ADMIN_PASSWORD")
    initial_admin_full_name: str = Field(default="Главный Администратор", alias="INITIAL_ADMIN_FULL_NAME")

    database: DataBaseSettings = Field(default_factory=DataBaseSettings)
    s3: S3Settings = Field(default_factory=S3Settings)

    @property
    def cors_origins(self) -> List[str]:
        return [origin.strip() for origin in self.cors_origins_raw.split(",") if origin.strip()]

    @property
    def whisper_allowed_languages(self) -> List[str]:
        return [
            lang.strip().lower()
            for lang in self.whisper_allowed_languages_raw.split(",")
            if lang.strip()
        ]


@lru_cache
def get_settings() -> AppSettings:
    return AppSettings()
