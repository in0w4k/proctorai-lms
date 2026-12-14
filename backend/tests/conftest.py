import asyncio
from typing import AsyncGenerator

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from backend.app.main import app
from backend.core.dependencies import (
    get_audio_service,
    get_face_id_service,
    get_s3_service,
    get_vision_service,
)
from backend.core.security import get_password_hash
from backend.database.models import Course, Exam, Group, Lecture, Question, User
from backend.database.session import Base, get_async_session


class FakeVisionService:
    def __init__(self):
        self.cleared_attempts = []

    def clear_attempt(self, attempt_id: int) -> None:
        self.cleared_attempts.append(attempt_id)

    def check_preflight(self, img_np) -> dict:
        return {
            "calibrated": True,
            "person_count": 1,
            "face_detected": True,
            "message": "OK",
        }

    def calibrate_attempt(self, img_np, attempt_id: int) -> dict:
        return {
            "calibrated": True,
            "person_count": 1,
            "face_detected": True,
            "message": "OK",
        }

    def process_frame(self, img_np, attempt_id: int) -> dict:
        return {
            "person_count": 1,
            "head_direction": "Facing Forward",
            "warnings": [],
        }


class FakeAudioService:
    def __init__(self, text: str = "Помоги мне с вопросом"):
        self.text = text

    def transcribe_audio(self, audio_bytes: bytes) -> str:
        return self.text


class FakeFaceIdService:
    available = True

    def extract_embedding(self, img_np):
        return [0.5, 0.5, 0.5, 0.5]

    def verify_face(self, img_np, reference_embedding, threshold=0.4):
        return {
            "checked": True,
            "verified": True,
            "similarity": 0.92,
            "face_detected": True,
        }


class FakeS3Service:
    def upload_file(self, file_bytes: bytes, filename: str, content_type: str, prefix: str = "media") -> str:
        return f"http://127.0.0.1:9000/proctoring-media/{prefix}/{filename}"

    def delete_by_url(self, url: str) -> None:
        return None


@pytest_asyncio.fixture()
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_maker = async_sessionmaker(bind=engine, expire_on_commit=False)

    async def override_get_session() -> AsyncGenerator[AsyncSession, None]:
        async with session_maker() as session:
            yield session

    fake_vision = FakeVisionService()
    fake_audio = FakeAudioService()
    fake_face_id = FakeFaceIdService()
    fake_s3 = FakeS3Service()

    app.dependency_overrides[get_async_session] = override_get_session
    app.dependency_overrides[get_vision_service] = lambda: fake_vision
    app.dependency_overrides[get_audio_service] = lambda: fake_audio
    app.dependency_overrides[get_face_id_service] = lambda: fake_face_id
    app.dependency_overrides[get_s3_service] = lambda: fake_s3

    async with session_maker() as session:
        yield session

    app.dependency_overrides.clear()
    await engine.dispose()


@pytest_asyncio.fixture()
async def seeded_client(db_session: AsyncSession):
    group = Group(name="CS-2401", faculty="FIT", course_year=2)
    other_group = Group(name="SE-2402", faculty="SE", course_year=2)
    db_session.add_all([group, other_group])
    await db_session.flush()

    admin = User(
        username="admin",
        full_name="Admin User",
        email="admin@test.kz",
        hashed_password=get_password_hash("adminpass"),
        role="admin",
        is_active=True,
    )
    teacher = User(
        username="teacher",
        full_name="Teacher User",
        email="teacher@test.kz",
        hashed_password=get_password_hash("teacherpass"),
        role="teacher",
        is_active=True,
    )
    student = User(
        username="student1",
        full_name="Student One",
        email="student1@test.kz",
        hashed_password=get_password_hash("studentpass"),
        role="student",
        group_id=group.id,
        is_active=True,
    )
    other_student = User(
        username="student2",
        full_name="Student Two",
        email="student2@test.kz",
        hashed_password=get_password_hash("studentpass"),
        role="student",
        group_id=other_group.id,
        is_active=True,
    )
    db_session.add_all([admin, teacher, student, other_student])
    await db_session.flush()

    course = Course(
        code="CS201",
        title="Algorithms",
        description="Test course",
        credits=5,
        semester="2026-2027 Осень",
        teacher_id=teacher.id,
    )
    course.groups = [group]
    db_session.add(course)
    await db_session.flush()

    lecture = Lecture(
        course_id=course.id,
        title="Lecture 1",
        description="Intro",
        media_url="http://127.0.0.1:9000/proctoring-media/media/lec1.mp4",
        media_type="video",
        order_index=1,
    )
    exam = Exam(
        course_id=course.id,
        title="Midterm 1",
        description="Test exam",
        exam_type="midterm",
        duration_minutes=30,
        passing_score=50,
        max_attempts=1,
        proctoring_enabled=True,
        shuffle_questions=False,
        is_published=True,
    )
    db_session.add_all([lecture, exam])
    await db_session.flush()

    q1 = Question(
        exam_id=exam.id,
        text="2 + 2 = ?",
        options=["3", "4", "5", "6"],
        correct_option_index=1,
        points=1,
        order_index=0,
    )
    q2 = Question(
        exam_id=exam.id,
        text="Binary search complexity?",
        options=["O(N)", "O(1)", "O(log N)", "O(N^2)"],
        correct_option_index=2,
        points=1,
        order_index=1,
    )
    db_session.add_all([q1, q2])
    await db_session.commit()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield {
            "client": client,
            "db": db_session,
            "group": group,
            "other_group": other_group,
            "admin": admin,
            "teacher": teacher,
            "student": student,
            "other_student": other_student,
            "course": course,
            "lecture": lecture,
            "exam": exam,
            "questions": [q1, q2],
        }


async def login_and_headers(client: AsyncClient, username: str, password: str) -> dict:
    res = await client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}
