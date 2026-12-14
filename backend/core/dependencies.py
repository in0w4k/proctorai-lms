from functools import lru_cache

from backend.services.audio_service import AudioService
from backend.services.face_id_service import FaceIdService
from backend.services.s3_service import S3Service
from backend.services.vision_service import VisionService


@lru_cache
def get_vision_service() -> VisionService:
    return VisionService()


@lru_cache
def get_audio_service() -> AudioService:
    return AudioService()


@lru_cache
def get_face_id_service() -> FaceIdService:
    return FaceIdService()


@lru_cache
def get_s3_service() -> S3Service:
    return S3Service()
