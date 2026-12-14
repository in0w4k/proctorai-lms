from typing import Optional

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=150)
    password: str = Field(..., min_length=1, max_length=72)


class RegisterRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=100)
    full_name: str = Field(..., min_length=2, max_length=150)
    email: Optional[str] = Field(default=None, max_length=150)
    password: str = Field(..., min_length=6, max_length=72)
    group_id: Optional[int] = None


class PublicGroupOption(BaseModel):
    id: int
    name: str
    faculty: Optional[str] = None


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=72)
    new_password: str = Field(..., min_length=4, max_length=72)


class FaceReferenceRequest(BaseModel):
    image_base64: str = Field(..., min_length=10)


class AuthUserPayload(BaseModel):
    id: int
    username: str
    full_name: str
    email: Optional[str] = None
    role: str
    group_id: Optional[int] = None
    group_name: Optional[str] = None
    is_active: bool
    has_face_reference: bool = False
    reference_photo_url: Optional[str] = None


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: AuthUserPayload
