import asyncio
from datetime import datetime, timedelta, timezone

from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from backend.app.config import get_settings
from backend.core.logger import logger
from backend.core.security import get_password_hash
from backend.database.models import (
    Course,
    Exam,
    ExamAttempt,
    Group,
    Lecture,
    LectureProgress,
    Question,
    User,
    ViolationLog,
)
from backend.database.session import async_session_maker
from backend.services.behavior_service import score_attempt_behavior


async def seed_database() -> None:
    settings = get_settings()
    async with async_session_maker() as db:
        # 1. Groups
        groups_data = [
            {"name": "CS-2401", "faculty": "Факультет информационных технологий", "course_year": 2},
            {"name": "SE-2402", "faculty": "Школа программной инженерии", "course_year": 2},
        ]
        groups: dict[str, Group] = {}
        for g_data in groups_data:
            res = await db.execute(select(Group).where(Group.name == g_data["name"]))
            grp = res.scalars().first()
            if not grp:
                grp = Group(**g_data)
                db.add(grp)
                await db.flush()
            groups[g_data["name"]] = grp

        # 2. Users (admin, teacher, student1..student4)
        users_spec = [
            {
                "username": settings.initial_admin_username,
                "full_name": settings.initial_admin_full_name,
                "email": "admin@proctorai.edu.kz",
                "password": settings.initial_admin_password,
                "role": "admin",
                "group_id": None,
            },
            {
                "username": "teacher",
                "full_name": "Лишкевич Илья",
                "email": "i.lishkevich@proctorai.edu.kz",
                "password": "teacher123",
                "role": "teacher",
                "group_id": None,
            },
            {
                "username": "student1",
                "full_name": "Умиров Нуркен",
                "email": "n.umirov@proctorai.edu.kz",
                "password": "student123",
                "role": "student",
                "group_id": groups["CS-2401"].id,
            },
            {
                "username": "student2",
                "full_name": "Мурзаев Рафи",
                "email": "r.murzaev@proctorai.edu.kz",
                "password": "student123",
                "role": "student",
                "group_id": groups["SE-2402"].id,
            },
            {
                "username": "student3",
                "full_name": "Мунтян Даниил",
                "email": "d.muntyan@proctorai.edu.kz",
                "password": "student123",
                "role": "student",
                "group_id": groups["CS-2401"].id,
            },
            {
                "username": "student4",
                "full_name": "Губайдуллин Равиль",
                "email": "r.gubaidullin@proctorai.edu.kz",
                "password": "student123",
                "role": "student",
                "group_id": groups["CS-2401"].id,
            },
        ]
        users: dict[str, User] = {}
        for u_data in users_spec:
            res = await db.execute(select(User).where(User.username == u_data["username"]))
            user = res.scalars().first()
            if not user:
                user = User(
                    username=u_data["username"],
                    full_name=u_data["full_name"],
                    email=u_data["email"],
                    hashed_password=get_password_hash(u_data["password"]),
                    role=u_data["role"],
                    group_id=u_data["group_id"],
                    is_active=True,
                )
                db.add(user)
                await db.flush()
            else:
                user.full_name = u_data["full_name"]
                user.email = u_data["email"]
                user.group_id = u_data["group_id"]
                await db.flush()
            users[u_data["username"]] = user

        teacher = users["teacher"]
        student1 = users["student1"]
        student2 = users["student2"]

        # 3. Courses
        courses_spec = [
            {
                "code": "CS201",
                "title": "Алгоритмы и структуры данных",
                "description": "Асимптотический анализ, деревья поиска, графы, динамическое программирование и жадные алгоритмы.",
                "credits": 5,
                "semester": "2026-2027 Осень",
                "teacher_id": teacher.id,
                "groups": [groups["CS-2401"], groups["SE-2402"]],
            },
            {
                "code": "SE204",
                "title": "Веб-технологии и архитектура ПО",
                "description": "Проектирование REST API, асинхронные сервисы, безопасность JWT и современные SPA-приложения.",
                "credits": 5,
                "semester": "2026-2027 Осень",
                "teacher_id": teacher.id,
                "groups": [groups["CS-2401"]],
            },
        ]
        courses: dict[str, Course] = {}
        for c_data in courses_spec:
            res = await db.execute(
                select(Course).where(Course.code == c_data["code"]).options(selectinload(Course.groups))
            )
            course = res.scalars().first()
            if not course:
                course = Course(
                    code=c_data["code"],
                    title=c_data["title"],
                    description=c_data["description"],
                    credits=c_data["credits"],
                    semester=c_data["semester"],
                    teacher_id=c_data["teacher_id"],
                )
                course.groups = c_data["groups"]
                db.add(course)
                await db.flush()
            courses[c_data["code"]] = course

        # 4. Lectures
        res_lec = await db.execute(select(Lecture).where(Lecture.course_id == courses["CS201"].id))
        if not res_lec.scalars().first():
            l1 = Lecture(
                course_id=courses["CS201"].id,
                title="Лекция 1. Асимптотика и Big-O нотация",
                description="Разбор временной и пространственной сложности базовых алгоритмов.",
                media_url="https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4",
                media_type="video",
                order_index=1,
                duration_seconds=15,
            )
            l2 = Lecture(
                course_id=courses["CS201"].id,
                title="Лекция 2. Графы: BFS и DFS",
                description="Обход графов в ширину и глубину, поиск кратчайших путей.",
                media_url="https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4",
                media_type="video",
                order_index=2,
                duration_seconds=15,
            )
            l3 = Lecture(
                course_id=courses["SE204"].id,
                title="Лекция 1. REST API и статус-коды HTTP",
                description="Идемпотентность, аутентификация Bearer JWT и проектирование контрактов.",
                media_url="https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoy.mp4",
                media_type="video",
                order_index=1,
                duration_seconds=15,
            )
            db.add_all([l1, l2, l3])
            await db.flush()

            db.add(
                LectureProgress(
                    user_id=student1.id,
                    lecture_id=l1.id,
                    watched_seconds=15,
                    completed=True,
                )
            )

        # 5. Exams & Questions
        now = datetime.now(timezone.utc)
        res_exam = await db.execute(
            select(Exam)
            .where(Exam.course_id == courses["CS201"].id)
            .options(selectinload(Exam.questions))
        )
        exam1 = res_exam.scalars().first()
        if not exam1:
            exam1 = Exam(
                course_id=courses["CS201"].id,
                title="РК1: Сложность алгоритмов и структуры данных",
                description="Рубежный контроль №1. Во время теста ведётся видео- и аудио-прокторинг.",
                exam_type="midterm",
                duration_minutes=25,
                passing_score=60,
                max_attempts=1,
                proctoring_enabled=True,
                shuffle_questions=False,
                is_published=True,
                available_from=now - timedelta(days=7),
                available_until=now + timedelta(days=30),
            )
            db.add(exam1)
            await db.flush()

            q_list_1 = [
                Question(
                    exam_id=exam1.id,
                    text="Какова временная сложность бинарного поиска в отсортированном массиве из N элементов?",
                    options=["O(N)", "O(log N)", "O(N log N)", "O(1)"],
                    correct_option_index=1,
                    points=1,
                    order_index=0,
                ),
                Question(
                    exam_id=exam1.id,
                    text="Какая структура данных работает по принципу LIFO (Last In, First Out)?",
                    options=["Очередь (Queue)", "Стек (Stack)", "Двоичная куча (Heap)", "Хеш-таблица"],
                    correct_option_index=1,
                    points=1,
                    order_index=1,
                ),
                Question(
                    exam_id=exam1.id,
                    text="Какой алгоритм используется для поиска кратчайшего пути во взвешенном графе с неотрицательными весами?",
                    options=["Алгоритм Дейкстры", "Сортировка слиянием", "Алгоритм Кнута-Морриса-Пратта", "DFS"],
                    correct_option_index=0,
                    points=1,
                    order_index=2,
                ),
                Question(
                    exam_id=exam1.id,
                    text="Какова средняя сложность поиска элемента по ключу в хеш-таблице?",
                    options=["O(1)", "O(N)", "O(log N)", "O(N^2)"],
                    correct_option_index=0,
                    points=1,
                    order_index=3,
                ),
                Question(
                    exam_id=exam1.id,
                    text="Какое свойство гарантирует сбалансированность красно-чёрного дерева (Red-Black Tree) в худшем случае?",
                    options=[
                        "Чёрная высота всех путей от корня к листьям одинакова",
                        "Все листья лежат строго на одном уровне",
                        "Каждый узел имеет ровно двух потомков",
                        "Значение корня всегда минимально",
                    ],
                    correct_option_index=0,
                    points=1,
                    order_index=4,
                ),
            ]
            db.add_all(q_list_1)
            await db.flush()
        else:
            q_list_1 = sorted(exam1.questions, key=lambda q: (q.order_index, q.id))
            if len(q_list_1) == 4:
                q5 = Question(
                    exam_id=exam1.id,
                    text="Какое свойство гарантирует сбалансированность красно-чёрного дерева (Red-Black Tree) в худшем случае?",
                    options=[
                        "Чёрная высота всех путей от корня к листьям одинакова",
                        "Все листья лежат строго на одном уровне",
                        "Каждый узел имеет ровно двух потомков",
                        "Значение корня всегда минимально",
                    ],
                    correct_option_index=0,
                    points=1,
                    order_index=4,
                )
                db.add(q5)
                await db.flush()
                q_list_1.append(q5)

        res_exam2 = await db.execute(select(Exam).where(Exam.course_id == courses["SE204"].id))
        if not res_exam2.scalars().first():
            exam2 = Exam(
                course_id=courses["SE204"].id,
                title="Текущий контроль: HTTP, REST и JWT",
                description="Проверка базовых знаний по веб-архитектуре и безопасности API.",
                exam_type="quiz",
                duration_minutes=20,
                passing_score=50,
                max_attempts=2,
                proctoring_enabled=True,
                shuffle_questions=True,
                is_published=True,
            )
            db.add(exam2)
            await db.flush()

            db.add_all(
                [
                    Question(
                        exam_id=exam2.id,
                        text="Какой HTTP-статус означает, что клиент не авторизован (отсутствует или невалиден токен)?",
                        options=["400 Bad Request", "401 Unauthorized", "403 Forbidden", "404 Not Found"],
                        correct_option_index=1,
                        points=1,
                        order_index=0,
                    ),
                    Question(
                        exam_id=exam2.id,
                        text="Какой HTTP-метод является идемпотентным для полного обновления ресурса?",
                        options=["POST", "PUT", "CONNECT", "PATCH"],
                        correct_option_index=1,
                        points=1,
                        order_index=1,
                    ),
                    Question(
                        exam_id=exam2.id,
                        text="Где рекомендуется проверять подпись JWT при запросе к защищённому эндпоинту?",
                        options=[
                            "Только на фронтенде в React",
                            "В localStorage браузера",
                            "На сервере через dependency (get_current_user)",
                            "В query-параметрах URL",
                        ],
                        correct_option_index=2,
                        points=1,
                        order_index=2,
                    ),
                    Question(
                        exam_id=exam2.id,
                        text="Какой алгоритм хеширования паролей предназначен для безопасного хранения в БД?",
                        options=["MD5", "SHA-1", "bcrypt", "Base64"],
                        correct_option_index=2,
                        points=1,
                        order_index=3,
                    ),
                ]
            )
            await db.flush()

        # 6. Rich Demo Attempts & Question-linked Violations for Psychometrics & IsolationForest
        # Note: student1 intentionally left with 0 attempts so user can interactively take exams!
        cohort_specs = [
            # (username, choices_per_5_questions, timings_sec, changes, review_status, violations_spec)
            (
                "student2",
                [0, 1, 1, 2, 1],
                [4.2, 42.0, 55.2, 65.0, 3.1],
                [0, 2, 1, 3, 1],
                "flagged",
                [
                    (0, "HEAD_TURNED", "low", "Looking Right (yaw=+27.4°)", 12),
                    (1, "TAB_SWITCH", "high", "Студент переключил вкладку браузера", 8),
                    (1, "SPEECH_DETECTED", "medium", "Что выбрать во втором вопросе?", 5),
                ],
            ),
            (
                "student3",
                [1, 1, 0, 0, 0],
                [18.2, 22.0, 29.5, 19.0, 41.3],
                [0, 0, 1, 0, 0],
                "approved",
                [],
            ),
            (
                "student4",
                [1, 1, 0, 2, 2],
                [21.0, 26.4, 34.1, 22.5, 52.0],
                [0, 0, 0, 1, 2],
                "approved",
                [
                    (4, "GAZE_AWAY", "medium", "Отвод взгляда (Gaze Down, dh=+0.02, dv=+0.21)", 4),
                ],
            ),
        ]

        for uname, choices, t_secs, chgs, rev_status, viols in cohort_specs:
            stu = users[uname]
            existing_att = (
                await db.execute(
                    select(ExamAttempt)
                    .where(ExamAttempt.user_id == stu.id, ExamAttempt.exam_id == exam1.id)
                    .options(selectinload(ExamAttempt.violations))
                )
            ).scalars().first()

            if existing_att:
                # Backfill question_timings / behavioral_metrics if missing
                if not existing_att.question_timings or not existing_att.behavioral_metrics:
                    timings_map = {
                        str(q_list_1[i].id): {
                            "time_spent_sec": t_secs[i],
                            "answer_changes": chgs[i],
                        }
                        for i in range(min(len(q_list_1), len(t_secs)))
                    }
                    existing_att.question_timings = timings_map
                    existing_att.behavioral_metrics = score_attempt_behavior(
                        existing_att, list(existing_att.violations or [])
                    )
                continue

            ans_map = {
                str(q_list_1[i].id): choices[i]
                for i in range(min(len(q_list_1), len(choices)))
            }
            correct_cnt = sum(
                1
                for i in range(min(len(q_list_1), len(choices)))
                if choices[i] == q_list_1[i].correct_option_index
            )
            total_q = len(q_list_1)
            score_pct = int(round((correct_cnt / total_q) * 100)) if total_q else 0
            timings_map = {
                str(q_list_1[i].id): {
                    "time_spent_sec": t_secs[i],
                    "answer_changes": chgs[i],
                }
                for i in range(min(len(q_list_1), len(t_secs)))
            }

            trust = 100
            for _, vtype, _, _, _ in viols:
                if vtype in ("PHONE_DETECTED", "MULTIPLE_PEOPLE"):
                    trust -= 25
                elif vtype in ("TAB_SWITCH", "COPY_PASTE"):
                    trust -= 15
                elif vtype in ("SPEECH_DETECTED", "GAZE_AWAY"):
                    trust -= 10
                else:
                    trust -= 5
            trust = max(0, trust)

            started_at = now - timedelta(hours=3, minutes=20)
            submitted_at = started_at + timedelta(seconds=sum(t_secs))
            att = ExamAttempt(
                user_id=stu.id,
                exam_id=exam1.id,
                status="submitted",
                review_status=rev_status,
                review_comment="Автоматическая сводка прокторинга" if rev_status == "flagged" else None,
                score=score_pct,
                correct_count=correct_cnt,
                total_questions=total_q,
                answers=ans_map,
                question_timings=timings_map,
                trust_score=trust,
                started_at=started_at,
                submitted_at=submitted_at,
                expires_at=started_at + timedelta(minutes=exam1.duration_minutes),
            )
            db.add(att)
            await db.flush()

            created_viols = []
            for q_idx, vtype, sev, det, mins_ago in viols:
                q_obj = q_list_1[q_idx] if q_idx < len(q_list_1) else q_list_1[0]
                v_log = ViolationLog(
                    attempt_id=att.id,
                    user_id=stu.id,
                    exam_id=exam1.id,
                    question_id=q_obj.id,
                    violation_type=vtype,
                    severity=sev,
                    details=det,
                    timestamp=submitted_at - timedelta(minutes=mins_ago),
                )
                db.add(v_log)
                created_viols.append(v_log)
            await db.flush()

            att.behavioral_metrics = score_attempt_behavior(att, created_viols)

        await db.commit()
        logger.info("Seed базы данных выполнен успешно.")


if __name__ == "__main__":
    asyncio.run(seed_database())
