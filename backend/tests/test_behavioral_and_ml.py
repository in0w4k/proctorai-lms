import base64
from datetime import datetime, timedelta, timezone

import numpy as np
import pytest

from backend.database.models import ExamAttempt, ViolationLog
from backend.services.behavior_service import score_attempt_behavior
from backend.tests.conftest import login_and_headers
from backend.utils.image_utils import encode_cv2_to_jpeg
from backend.utils.math_utils import (
    compute_gaze_ratio,
    compute_mouth_aspect_ratio,
    cosine_similarity,
)


class _Lm:
    def __init__(self, x: float, y: float):
        self.x = x
        self.y = y


def test_gaze_mar_and_cosine_similarity():
    lms = [_Lm(0.5, 0.5) for _ in range(478)]
    # Left eye bounds [0.2..0.4] x [0.3..0.4], iris at center (0.3, 0.35)
    lms[33] = _Lm(0.2, 0.35)
    lms[133] = _Lm(0.4, 0.35)
    lms[159] = _Lm(0.3, 0.3)
    lms[145] = _Lm(0.3, 0.4)
    lms[468] = _Lm(0.3, 0.35)

    # Right eye bounds [0.6..0.8] x [0.3..0.4], iris at center (0.7, 0.35)
    lms[362] = _Lm(0.6, 0.35)
    lms[263] = _Lm(0.8, 0.35)
    lms[386] = _Lm(0.7, 0.3)
    lms[374] = _Lm(0.7, 0.4)
    lms[473] = _Lm(0.7, 0.35)

    gh, gv = compute_gaze_ratio(lms)
    assert abs(gh - 0.5) < 1e-5
    assert abs(gv - 0.5) < 1e-5

    # Open mouth: vert=0.05, horiz=0.10 -> MAR=0.50
    lms[13] = _Lm(0.5, 0.60)
    lms[14] = _Lm(0.5, 0.65)
    lms[78] = _Lm(0.45, 0.625)
    lms[308] = _Lm(0.55, 0.625)
    assert abs(compute_mouth_aspect_ratio(lms) - 0.5) < 1e-5

    assert abs(cosine_similarity([1.0, 0.0], [1.0, 0.0]) - 1.0) < 1e-5
    assert abs(cosine_similarity([1.0, 0.0], [0.0, 1.0]) - 0.0) < 1e-5


def test_behavior_isolation_forest_distinguishes_clean_vs_anomalous():
    now = datetime.now(timezone.utc)
    clean_attempt = ExamAttempt(
        id=1,
        user_id=1,
        exam_id=1,
        status="submitted",
        question_timings={
            "1": {"time_spent_sec": 22.0, "answer_changes": 0},
            "2": {"time_spent_sec": 28.0, "answer_changes": 1},
        },
        started_at=now - timedelta(minutes=10),
        submitted_at=now,
    )
    clean_res = score_attempt_behavior(clean_attempt, [])
    assert clean_res["anomaly_score"] <= 25
    assert clean_res["is_anomalous"] is False

    bad_attempt = ExamAttempt(
        id=2,
        user_id=2,
        exam_id=1,
        status="submitted",
        question_timings={
            "1": {"time_spent_sec": 1.8, "answer_changes": 0},
            "2": {"time_spent_sec": 2.1, "answer_changes": 0},
        },
        started_at=now - timedelta(minutes=5),
        submitted_at=now,
    )
    burst_viols = [
        ViolationLog(id=1, attempt_id=2, user_id=2, exam_id=1, violation_type="PHONE_DETECTED", severity="high", timestamp=now - timedelta(seconds=20)),
        ViolationLog(id=2, attempt_id=2, user_id=2, exam_id=1, violation_type="TAB_SWITCH", severity="high", timestamp=now - timedelta(seconds=15)),
        ViolationLog(id=3, attempt_id=2, user_id=2, exam_id=1, violation_type="COPY_PASTE", severity="high", timestamp=now - timedelta(seconds=10)),
        ViolationLog(id=4, attempt_id=2, user_id=2, exam_id=1, violation_type="IDENTITY_MISMATCH", severity="high", timestamp=now - timedelta(seconds=5)),
    ]
    bad_res = score_attempt_behavior(bad_attempt, burst_viols)
    assert bad_res["anomaly_score"] >= 80
    assert bad_res["is_anomalous"] is True
    assert bad_res["burst_penalty"] == 10
    assert bad_res["max_burst_60s"] == 4


@pytest.mark.asyncio
async def test_face_reference_enrollment_and_preflight_similarity(seeded_client):
    client = seeded_client["client"]
    student_headers = await login_and_headers(client, "student1", "studentpass")

    blank = np.zeros((80, 80, 3), dtype=np.uint8)
    b64 = "data:image/jpeg;base64," + base64.b64encode(encode_cv2_to_jpeg(blank)).decode("ascii")

    enroll = await client.post(
        "/api/v1/auth/me/face-reference",
        headers=student_headers,
        json={"image_base64": b64},
    )
    assert enroll.status_code == 200, enroll.text
    assert enroll.json()["has_face_reference"] is True

    pre = await client.post(
        "/api/v1/proctoring/preflight-check",
        headers=student_headers,
        json={"image_base64": b64},
    )
    assert pre.status_code == 200
    assert pre.json()["identity_verified"] is True
    assert pre.json()["identity_similarity"] == 0.92
