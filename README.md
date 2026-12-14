# ProctorAI LMS

Веб-платформа для проведения онлайн-экзаменов с поведенческим AI-мониторингом и анализом качества тестовых заданий.

- **Репозиторий:** https://github.com/in0w4k/proctorai-lms
- **Команда:** Лишкевич Илья, Умиров Нуркен
- **Дисциплина:** Full Stack Development (Final Project, тема №5)

---

## 1. Краткое описание проекта

**ProctorAI LMS** объединяет учебную платформу (курсы с кредитами ECTS, лекции, тесты, оценки и транскрипт) с модулем многомодального AI-прокторинга во время экзамена и психометрической аналитикой качества тестовых заданий (CTT + 1PL Rasch IRT).

## 2. Постановка проблемы и целевая аудитория

При проведении дистанционных рубежных контролей и экзаменов университеты сталкиваются с двумя проблемами:
1. **Сложность контроля академической честности:** базовые LMS фиксируют только итоговый балл и не отслеживают подмену студента, использование телефонов, подсказки голосом или переключение вкладок.
2. **Отсутствие обратной связи по качеству тестов:** преподаватель не видит, какие вопросы слишком простые или некорректные, какие варианты ответа (дистракторы) не работают и на каких заданиях студенты чаще всего нарушают правила.

**Целевые пользователи:**
- студенты вузов;
- преподаватели и прокторы;
- сотрудники учебного отдела / администраторы LMS.

## 3. Цель и задачи проекта

**Цель:** разработать полнофункциональное Full Stack веб-приложение для проведения контролируемых онлайн-экзаменов и автоматической оценки качества тестовых заданий.

**Задачи:**
- спроектировать реляционную БД в PostgreSQL и вынести медиафайлы в объектное хранилище S3;
- реализовать REST API и WebSocket-канал на FastAPI с JWT-аутентификацией и RBAC;
- разработать адаптивный SPA-интерфейс на React + TypeScript для трёх ролей;
- внедрить модули видеопрокторинга, аудиопрокторинга, Face ID и ML-оценки поведенческих аномалий;
- реализовать расчёт психометрических метрик (CTT, 1PL Rasch IRT, анализ дистракторов) и экспорт отчётов;
- покрыть критическую логику автоматическими тестами (backend и frontend) и упаковать инфраструктуру в Docker Compose.

## 4. Требования

