import base64
import threading
from types import SimpleNamespace

import numpy as np
import pytest
from sqlalchemy.future import select

from backend.core.constants import calculate_grade
from backend.database.models import ExamAttempt, ViolationLog
from backend.services.audio_service import filter_hallucinations
from backend.services.vision_service import VisionService
from backend.tests.conftest import login_and_headers
from backend.utils.image_utils import decode_base64_to_cv2, encode_cv2_to_jpeg
from backend.utils.math_utils import normalize_angle_diff


def test_normalize_angle_diff_handles_180_wraparound():
    assert abs(normalize_angle_diff(-178.0, 179.0) - 3.0) < 1e-6
    assert abs(normalize_angle_diff(179.0, -178.0) - (-3.0)) < 1e-6
    assert abs(normalize_angle_diff(10.0, -5.0) - 15.0) < 1e-6


def test_filter_hallucinations():
    assert filter_hallucinations("   ") == ""
    assert filter_hallucinations("Субтитры создавал DimaTorzok") == ""
    assert filter_hallucinations("Спасибо за просмотр!") == ""
    assert filter_hallucinations("!!") == ""
    assert filter_hallucinations("Какой ответ в третьем вопросе?") == "Какой ответ в третьем вопросе?"


def test_calculate_grade_scale():
    assert calculate_grade(97) == ("A", 4.0)
    assert calculate_grade(86) == ("B+", 3.33)
    assert calculate_grade(45) == ("F", 0.0)
    assert calculate_grade(None) == ("—", 0.0)


def test_image_encode_decode_and_invalid_input():
    blank = np.zeros((60, 80, 3), dtype=np.uint8)
    jpeg = encode_cv2_to_jpeg(blank)
    b64 = "data:image/jpeg;base64," + base64.b64encode(jpeg).decode("ascii")
    decoded = decode_base64_to_cv2(b64)
    assert decoded.shape == (60, 80, 3)

    with pytest.raises(ValueError):
        decode_base64_to_cv2("not-valid-base64!!!")


@pytest.mark.asyncio
async def test_audio_and_client_event_create_single_violation_and_deduct_trust(seeded_client):
    client = seeded_client["client"]
    db = seeded_client["db"]
    exam = seeded_client["exam"]
    student_headers = await login_and_headers(client, "student1", "studentpass")
    teacher_headers = await login_and_headers(client, "teacher", "teacherpass")

    start_res = await client.post(f"/api/v1/exams/{exam.id}/start", headers=student_headers)
    attempt_id = start_res.json()["attempt_id"]

    # Audio speech violation: should write ONLY ONE ViolationLog (not two!) and save details
    audio_res = await client.post(
        "/api/v1/proctoring/analyze-audio",
        headers=student_headers,
        data={"attempt_id": str(attempt_id)},
        files={"file": ("audio.webm", b"fake-audio-bytes", "audio/webm")},
    )
    assert audio_res.status_code == 200, audio_res.text
    assert audio_res.json()["speech_detected"] is True
    assert audio_res.json()["trust_score"] == 90  # 100 - 10

    # Tab switch violation
    tab_res = await client.post(
        "/api/v1/proctoring/log-event",
        headers=student_headers,
        json={"attempt_id": attempt_id, "violation_type": "TAB_SWITCH", "details": "Switched tab"},
    )
    assert tab_res.status_code == 200
    assert tab_res.json()["trust_score"] == 75  # 90 - 15

    # Verify DB has exactly 2 logs with attempt_id set
    logs = (
        await db.execute(select(ViolationLog).where(ViolationLog.attempt_id == attempt_id))
    ).scalars().all()
    assert len(logs) == 2
    assert logs[0].details == "Помоги мне с вопросом"

    # Verify Proctoring Center detail endpoint returns sorted timeline & breakdown
    detail_res = await client.get(
        f"/api/v1/proctoring/attempts/{attempt_id}",
        headers=teacher_headers,
    )
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["attempt"]["trust_score"] == 75
    assert len(detail["violations"]) == 2
    assert len(detail["question_breakdown"]) == 2


@pytest.mark.asyncio
async def test_preflight_check_does_not_create_attempt(seeded_client):
    client = seeded_client["client"]
    db = seeded_client["db"]
    student_headers = await login_and_headers(client, "student1", "studentpass")

    blank = np.zeros((60, 80, 3), dtype=np.uint8)
    b64 = "data:image/jpeg;base64," + base64.b64encode(encode_cv2_to_jpeg(blank)).decode("ascii")

    res = await client.post(
        "/api/v1/proctoring/preflight-check",
        headers=student_headers,
        json={"image_base64": b64},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["calibrated"] is True
    assert body["face_detected"] is True

    attempts = (await db.execute(select(ExamAttempt))).scalars().all()
    assert len(attempts) == 0


def test_filter_hallucinations_catches_repetition_loops():
    assert filter_hallucinations("Пошла на даху и зашла на даху и зашла на даху и зашла.") == ""
    assert (
        filter_hallucinations(
            "Дни бусырек хрейте взятдаю дни бусырек хрейте взятдаю дни бусырек"
        )
        == ""
    )
    normal = "Подскажи пожалуйста какой вариант ответа правильный"
    assert filter_hallucinations(normal) == normal


def test_vision_cooldown_prevents_3s_spam(monkeypatch):
    svc = VisionService.__new__(VisionService)
    svc._lock = threading.Lock()
    svc.baselines = {
        42: {"pitch": 0.0, "yaw": 0.0, "gaze_h": 0.0, "gaze_v": 0.0, "samples": 1}
    }
    svc.streaks = {}
    svc.last_alert_ts = {}
    svc._detect_objects = lambda img: {
        "person_count": 0,
        "mobile_detected": False,
        "forbidden_items": [],
    }
    svc.face_mesh = SimpleNamespace(process=lambda rgb: SimpleNamespace(multi_face_landmarks=[]))

    now = [10.0]
    monkeypatch.setattr("backend.services.vision_service.time.monotonic", lambda: now[0])
    frame = np.zeros((48, 64, 3), dtype=np.uint8)

    assert svc.YAW_THRESH == 26.0
    assert svc.PITCH_THRESH == 22.0

    # Frame 1 (t=10): streak=1 -> no alert yet
    assert svc.process_frame(frame, 42)["warnings"] == []

    # Frame 2 (t=13): streak=2 -> emits NO_PERSON once
    now[0] = 13.0
    warnings = svc.process_frame(frame, 42)["warnings"]
    assert [w["type"] for w in warnings] == ["NO_PERSON"]

    # Frames at t=16, t=19, t=22 -> suppressed during 15s cooldown
    for ts in (16.0, 19.0, 22.0):
        now[0] = ts
        assert svc.process_frame(frame, 42)["warnings"] == []

    # Frame at t=28 (>= 15s after t=13) -> allowed again
    now[0] = 28.0
    warnings_after = svc.process_frame(frame, 42)["warnings"]
    assert [w["type"] for w in warnings_after] == ["NO_PERSON"]

    svc.clear_attempt(42)
    assert 42 not in svc.last_alert_ts
