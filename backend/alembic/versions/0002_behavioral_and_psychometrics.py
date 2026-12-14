"""Add behavioral telemetry, face reference, and question-linked violations

Revision ID: 0002_behavioral_psych
Revises: 0001_platonus_lms
Create Date: 2026-12-06 23:55:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0002_behavioral_psych"
down_revision: Union[str, Sequence[str], None] = "0001_platonus_lms"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("users", sa.Column("reference_photo_url", sa.String(length=500), nullable=True))
    op.add_column("users", sa.Column("face_embedding", sa.JSON(), nullable=True))

    op.add_column(
        "exam_attempts",
        sa.Column("question_timings", sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
    )
    op.add_column(
        "exam_attempts",
        sa.Column("behavioral_metrics", sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
    )

    op.add_column("violation_logs", sa.Column("question_id", sa.Integer(), nullable=True))
    op.create_index(
        op.f("ix_violation_logs_question_id"), "violation_logs", ["question_id"], unique=False
    )
    op.create_foreign_key(
        "fk_violation_logs_question_id",
        "violation_logs",
        "questions",
        ["question_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint("fk_violation_logs_question_id", "violation_logs", type_="foreignkey")
    op.drop_index(op.f("ix_violation_logs_question_id"), table_name="violation_logs")
    op.drop_column("violation_logs", "question_id")

    op.drop_column("exam_attempts", "behavioral_metrics")
    op.drop_column("exam_attempts", "question_timings")

    op.drop_column("users", "face_embedding")
    op.drop_column("users", "reference_photo_url")