### Функциональные требования
| ID | Требование | Реализация |
|---|---|---|
| F1 | Регистрация, вход, выход | `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `GET /api/v1/auth/groups`, экран входа и регистрации (`LoginPage.tsx`), выход в `AppShell.tsx` |
| F2 | Роли и права доступа | 3 роли (`admin`, `teacher`, `student`), ролевые зависимости `require_roles` на API и `RequireAuth` в роутере |
| F3 | Полный CRUD | Пользователи, учебные группы, дисциплины, лекции, экзамены, вопросы |
| F4 | Связанные сущности | 10 таблиц с внешними ключами `1:N` и связью `M:N` (`course_groups`) |
| F5 | Поиск и фильтрация | Поиск по ФИО/логину, фильтры по роли, группе, курсу, экзамену, статусу проверки и уровню риска |
| F6 | Формы и валидация | Клиентская валидация в React и серверная валидация через Pydantic v2 |
| F7 | Уведомления и состояния | Skeleton-загрузка, пустые состояния (`EmptyState`), toast-уведомления (`sonner`), вывод ошибок API |
| F8 | Администрирование | Панель администратора: аналитика, реестр пользователей, группы, дисциплины |

### Нефункциональные требования
- Хранение паролей только в виде хэшей `bcrypt`, защита приватных маршрутов JWT (`HS256`).
- Изоляция правильных ответов (`correct_option_index`) от студентов до завершения попытки.
- Неблокирующий инференс ML-моделей через фоновые потоки (`asyncio.to_thread`).
- Локальное развёртывание инфраструктуры одной командой `docker compose up -d`.

## 5. Роли пользователей и основные сценарии

- **Администратор (`admin`):** просмотр общей аналитики, управление учётными записями, академическими группами и каталогом дисциплин с привязкой преподавателей и групп.
- **Преподаватель (`teacher`):** управление курсами, загрузка лекций (S3 или YouTube/Vimeo), сборка экзаменов, разбор попыток в Центре прокторинга (скриншоты нарушений, текст речи, профиль `IsolationForest`, подтверждение/аннулирование и пересдача) и психометрический анализ экзаменов с экспортом в CSV.
- **Студент (`student`):** самостоятельная регистрация или вход, просмотр дашборда и GPA, изучение лекций с сохранением прогресса, регистрация эталона Face ID в профиле, прохождение Pre-flight проверки камеры/микрофона, сдача экзамена под AI-прокторингом и просмотр транскрипта.

## 6. Стек технологий и обоснование выбора

| Слой | Технологии | Обоснование |
|---|---|---|
| Frontend | React 19, TypeScript 6, Vite 7, Tailwind CSS v4, React Router v7, TanStack Query v5, Radix UI, Recharts, Sonner | Строгая типизация контрактов API, быстрая сборка, удобная синхронизация серверного состояния после CRUD и готовые компоненты графиков |
| Backend | FastAPI, Uvicorn, Pydantic v2, SQLAlchemy 2.0 (`asyncpg`), Alembic, PyJWT, bcrypt, Boto3 | Нативная совместимость с Python ML-экосистемой, асинхронность, встроенная поддержка WebSocket и автогенерация Swagger/OpenAPI |
| База данных и S3 | PostgreSQL 15, MinIO / Silo (S3) | Строгая ссылочная целостность и транзакции для экзаменов; вынос тяжёлых медиафайлов и скриншотов из БД в объектное хранилище |
| AI / ML и аналитика | YOLO11s (`ultralytics`), MediaPipe FaceMesh + OpenCV `solvePnP`, InsightFace (ArcFace ONNX), Silero VAD + Faster-Whisper (`small`), `scikit-learn` (`IsolationForest`), NumPy + SciPy | Работает локально на CPU без платных внешних API, закрывает видео-, аудио-, биометрический и поведенческий контроль + психометрику |
| Тестирование и инфраструктура | Docker Compose, `pytest` + `pytest-asyncio` + `httpx`, Vitest + React Testing Library + `jsdom`, ESLint | Воспроизводимое окружение и автоматическая проверка API, бизнес-логики и ключевых UI-сценариев |

## 7. Архитектура системы

```mermaid
flowchart TB
    Browser["Frontend SPA (React 19 + TypeScript + Vite)<br/>Pages, Components, Router, TanStack Query, WebRTC/WS"]

    subgraph Backend["Backend Application (FastAPI + Uvicorn)"]
        API["REST API (/api/v1/*) + WebSocket (/api/v1/ws/proctoring/{id})"]
        Auth["Auth & Security (JWT HS256, bcrypt, RBAC)"]
        Services["Services: Vision (YOLO11s + MediaPipe), Audio (Silero VAD + Whisper),<br/>FaceID (ArcFace), Behavior (IsolationForest), Psychometrics (CTT + Rasch)"]
        ORM["Data Access Layer (SQLAlchemy 2.0 Async + Alembic)"]
    end

    DB[("PostgreSQL 15<br/>10 таблиц")]
    S3[("MinIO / Silo S3<br/>Бакет proctoring-media")]

    Browser -- "HTTP/JSON + WebSocket" --> API
    API --> Auth
    API --> Services
    API --> ORM
    Services --> S3
    ORM --> DB
