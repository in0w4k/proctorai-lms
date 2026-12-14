from datetime import datetime
from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

RoleType = Literal["student", "teacher", "admin"]
ExamType = Literal["quiz", "midterm", "final"]
MediaType = Literal["video", "pdf", "image"]
ReviewStatusType = Literal["pending", "approved", "flagged", "rejected"]
ViolationSeverity = Literal["low", "medium", "high"]


# ---------- Groups ----------
class GroupBase(BaseModel):
    name: str = Field(..., min_length=2, max_length=50)
    faculty: Optional[str] = Field(default=None, max_length=150)
    course_year: int = Field(default=1, ge=1, le=6)


class GroupCreate(GroupBase):
    pass


class GroupUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=50)
    faculty: Optional[str] = Field(default=None, max_length=150)
    course_year: Optional[int] = Field(default=None, ge=1, le=6)


class GroupResponse(GroupBase):
    id: int
    created_at: datetime
    student_count: int = 0

    model_config = ConfigDict(from_attributes=True)


# ---------- Users ----------
class UserCreate(BaseModel):
    username: str = Field(..., min_length=3, max_length=100)
    full_name: str = Field(..., min_length=2, max_length=150)
    email: Optional[str] = Field(default=None, max_length=150)
    password: str = Field(..., min_length=4, max_length=72)
    role: RoleType = "student"
    group_id: Optional[int] = None
    is_active: bool = True


class UserUpdate(BaseModel):
    username: Optional[str] = Field(default=None, min_length=3, max_length=100)
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    email: Optional[str] = Field(default=None, max_length=150)
    password: Optional[str] = Field(default=None, min_length=4, max_length=72)
    role: Optional[RoleType] = None
    group_id: Optional[int] = None
    is_active: Optional[bool] = None


class UserResponse(BaseModel):
    id: int
    username: str
    full_name: str
    email: Optional[str] = None
    role: RoleType
    group_id: Optional[int] = None
    group_name: Optional[str] = None
    is_active: bool
    has_face_reference: bool = False
    reference_photo_url: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ---------- Courses ----------
class CourseBase(BaseModel):
    code: str = Field(..., min_length=2, max_length=30)
    title: str = Field(..., min_length=2, max_length=200)
    description: Optional[str] = None
    credits: int = Field(default=5, ge=1, le=20)
    semester: str = Field(default="2026-2027 Осень", max_length=50)
    teacher_id: Optional[int] = None
    group_ids: List[int] = Field(default_factory=list)


class CourseCreate(CourseBase):
    pass


class CourseUpdate(BaseModel):
    code: Optional[str] = Field(default=None, min_length=2, max_length=30)
    title: Optional[str] = Field(default=None, min_length=2, max_length=200)
    description: Optional[str] = None
    credits: Optional[int] = Field(default=None, ge=1, le=20)
    semester: Optional[str] = Field(default=None, max_length=50)
    teacher_id: Optional[int] = None
    group_ids: Optional[List[int]] = None


class GroupShort(BaseModel):
    id: int
    name: str

    model_config = ConfigDict(from_attributes=True)


class CourseResponse(BaseModel):
    id: int
    code: str
    title: str
    description: Optional[str] = None
    credits: int
    semester: str
    teacher_id: Optional[int] = None
    teacher_name: Optional[str] = None
    groups: List[GroupShort] = Field(default_factory=list)
    lectures_count: int = 0
    exams_count: int = 0
    completed_lectures_count: int = 0
    created_at: datetime


# ---------- Lectures ----------
class LectureCreate(BaseModel):
    course_id: int
    title: str = Field(..., min_length=1, max_length=200)
    description: Optional[str] = ""
    media_url: str = Field(..., min_length=1, max_length=500)
    media_type: MediaType = "video"
    order_index: int = Field(default=0, ge=0)
    duration_seconds: Optional[int] = Field(default=None, ge=0)


class LectureUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    description: Optional[str] = None
    media_url: Optional[str] = Field(default=None, min_length=1, max_length=500)
    media_type: Optional[MediaType] = None
    order_index: Optional[int] = Field(default=None, ge=0)
    duration_seconds: Optional[int] = Field(default=None, ge=0)


class LectureResponse(BaseModel):
    id: int
    course_id: int
    title: str
    description: Optional[str] = None
    media_url: str
    media_type: MediaType
    order_index: int
    duration_seconds: Optional[int] = None
    watched_seconds: int = 0
    completed: bool = False
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class LectureProgressUpdate(BaseModel):
    watched_seconds: int = Field(..., ge=0)
    completed: bool = False


# ---------- Questions & Exams ----------
class QuestionPayload(BaseModel):
    id: Optional[int] = None
    text: str = Field(..., min_length=1)
    options: List[str] = Field(..., min_length=2)
    correct_option_index: int = Field(..., ge=0)
    media_url: Optional[str] = None
    points: int = Field(default=1, ge=1, le=100)
    order_index: int = Field(default=0, ge=0)


