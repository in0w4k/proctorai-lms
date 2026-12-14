from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import func
from sqlalchemy.future import select

from backend.api.audio import router as audio_router
from backend.api.auth import router as auth_router
from backend.api.courses import router as courses_router
from backend.api.exams import attempts_router, router as exams_router
from backend.api.groups import router as groups_router
from backend.api.lectures import router as lectures_router
from backend.api.logs import router as logs_router
from backend.api.proctoring import router as proctoring_router, ws_router as proctoring_ws_router
from backend.api.reports import router as reports_router
from backend.api.students import router as students_router
from backend.api.upload import router as upload_router
from backend.api.users import router as users_router
from backend.app.config import get_settings
from backend.core.logger import logger
from backend.core.security import get_password_hash
from backend.database.models import User
from backend.database.session import async_engine, async_session_maker


async def _bootstrap_initial_admin() -> None:
    settings = get_settings()
    try:
        async with async_session_maker() as db:
            total_users = (await db.execute(select(func.count(User.id)))).scalar() or 0
            if total_users == 0:
                admin_user = User(
                    username=settings.initial_admin_username,
                    full_name=settings.initial_admin_full_name,
                    email="admin@proctorai.edu.kz",
                    hashed_password=get_password_hash(settings.initial_admin_password),
                    role="admin",
                    is_active=True,
                )
                db.add(admin_user)
                await db.commit()
                logger.info(f"Создан первичный администратор '{settings.initial_admin_username}'.")
    except Exception as exc:
        logger.warning(f"Пропуск bootstrap администратора (возможно, миграции ещё не применены): {exc}")


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Запуск ProctorAI LMS Backend...")
    await _bootstrap_initial_admin()
    yield
    logger.info("Остановка приложения...")
    await async_engine.dispose()
    logger.info("Соединения с БД закрыты")


def create_application() -> FastAPI:
    settings = get_settings()
    application = FastAPI(
        title=settings.app_name,
        version="2.0.0",
        lifespan=lifespan,
        debug=settings.debug,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.include_router(auth_router, prefix="/api/v1")
    application.include_router(users_router, prefix="/api/v1")
    application.include_router(groups_router, prefix="/api/v1")
    application.include_router(courses_router, prefix="/api/v1")
    application.include_router(lectures_router, prefix="/api/v1")
    application.include_router(exams_router, prefix="/api/v1")
    application.include_router(attempts_router, prefix="/api/v1")
    application.include_router(students_router, prefix="/api/v1")
    application.include_router(proctoring_router, prefix="/api/v1")
    application.include_router(proctoring_ws_router, prefix="/api/v1")
    application.include_router(audio_router, prefix="/api/v1")
    application.include_router(logs_router, prefix="/api/v1")
    application.include_router(reports_router, prefix="/api/v1")
    application.include_router(upload_router, prefix="/api/v1")

    return application


app = create_application()


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    error_details = exc.errors()
    logger.error(f"Ошибка валидации (422) при запросе к {request.url.path}: {error_details}")
    return JSONResponse(status_code=422, content={"detail": error_details})


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception(f"Необработанная ошибка (500) при запросе к {request.url.path}: {exc}")
    return JSONResponse(status_code=500, content={"detail": "Внутренняя ошибка сервера"})


@app.get("/")
def health_check():
    return {"status": "ok", "message": "ProctorAI LMS is running!"}
