from datetime import datetime, timedelta, timezone

import pytest

from backend.database.models import ExamAttempt, Question, ViolationLog
from backend.services.psychometrics_service import analyze_exam_quality
from backend.tests.conftest import login_and_headers


def test_psychometrics_computes_ctt_rasch_distractors_and_violations():
    now = datetime.now(timezone.utc)

    class DummyExam:
        id = 1
        title = "Demo Exam"
        exam_type = "midterm"
        passing_score = 60

    q1 = Question(id=1, exam_id=1, text="Good Item", options=["A", "B", "C", "D"], correct_option_index=0, points=1, order_index=0)
    q2 = Question(id=2, exam_id=1, text="Defective Item", options=["A", "B", "C", "D"], correct_option_index=0, points=1, order_index=1)
    q3 = Question(id=3, exam_id=1, text="Easy Item", options=["A", "B", "C", "D"], correct_option_index=0, points=1, order_index=2)
    q4 = Question(id=4, exam_id=1, text="Core Item", options=["A", "B", "C", "D"], correct_option_index=0, points=1, order_index=3)

    # Strong students (1..3) get q1=0, q3=0, q4=0 (right) -> total 3..4, while missing q2 (q2=1)
    # Weak students (4..6) miss q1, q4 -> total 1..2, while getting q2=0 (right) -> negative D/r_pb on q2!
    attempts = []
    specs = [
        (1, 75, {"1": 0, "2": 1, "3": 0, "4": 0}, {"1": {"time_spent_sec": 20, "answer_changes": 0}, "2": {"time_spent_sec": 35, "answer_changes": 2}, "3": {"time_spent_sec": 10, "answer_changes": 0}, "4": {"time_spent_sec": 15, "answer_changes": 0}}),
        (2, 75, {"1": 0, "2": 1, "3": 0, "4": 0}, {"1": {"time_spent_sec": 22, "answer_changes": 0}, "2": {"time_spent_sec": 40, "answer_changes": 1}, "3": {"time_spent_sec": 12, "answer_changes": 0}, "4": {"time_spent_sec": 16, "answer_changes": 0}}),
        (3, 100, {"1": 0, "2": 0, "3": 0, "4": 0}, {"1": {"time_spent_sec": 18, "answer_changes": 0}, "2": {"time_spent_sec": 30, "answer_changes": 0}, "3": {"time_spent_sec": 11, "answer_changes": 0}, "4": {"time_spent_sec": 14, "answer_changes": 0}}),
        (4, 50, {"1": 1, "2": 0, "3": 0, "4": 1}, {"1": {"time_spent_sec": 15, "answer_changes": 1}, "2": {"time_spent_sec": 25, "answer_changes": 0}, "3": {"time_spent_sec": 9, "answer_changes": 0}, "4": {"time_spent_sec": 18, "answer_changes": 0}}),
        (5, 50, {"1": 2, "2": 0, "3": 0, "4": 1}, {"1": {"time_spent_sec": 14, "answer_changes": 0}, "2": {"time_spent_sec": 22, "answer_changes": 0}, "3": {"time_spent_sec": 8, "answer_changes": 0}, "4": {"time_spent_sec": 17, "answer_changes": 0}}),
        (6, 25, {"1": 1, "2": 1, "3": 0, "4": 1}, {"1": {"time_spent_sec": 12, "answer_changes": 0}, "2": {"time_spent_sec": 20, "answer_changes": 0}, "3": {"time_spent_sec": 7, "answer_changes": 0}, "4": {"time_spent_sec": 16, "answer_changes": 0}}),
    ]
    for aid, sc, ans, tim in specs:
        attempts.append(
            ExamAttempt(
                id=aid,
                user_id=aid,
                exam_id=1,
                status="submitted",
                score=sc,
                answers=ans,
                question_timings=tim,
                started_at=now - timedelta(minutes=10),
                submitted_at=now,
            )
        )

    violations = [
        ViolationLog(id=1, attempt_id=1, user_id=1, exam_id=1, question_id=2, violation_type="TAB_SWITCH", severity="high", timestamp=now),
        ViolationLog(id=2, attempt_id=2, user_id=2, exam_id=1, question_id=2, violation_type="PHONE_DETECTED", severity="high", timestamp=now),
        ViolationLog(id=3, attempt_id=4, user_id=4, exam_id=1, question_id=2, violation_type="GAZE_AWAY", severity="medium", timestamp=now),
    ]

    report = analyze_exam_quality(DummyExam(), [q1, q2, q3, q4], attempts, violations)
    assert report["summary"]["attempts_count"] == 6
    assert report["summary"]["cronbach_alpha"] is not None

    item1, item2, item3, _item4 = report["items"]
    assert item1["discrimination_d"] > 0.5
    assert item1["point_biserial_r"] > 0.4
    assert item1["quality_verdict"] == "excellent"

    # q2 has negative discrimination and 50% violation rate
    assert item2["point_biserial_r"] < 0
    assert item2["quality_verdict"] == "defective"
    assert item2["violation_rate"] == 50.0

    # q3 is too easy (p=1.0) and negative Rasch difficulty
    assert item3["difficulty_p"] == 1.0
    assert item3["difficulty_label"] == "too_easy"
    assert item3["rasch_b"] < 0
    assert len(item3["icc_curve"]) == 11


@pytest.mark.asyncio
async def test_exam_analytics_endpoint_rbac_and_payload(seeded_client):
    client = seeded_client["client"]
    exam = seeded_client["exam"]
    q1, q2 = seeded_client["questions"]
    student_headers = await login_and_headers(client, "student1", "studentpass")
    teacher_headers = await login_and_headers(client, "teacher", "teacherpass")

    # Student blocked
    assert (await client.get(f"/api/v1/exams/{exam.id}/analytics", headers=student_headers)).status_code == 403

    # Submit an attempt with timings
    start = await client.post(f"/api/v1/exams/{exam.id}/start", headers=student_headers)
    att_id = start.json()["attempt_id"]
    await client.post(
        f"/api/v1/attempts/{att_id}/submit",
        headers=student_headers,
        json={
            "answers": {str(q1.id): 1, str(q2.id): 2},
            "question_timings": {
                str(q1.id): {"time_spent_sec": 12.5, "answer_changes": 0},
                str(q2.id): {"time_spent_sec": 18.0, "answer_changes": 1},
            },
        },
    )

    res = await client.get(f"/api/v1/exams/{exam.id}/analytics", headers=teacher_headers)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["summary"]["attempts_count"] == 1
    assert len(body["items"]) == 2
    assert body["items"][0]["avg_time_sec"] == 12.5