class QuestionAdminResponse(BaseModel):
    id: int
    text: str
    options: List[str]
    correct_option_index: int
    media_url: Optional[str] = None
    points: int
    order_index: int

    model_config = ConfigDict(from_attributes=True)


class QuestionStudentResponse(BaseModel):
    """Strictly omits correct_option_index so answers never leak to students."""

    id: int
    text: str
    options: List[str]
    media_url: Optional[str] = None
    points: int
    order_index: int

    model_config = ConfigDict(from_attributes=True)


class ExamCreate(BaseModel):
    course_id: int
    title: str = Field(..., min_length=1, max_length=200)
    description: Optional[str] = ""
    exam_type: ExamType = "quiz"
    duration_minutes: int = Field(default=30, ge=1, le=300)
    passing_score: int = Field(default=50, ge=0, le=100)
    max_attempts: int = Field(default=1, ge=1, le=20)
    proctoring_enabled: bool = True
    shuffle_questions: bool = False
    is_published: bool = True
    available_from: Optional[datetime] = None
    available_until: Optional[datetime] = None
    questions: List[QuestionPayload] = Field(default_factory=list)


class ExamUpdate(BaseModel):
    course_id: Optional[int] = None
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    description: Optional[str] = None
    exam_type: Optional[ExamType] = None
    duration_minutes: Optional[int] = Field(default=None, ge=1, le=300)
    passing_score: Optional[int] = Field(default=None, ge=0, le=100)
    max_attempts: Optional[int] = Field(default=None, ge=1, le=20)
    proctoring_enabled: Optional[bool] = None
    shuffle_questions: Optional[bool] = None
    is_published: Optional[bool] = None
    available_from: Optional[datetime] = None
    available_until: Optional[datetime] = None
    questions: Optional[List[QuestionPayload]] = None


class ExamAdminResponse(BaseModel):
    id: int
    course_id: int
    course_code: Optional[str] = None
    course_title: Optional[str] = None
    title: str
    description: Optional[str] = None
    exam_type: ExamType
    duration_minutes: int
    passing_score: int
    max_attempts: int
    proctoring_enabled: bool
    shuffle_questions: bool
    is_published: bool
    available_from: Optional[datetime] = None
    available_until: Optional[datetime] = None
    created_at: datetime
    questions: List[QuestionAdminResponse] = Field(default_factory=list)


class StudentAttemptSummary(BaseModel):
    id: int
    status: str
    review_status: str
    score: Optional[int] = None
    letter_grade: str = "—"
    trust_score: int
    started_at: datetime
    submitted_at: Optional[datetime] = None


class ExamStudentListItem(BaseModel):
    id: int
    course_id: int
    course_code: Optional[str] = None
    course_title: Optional[str] = None
    title: str
    description: Optional[str] = None
    exam_type: ExamType
    duration_minutes: int
    passing_score: int
    max_attempts: int
    proctoring_enabled: bool
    is_published: bool
    available_from: Optional[datetime] = None
    available_until: Optional[datetime] = None
    questions_count: int = 0
    attempts_used: int = 0
    in_progress_attempt_id: Optional[int] = None
    latest_attempt: Optional[StudentAttemptSummary] = None
    created_at: datetime


class AttemptAnswersPatch(BaseModel):
    answers: Dict[str, int] = Field(default_factory=dict)
    question_timings: Optional[Dict[str, dict]] = None


class AttemptSubmitRequest(BaseModel):
    answers: Dict[str, int] = Field(default_factory=dict)
    question_timings: Optional[Dict[str, dict]] = None


class AttemptSessionResponse(BaseModel):
    attempt_id: int
    exam_id: int
    course_id: int
    exam_title: str
    exam_type: ExamType
    duration_minutes: int
    passing_score: int
    proctoring_enabled: bool
    status: str
    started_at: datetime
    expires_at: Optional[datetime] = None
    remaining_seconds: Optional[int] = None
    trust_score: int
    answers: Dict[str, int] = Field(default_factory=dict)
    questions: List[QuestionStudentResponse] = Field(default_factory=list)


class AttemptSubmitResponse(BaseModel):
    attempt_id: int
    exam_id: int
    status: str
    score: int
    letter_grade: str
    gpa_points: float
    passed: bool
    correct_count: int
    total_questions: int
    trust_score: int
    submitted_at: datetime


# ---------- Course Detail ----------
class CourseDetailResponse(BaseModel):
    course: CourseResponse
    lectures: List[LectureResponse] = Field(default_factory=list)
    exams: List[ExamStudentListItem] = Field(default_factory=list)


# ---------- Proctoring & Reports ----------
class AttemptReviewRequest(BaseModel):
    review_status: ReviewStatusType
    review_comment: Optional[str] = None
    allow_retake: bool = False


class ViolationItemResponse(BaseModel):
    id: int
    question_id: Optional[int] = None
    violation_type: str
    severity: ViolationSeverity
    details: Optional[str] = None
    screenshot_url: Optional[str] = None
    timestamp: datetime

    model_config = ConfigDict(from_attributes=True)
