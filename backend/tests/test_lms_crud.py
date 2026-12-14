import pytest

from backend.tests.conftest import login_and_headers


@pytest.mark.asyncio
async def test_users_and_groups_crud_and_self_delete_guard(seeded_client):
    client = seeded_client["client"]
    admin_headers = await login_and_headers(client, "admin", "adminpass")
    group = seeded_client["group"]
    admin = seeded_client["admin"]

    # Create user returns full user payload (not just status: success)
    res = await client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "username": "student_new",
            "full_name": "Иванов Иван",
            "email": "ivan@test.kz",
            "password": "pass123",
            "role": "student",
            "group_id": group.id,
        },
    )
    assert res.status_code == 201, res.text
    created = res.json()
    assert created["username"] == "student_new"
    assert created["group_name"] == "CS-2401"
    assert "id" in created

    # Admin cannot delete themselves
    self_del = await client.delete(f"/api/v1/users/{admin.id}", headers=admin_headers)
    assert self_del.status_code == 400


@pytest.mark.asyncio
async def test_exam_and_lecture_json_put_preserves_media_url(seeded_client):
    client = seeded_client["client"]
    teacher_headers = await login_and_headers(client, "teacher", "teacherpass")
    course = seeded_client["course"]
    lecture = seeded_client["lecture"]
    exam = seeded_client["exam"]
    q1, q2 = seeded_client["questions"]

    # PUT /lectures/{id} accepts JSON and updates cleanly
    lec_res = await client.put(
        f"/api/v1/lectures/{lecture.id}",
        headers=teacher_headers,
        json={"title": "Lecture 1 Updated", "description": "New desc"},
    )
    assert lec_res.status_code == 200, lec_res.text
    assert lec_res.json()["title"] == "Lecture 1 Updated"
    assert lec_res.json()["media_url"] == lecture.media_url

    # PUT /exams/{id} accepts JSON and preserves media_url on questions
    media_url = "http://127.0.0.1:9000/proctoring-media/media/q1.png"
    exam_res = await client.put(
        f"/api/v1/exams/{exam.id}",
        headers=teacher_headers,
        json={
            "course_id": course.id,
            "title": "Midterm 1 Updated",
            "duration_minutes": 45,
            "passing_score": 60,
            "max_attempts": 2,
            "questions": [
                {
                    "id": q1.id,
                    "text": "Updated Q1",
                    "options": ["A", "B", "C", "D"],
                    "correct_option_index": 1,
                    "media_url": media_url,
                    "points": 2,
                    "order_index": 0,
                },
                {
                    "id": q2.id,
                    "text": q2.text,
                    "options": q2.options,
                    "correct_option_index": q2.correct_option_index,
                    "points": 1,
                    "order_index": 1,
                },
            ],
        },
    )
    assert exam_res.status_code == 200, exam_res.text
    body = exam_res.json()
    assert body["title"] == "Midterm 1 Updated"
    assert body["questions"][0]["media_url"] == media_url
    assert body["questions"][0]["points"] == 2
