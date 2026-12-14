import pytest

from backend.tests.conftest import login_and_headers


@pytest.mark.asyncio
async def test_full_exam_attempt_lifecycle_resume_submit_and_retake(seeded_client):
    client = seeded_client["client"]
    exam = seeded_client["exam"]
    q1, q2 = seeded_client["questions"]
    student_headers = await login_and_headers(client, "student1", "studentpass")
    teacher_headers = await login_and_headers(client, "teacher", "teacherpass")

    # 1. Start attempt
    start1 = await client.post(f"/api/v1/exams/{exam.id}/start", headers=student_headers)
    assert start1.status_code == 200
    attempt_id = start1.json()["attempt_id"]

    # 2. Save draft answer (simulate partial progress before refresh)
    patch_res = await client.patch(
        f"/api/v1/attempts/{attempt_id}/answers",
        headers=student_headers,
        json={"answers": {str(q1.id): 1}},
    )
    assert patch_res.status_code == 200

    # 3. Re-calling /start resumes the same in_progress attempt with saved answers
    start2 = await client.post(f"/api/v1/exams/{exam.id}/start", headers=student_headers)
    assert start2.status_code == 200
    assert start2.json()["attempt_id"] == attempt_id
    assert start2.json()["answers"] == {str(q1.id): 1}

    # 4. Submit with q2 correct as well -> 100%, grade A
    submit_res = await client.post(
        f"/api/v1/attempts/{attempt_id}/submit",
        headers=student_headers,
        json={"answers": {str(q1.id): 1, str(q2.id): 2}},
    )
    assert submit_res.status_code == 200, submit_res.text
    sub_data = submit_res.json()
    assert sub_data["score"] == 100
    assert sub_data["letter_grade"] == "A"
    assert sub_data["gpa_points"] == 4.0
    assert sub_data["passed"] is True

    # 5. Max attempts (1) blocks another start
    blocked = await client.post(f"/api/v1/exams/{exam.id}/start", headers=student_headers)
    assert blocked.status_code == 403

    # 6. Student dashboard & transcript reflect score
    dash = await client.get("/api/v1/students/me/dashboard", headers=student_headers)
    assert dash.status_code == 200
    assert dash.json()["kpis"]["gpa"] == 4.0

    grades = await client.get("/api/v1/students/me/grades", headers=student_headers)
    assert grades.status_code == 200
    assert len(grades.json()["items"]) == 1
    assert grades.json()["items"][0]["score"] == 100

    # 7. Teacher reviews & grants retake -> student can start a new attempt
    review_res = await client.patch(
        f"/api/v1/proctoring/attempts/{attempt_id}/review",
        headers=teacher_headers,
        json={"review_status": "rejected", "review_comment": "Пересдача", "allow_retake": True},
    )
    assert review_res.status_code == 200
    assert review_res.json()["attempt_status"] == "invalidated"

    restart = await client.post(f"/api/v1/exams/{exam.id}/start", headers=student_headers)
    assert restart.status_code == 200
    assert restart.json()["attempt_id"] != attempt_id
