from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from backend.api.proctoring import _get_active_student_attempt, record_violation
from backend.core.auth import require_roles
from backend.database.models import User
from backend.database.session import get_async_session
from backend.schemas.dtos import ClientEventRequest

router = APIRouter(prefix="/proctoring", tags=["Client Proctoring Events"])


@router.post("/log-event")
async def log_client_event(
    payload: ClientEventRequest,
    current_user: User = Depends(require_roles("student")),
    db: AsyncSession = Depends(get_async_session),
):
    attempt = await _get_active_student_attempt(db, payload.attempt_id, current_user.id)
    await record_violation(
        db,
        attempt,
        payload.violation_type,
        details=payload.details,
        question_id=payload.question_id,
    )
    await db.commit()
    return {"status": "violation_logged", "trust_score": attempt.trust_score}
