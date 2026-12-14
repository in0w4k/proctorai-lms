import pytest

from backend.tests.conftest import login_and_headers


@pytest.mark.asyncio
async def test_unauthenticated_endpoints_rejected(seeded_client):
    client = seeded_client["client"]
    for method, url in [
        ("GET", "/api/v1/auth/me"),
        ("GET", "/api/v1/users"),
        ("GET", "/api/v1/courses"),
        ("GET", "/api/v1/exams"),
        ("GET", "/api/v1/proctoring/attempts"),
        ("GET", "/api/v1/students/me/dashboard"),
    ]:
        res = await client.request(method, url)
        assert res.status_code == 401, f"{method} {url} -> {res.status_code}"


@pytest.mark.asyncio
async def test_role_based_access_control(seeded_client):
    client = seeded_client["client"]
    student_headers = await login_and_headers(client, "student1", "studentpass")
    teacher_headers = await login_and_headers(client, "teacher", "teacherpass")

    # Student cannot access admin or teacher endpoints
    assert (await client.get("/api/v1/users", headers=student_headers)).status_code == 403
    assert (await client.get("/api/v1/proctoring/attempts", headers=student_headers)).status_code == 403
    assert (
        await client.post(
            "/api/v1/courses",
            headers=student_headers,
            json={"code": "XX101", "title": "Hack", "credits": 3},
        )
    ).status_code == 403

    # Teacher cannot manage users or groups
    assert (
        await client.post(
            "/api/v1/groups",
            headers=teacher_headers,
            json={"name": "NEW-1", "course_year": 1},
        )
    ).status_code == 403


@pytest.mark.asyncio
async def test_student_never_receives_correct_option_index(seeded_client):
    client = seeded_client["client"]
    exam = seeded_client["exam"]
    student_headers = await login_and_headers(client, "student1", "studentpass")
    teacher_headers = await login_and_headers(client, "teacher", "teacherpass")

    # Teacher gets full questions with correct_option_index
    t_res = await client.get(f"/api/v1/exams/{exam.id}", headers=teacher_headers)
    assert t_res.status_code == 200
    assert "correct_option_index" in t_res.json()["questions"][0]

    # Student gets metadata only (no correct_option_index), and start session omits it too
    s_res = await client.get(f"/api/v1/exams/{exam.id}", headers=student_headers)
    assert s_res.status_code == 200
    assert "questions" not in s_res.json()

    start_res = await client.post(f"/api/v1/exams/{exam.id}/start", headers=student_headers)
    assert start_res.status_code == 200
    for q in start_res.json()["questions"]:
        assert "correct_option_index" not in q


@pytest.mark.asyncio
async def test_student_blocked_from_non_enrolled_course(seeded_client):
    client = seeded_client["client"]
    course = seeded_client["course"]
    exam = seeded_client["exam"]
    other_headers = await login_and_headers(client, "student2", "studentpass")

    assert (await client.get(f"/api/v1/courses/{course.id}", headers=other_headers)).status_code == 403
    assert (await client.post(f"/api/v1/exams/{exam.id}/start", headers=other_headers)).status_code == 403


@pytest.mark.asyncio
async def test_student_registration_login_and_duplicate_rejected(seeded_client):
    client = seeded_client["client"]
    group = seeded_client["group"]

    groups_res = await client.get("/api/v1/auth/groups")
    assert groups_res.status_code == 200
    assert any(g["id"] == group.id for g in groups_res.json())

    reg_res = await client.post(
        "/api/v1/auth/register",
        json={
            "username": "new_student",
            "full_name": "Тестовый Студент",
            "email": "new.student@proctorai.edu.kz",
            "password": "securepassword",
            "group_id": group.id,
        },
    )
    assert reg_res.status_code == 201, reg_res.text
    body = reg_res.json()
    assert body["access_token"]
    assert body["user"]["role"] == "student"
    assert body["user"]["group_id"] == group.id

    me_res = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {body['access_token']}"},
    )
    assert me_res.status_code == 200
    assert me_res.json()["username"] == "new_student"

    dup_res = await client.post(
        "/api/v1/auth/register",
        json={
            "username": "new_student",
            "full_name": "Дубликат",
            "password": "securepassword",
        },
    )
    assert dup_res.status_code == 400

    login_res = await client.post(
        "/api/v1/auth/login",
        json={"username": "new_student", "password": "securepassword"},
    )
    assert login_res.status_code == 200