```

## 8. Описание модулей системы

- `backend/app/` — точка входа FastAPI (`main.py`), настройки из `.env` (`config.py`), централизованная обработка ошибок `422` и `500`.
- `backend/api/` — 12 роутеров (`auth`, `users`, `groups`, `courses`, `lectures`, `exams`, `students`, `proctoring`, `audio`, `logs`, `reports`, `upload`) + WebSocket прокторинга.
- `backend/core/` — генерация/проверка JWT (`security.py`), RBAC-гарды (`auth.py`), DI-провайдеры сервисов (`dependencies.py`), веса нарушений и шкала оценок (`constants.py`).
- `backend/database/` — ORM-модели (`models.py`) и асинхронные сессии (`session.py`).
- `backend/services/` — CV-прокторинг (`vision_service.py`), аудиоанализ (`audio_service.py`), Face ID (`face_id_service.py`), поведенческий скоринг (`behavior_service.py`), психометрика (`psychometrics_service.py`), работа с S3 (`s3_service.py`).
- `frontend/src/` — страницы по ролям (`pages/student`, `pages/teacher`, `pages/admin`), общий каркас (`components/layout/AppShell.tsx`), медиаплеер (`components/media/RestrictedVideoPlayer.tsx`), HTTP-клиент (`lib/api.ts`) и тесты (`src/__tests__/`).

## 9. Модель данных (ER-диаграмма)

```mermaid
erDiagram
    GROUPS ||--o{ USERS : contains
    USERS ||--o{ COURSES : teaches
    COURSES ||--o{ COURSE_GROUPS : assigned
    GROUPS ||--o{ COURSE_GROUPS : enrolled
    COURSES ||--o{ LECTURES : has
    LECTURES ||--o{ LECTURE_PROGRESS : tracked
    USERS ||--o{ LECTURE_PROGRESS : watches
    COURSES ||--o{ EXAMS : contains
    EXAMS ||--o{ QUESTIONS : has
    EXAMS ||--o{ EXAM_ATTEMPTS : attempts
    USERS ||--o{ EXAM_ATTEMPTS : takes
    EXAM_ATTEMPTS ||--o{ VIOLATION_LOGS : records
    USERS ||--o{ VIOLATION_LOGS : triggers
    EXAMS ||--o{ VIOLATION_LOGS : linked
    QUESTIONS ||--o{ VIOLATION_LOGS : correlates

    GROUPS {
        int id PK
        string name UK
        string faculty
        int course_year
    }
    USERS {
        int id PK
        string username UK
        string full_name
        string email UK
        string hashed_password
        string role
        int group_id FK
        bool is_active
        string reference_photo_url
        json face_embedding
    }
    COURSES {
        int id PK
        string code UK
        string title
        int credits
        string semester
        int teacher_id FK
    }
    COURSE_GROUPS {
        int course_id PK,FK
        int group_id PK,FK
    }
    LECTURES {
        int id PK
        int course_id FK
        string title
        string media_url
        string media_type
        int order_index
    }
    LECTURE_PROGRESS {
        int id PK
        int user_id FK
        int lecture_id FK
        int watched_seconds
        bool completed
    }
    EXAMS {
        int id PK
        int course_id FK
        string title
        string exam_type
        int duration_minutes
        int passing_score
        int max_attempts
        bool proctoring_enabled
        bool is_published
    }
    QUESTIONS {
        int id PK
        int exam_id FK
        text text
        string media_url
        json options
        int correct_option_index
        int points
    }
    EXAM_ATTEMPTS {
        int id PK
        int user_id FK
        int exam_id FK
        string status
        string review_status
        int score
        int trust_score
        json answers
        json question_timings
        json behavioral_metrics
    }
    VIOLATION_LOGS {
        int id PK
        int attempt_id FK
        int user_id FK
        int exam_id FK
        int question_id FK
        string violation_type
        string severity
        text details
        string screenshot_url
        datetime timestamp
    }
```

## 10. Документация API

Интерактивная спецификация OpenAPI (Swagger UI) доступна после запуска бэкенда по адресу `http://127.0.0.1:8000/docs`.

Основные группы эндпоинтов (`/api/v1`):
- **Auth:** `GET /auth/groups`, `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, `POST /auth/change-password`, `POST /auth/me/face-reference`
- **Admin / LMS CRUD:** `/users`, `/groups`, `/courses`, `/lectures`, `/lectures/{id}/progress`, `/upload`
- **Exams & Psychometrics:** `/exams`, `POST /exams/{id}/start`, `PUT /attempts/{id}/answer`, `POST /attempts/{id}/submit`, `GET /exams/{id}/analytics`, `GET /students/me/dashboard`, `GET /students/me/transcript`
- **Proctoring:** `POST /proctoring/preflight-check`, `POST /proctoring/calibrate`, `WS /ws/proctoring/{attempt_id}`, `POST /proctoring/analyze-frame`, `POST /proctoring/analyze-audio`, `POST /proctoring/log-event`, `GET /proctoring/attempts`, `GET /proctoring/attempts/{id}`, `PATCH /proctoring/attempts/{id}/review`

## 11. Переменные окружения

Создайте `backend/.env` на основе [backend/.env.example](backend/.env.example) (при необходимости также `frontend/.env` из [frontend/.env.example](frontend/.env.example)):

| Переменная | Файл | Назначение | Пример |
|---|---|---|---|
| `APP_ENV`, `APP_DEBUG` | `backend/.env` | Режим запуска и отладки | `local`, `True` |
| `SECRET_KEY` | `backend/.env` | Секрет подписи JWT (мин. 16 символов) | `change-me-in-prod...` |
| `CORS_ORIGINS` | `backend/.env` | Разрешённые origin фронтенда | `http://localhost:5173,http://127.0.0.1:5173` |
| `DATABASE_URL`, `DATABASE_USER`, `DATABASE_PASSWORD`, `DATABASE_NAME` | `backend/.env` | Подключение к PostgreSQL 15 | `postgresql+asyncpg://postgres:postgres@database:5432/proctoring_db` |
| `S3_ENDPOINT_URL`, `S3_PUBLIC_URL`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET` | `backend/.env` | Параметры MinIO / Silo S3 | `http://minio:9000`, `proctoring-media` |
| `WHISPER_MODEL_SIZE`, `WHISPER_ALLOWED_LANGUAGES` | `backend/.env` | Модель Faster-Whisper и допустимые языки | `small`, `ru,kk,en` |
| `YOLO_MODEL_NAME`, `FACE_ID_ENABLED`, `FACE_ID_THRESHOLD` | `backend/.env` | Параметры YOLO11s и порог ArcFace | `yolo11s.pt`, `True`, `0.40` |
| `INITIAL_ADMIN_USERNAME`, `INITIAL_ADMIN_PASSWORD`, `INITIAL_ADMIN_FULL_NAME` | `backend/.env` | Первичный администратор при пустой БД | `admin`, `adminpassword` |
| `VITE_API_URL` | `frontend/.env` | Базовый URL REST API | `http://127.0.0.1:8000/api/v1` |

## 12. Локальный запуск, БД и сидинг

1. Скопировать конфигурацию:
   ```bash
   cp backend/.env.example backend/.env
   ```
2. Собрать и запустить контейнеры (`backend`, `database`, `minio`):
   ```bash
   docker compose up -d --build
   ```
3. Применить миграции Alembic и заполнить демо-данные:
   ```bash
   docker compose exec -w /app/backend backend alembic upgrade head
   docker compose exec -w /app backend python -m backend.scripts.seed
   ```
4. Запустить фронтенд:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```

**Локальные адреса развёртывания:**
- Веб-приложение (Frontend): `http://localhost:5173`
- Backend API / Swagger: `http://127.0.0.1:8000/docs`
- MinIO S3 Web-консоль: `http://127.0.0.1:9001` (`admin` / `adminpassword`)
- PostgreSQL (внешний порт на хосте): `localhost:5434` (`postgres` / `postgres`, БД `proctoring_db`)

## 13. Тестовые аккаунты (после `seed.py`)

| Роль | Логин | Пароль | ФИО | Группа |
|---|---|---|---|---|
| Администратор | `admin` | `adminpassword` | Главный Администратор | — |
| Преподаватель | `teacher` | `teacher123` | Лишкевич Илья | — |
| Студент | `student1` | `student123` | Умиров Нуркен | `CS-2401` |
| Студент | `student2` | `student123` | Мурзаев Рафи | `SE-2402` |
| Студент | `student3` | `student123` | Мунтян Даниил | `CS-2401` |
| Студент | `student4` | `student123` | Губайдуллин Равиль | `CS-2401` |

Новых студентов также можно создать через форму регистрации на странице `/login`.

## 14. Запуск тестов и сводка результатов

**Backend (Unit, API/Integration, Auth/RBAC, ML, Psychometrics — `pytest`):**
```bash
docker compose exec -T backend pytest -v
```
Покрытие (6 тестовых модулей, 21 тест):
- `test_auth_rbac.py` — запрет неавторизованных запросов, RBAC, скрытие правильных ответов, изоляция курсов, регистрация/дубликаты/логин;
- `test_exam_flow.py` — полный жизненный цикл попытки (старт, автосохранение, отправка, пересдача);
- `test_lms_crud.py` — CRUD пользователей/групп/курсов/экзаменов/лекций;
- `test_proctoring_math_and_audio.py` — геометрия углов, шкала оценок, анти-галлюцинации и повторы Whisper, cooldown прокторинга, префлайт;
- `test_behavioral_and_ml.py` — вычисление gaze/MAR, косинусное сходство Face ID, `IsolationForest`;
- `test_psychometrics.py` — расчёт CTT, 1PL Rasch, дистракторов и RBAC эндпоинта аналитики.

**Frontend (UI-сценарии, типизация, линтер и сборка):**
```bash
cd frontend
npm test
npx tsc --noEmit
npm run lint
npm run build
```
Покрытие (`src/__tests__/app.test.tsx`, 4 теста): валидация и вход студента, регистрация нового студента с выбором группы и проверкой пароля, встроенный плеер YouTube + отметка прогресса и обработка ошибки воспроизведения видео.

## 15. Известные ограничения и планы развития

**Ограничения текущей версии:**
- Инференс YOLO11s, MediaPipe, InsightFace и Faster-Whisper выполняется на CPU, что ограничивает одновременную нагрузку без выделенного GPU-воркера.
- Развёртывание настроено локально через Docker Compose (без внешнего HTTPS-домена; браузеры разрешают `getUserMedia` по HTTP только на `localhost` / `127.0.0.1`).
- Психометрические метрики (Альфа Кронбаха, Rasch) требуют минимум 3 завершённые попытки на экзамен.

**Планы развития (в рамках дипломного проекта):**
- Вынос ML-инференса в отдельные GPU-воркеры с очередью задач.
- Деплой на выделенный сервер с Nginx, TLS/HTTPS и CI/CD-пайплайном.
- Расширение психометрики до 2PL IRT и автоматической генерации банков вариантов.

## 16. Вклад участников команды

| Участник | Зона ответственности |
|---|---|
| **Лишкевич Илья** | Проектирование БД (PostgreSQL, 10 таблиц, Alembic, `seed.py`), Backend REST/WebSocket API на FastAPI, аутентификация JWT + RBAC + регистрация, интеграция MinIO/S3, ML-пайплайны прокторинга (YOLO11s, MediaPipe, ArcFace, Silero VAD + Faster-Whisper, IsolationForest), модуль психометрики (CTT + 1PL Rasch), backend-тесты (`pytest`), Docker Compose и документация |
| **Умиров Нуркен** | Проектирование и разработка Frontend SPA на React 19 + TypeScript + Tailwind v4, ролевой роутинг и авторизация/регистрация, кабинеты студента, преподавателя и администратора, графики Recharts (успеваемость и ICC-кривые), плеер лекций (YouTube/Vimeo/PDF/защита от перемотки), клиентский Pre-flight и экран экзамена с WebSocket/MediaRecorder/телеметрией, frontend UI-тесты (Vitest + Testing Library) |
