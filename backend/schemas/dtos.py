from typing import List, Literal, Optional

from pydantic import BaseModel, Field


class FrameRequest(BaseModel):
    image_base64: str = Field(..., min_length=10)
    attempt_id: int
    question_id: Optional[int] = None


class CalibrateRequest(BaseModel):
    image_base64: str = Field(..., min_length=10)
    attempt_id: int


class PreflightCheckRequest(BaseModel):
    image_base64: str = Field(..., min_length=10)


class CalibrateResponse(BaseModel):
    calibrated: bool
    person_count: int
    face_detected: bool
    identity_verified: Optional[bool] = None
    identity_similarity: Optional[float] = None
    message: str = ""


class FrameWarning(BaseModel):
    type: str
    details: Optional[str] = None


class ProctoringResponse(BaseModel):
    status: str
    person_count: int
    head_direction: str
    gaze_direction: str = "Center"
    mouth_open: bool = False
    identity_similarity: Optional[float] = None
    warnings: List[FrameWarning] = Field(default_factory=list)
    trust_score: int
    message: str = ""


class AudioProctoringResponse(BaseModel):
    status: str
    speech_detected: bool
    vad_triggered: bool = False
    text: str = ""
    trust_score: int


class ClientEventRequest(BaseModel):
    attempt_id: int
    question_id: Optional[int] = None
    violation_type: Literal[
        "TAB_SWITCH",
        "FULLSCREEN_EXIT",
        "CAMERA_LOST",
        "WINDOW_BLUR",
        "COPY_PASTE",
        "DEVTOOLS_OPEN",
    ]
    details: Optional[str] = None
