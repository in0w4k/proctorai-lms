import math
from typing import Any, Dict, List

import numpy as np
from scipy.stats import pearsonr

from backend.database.models import Exam, ExamAttempt, Question, ViolationLog


def _classify_difficulty(p: float) -> str:
    if p > 0.85:
        return "too_easy"
    if p < 0.25:
        return "too_hard"
    return "optimal"


def _classify_discrimination(r_pb: float) -> str:
    if r_pb < 0.0:
        return "defective"
    if r_pb < 0.15:
        return "poor"
    if r_pb < 0.25:
        return "fair"
    if r_pb < 0.40:
        return "good"
    return "excellent"


def _interpret_alpha(alpha: float | None) -> str:
    if alpha is None:
        return "Недостаточно данных (нужно >= 3 попыток и >= 2 вопросов)"
    if alpha >= 0.85:
        return "Отличная внутренняя согласованность"
    if alpha >= 0.70:
        return "Хорошая надёжность теста"
    if alpha >= 0.55:
        return "Приемлемо (рекомендуется доработка слабых заданий)"
    return "Низкая надёжность (требуется пересмотр вопросов)"


def analyze_exam_quality(
    exam: Exam,
    questions: List[Question],
    attempts: List[ExamAttempt],
    violations: List[ViolationLog],
) -> Dict[str, Any]:
    """
    Classical Test Theory (CTT) + 1PL Rasch IRT + Distractor Analysis +
    Behavioral Violation-Question Correlation.
    """
    completed = [
        a for a in attempts if a.status in ("submitted", "expired") and a.score is not None
    ]
    sorted_questions = sorted(questions, key=lambda q: (q.order_index, q.id))
    n_students = len(completed)
    n_items = len(sorted_questions)

    scores = [float(a.score or 0) for a in completed]
    mean_score = round(float(np.mean(scores)), 1) if scores else 0.0
    median_score = round(float(np.median(scores)), 1) if scores else 0.0
    std_dev = round(float(np.std(scores, ddof=1)), 2) if n_students > 1 else 0.0
    pass_rate = (
        round(sum(1 for s in scores if s >= exam.passing_score) / n_students * 100.0, 1)
        if n_students > 0
        else 0.0
    )

    # Build binary correctness matrix [n_students x n_items] & chosen option index matrix
    binary_matrix = np.zeros((n_students, n_items), dtype=np.float64)
    chosen_matrix: List[List[int | None]] = []
    attempt_total_points = np.zeros(n_students, dtype=np.float64)

    for s_idx, att in enumerate(completed):
        ans_map = att.answers or {}
        row_choices: List[int | None] = []
        for q_idx, q in enumerate(sorted_questions):
            raw_ans = ans_map.get(str(q.id))
            if raw_ans is None and q.id in ans_map:
                raw_ans = ans_map.get(q.id)
            choice = int(raw_ans) if raw_ans is not None else None
            row_choices.append(choice)
            is_right = 1.0 if (choice is not None and choice == q.correct_option_index) else 0.0
            binary_matrix[s_idx, q_idx] = is_right
            attempt_total_points[s_idx] += is_right * max(1, q.points)
        chosen_matrix.append(row_choices)

    # Cronbach's Alpha (KR-20 on dichotomous items / Cronbach's alpha on weighted items)
    cronbach_alpha = None
    sem = 0.0
    if n_students >= 3 and n_items >= 2:
        weighted_matrix = np.zeros_like(binary_matrix)
        for q_idx, q in enumerate(sorted_questions):
            weighted_matrix[:, q_idx] = binary_matrix[:, q_idx] * max(1, q.points)
        item_vars = np.var(weighted_matrix, axis=0, ddof=1)
        total_var = float(np.var(attempt_total_points, ddof=1))
        if total_var > 1e-8:
            raw_alpha = (n_items / (n_items - 1)) * (1.0 - float(np.sum(item_vars)) / total_var)
            cronbach_alpha = round(float(np.clip(raw_alpha, -1.0, 1.0)), 3)
            sem = round(std_dev * math.sqrt(max(0.0, 1.0 - max(0.0, cronbach_alpha))), 2)

    # Upper 27% / Lower 27% groups for Discrimination Index D
    ranked_indices = list(np.argsort(attempt_total_points)) if n_students > 0 else []
    k_group = max(1, int(round(n_students * 0.27))) if n_students >= 4 else max(1, n_students // 2)
    lower_idx = set(ranked_indices[:k_group])
    upper_idx = set(ranked_indices[-k_group:]) if n_students >= 2 else set()

    # Group violations by question_id & attempt_id
    violations_by_q: Dict[int, List[ViolationLog]] = {}
    for v in violations:
        if v.question_id is not None:
            violations_by_q.setdefault(v.question_id, []).append(v)

    thetas = [-3.0 + 0.6 * i for i in range(11)]  # [-3.0 .. +3.0]
    items_report: List[Dict[str, Any]] = []

    for q_idx, q in enumerate(sorted_questions):
        col = binary_matrix[:, q_idx] if n_students > 0 else np.zeros(0)
        correct_total = int(np.sum(col)) if n_students > 0 else 0

        # 1. Difficulty index p-value
        difficulty_p = round(float(correct_total / n_students), 3) if n_students > 0 else 0.0
        difficulty_label = _classify_difficulty(difficulty_p)

        # 2. Discrimination D (Upper - Lower)
        if upper_idx and lower_idx and n_students >= 2:
            p_upper = float(np.mean([binary_matrix[i, q_idx] for i in upper_idx]))
            p_lower = float(np.mean([binary_matrix[i, q_idx] for i in lower_idx]))
            discrimination_d = round(p_upper - p_lower, 3)
        else:
            discrimination_d = 0.0

        # 3. Corrected Point-Biserial Correlation r_pb
        point_biserial_r = 0.0
        if n_students >= 3 and np.std(col) > 1e-8:
            rest_totals = attempt_total_points - col * max(1, q.points)
            if np.std(rest_totals) > 1e-8:
                r_val, _ = pearsonr(col, rest_totals)
                if not math.isnan(r_val):
                    point_biserial_r = round(float(r_val), 3)
        discrimination_label = _classify_discrimination(point_biserial_r)

        # 4. 1PL Rasch IRT difficulty b = ln((1 - p_smooth) / p_smooth) + ICC curve
        p_smooth = (correct_total + 0.5) / (n_students + 1.0)
        rasch_b = round(float(math.log((1.0 - p_smooth) / p_smooth)), 3)
        icc_curve = [
            {"theta": round(t, 1), "prob": round(1.0 / (1.0 + math.exp(-(t - rasch_b))), 3)}
            for t in thetas
        ]

        # 5. Distractor Analysis
        distractors: List[Dict[str, Any]] = []
        for opt_idx, opt_text in enumerate(q.options):
            count = sum(1 for r in chosen_matrix if r[q_idx] == opt_idx)
            pct = round(count / n_students * 100.0, 1) if n_students > 0 else 0.0
            u_pct = (
                round(
                    sum(1 for i in upper_idx if chosen_matrix[i][q_idx] == opt_idx)
                    / max(1, len(upper_idx))
                    * 100.0,
                    1,
                )
                if upper_idx
                else 0.0
            )
            l_pct = (
                round(
                    sum(1 for i in lower_idx if chosen_matrix[i][q_idx] == opt_idx)
                    / max(1, len(lower_idx))
                    * 100.0,
                    1,
                )
                if lower_idx
                else 0.0
            )
            if opt_idx == q.correct_option_index:
                d_status = "correct"
            elif count == 0 or pct < 5.0:
                d_status = "non_functional"
            elif upper_idx and lower_idx and u_pct > l_pct + 10.0:
                d_status = "misleading"
            else:
                d_status = "effective"

            distractors.append(
                {
                    "index": opt_idx,
                    "text": opt_text,
                    "is_correct": opt_idx == q.correct_option_index,
                    "count": count,
                    "percentage": pct,
                    "upper_pct": u_pct,
                    "lower_pct": l_pct,
                    "status": d_status,
                }
            )

        # 6. Behavioral Telemetry per Question
        q_times: List[float] = []
        q_changes: List[int] = []
        for att in completed:
            t_map = att.question_timings or {}
            entry = t_map.get(str(q.id))
            if isinstance(entry, dict):
                if "time_spent_sec" in entry:
                    q_times.append(float(entry["time_spent_sec"] or 0.0))
                if "answer_changes" in entry:
                    q_changes.append(int(entry["answer_changes"] or 0))

        avg_time_sec = round(sum(q_times) / len(q_times), 1) if q_times else 0.0
        avg_answer_changes = round(sum(q_changes) / len(q_changes), 2) if q_changes else 0.0

        q_viols = violations_by_q.get(q.id, [])
        viol_attempts = {v.attempt_id for v in q_viols}
        violation_rate = round(len(viol_attempts) / n_students * 100.0, 1) if n_students > 0 else 0.0

        # 7. Overall Verdict & Recommendations
        recs: List[str] = []
        if n_students < 3:
            verdict = "needs_review"
            recs.append("Мало завершённых попыток (<3) для статистически надёжной оценки.")
        else:
            if point_biserial_r < 0.0 or discrimination_d < 0.0:
                verdict = "defective"
                recs.append(
                    "Отрицательная дискриминативность: сильные студенты ошибаются чаще слабых — проверьте ключ правильного ответа или двусмысленность формулировки."
                )
            elif point_biserial_r < 0.15:
                verdict = "needs_review"
                recs.append(
                    "Слабая различительная способность (r_pb < 0.15): задание плохо дифференцирует уровень подготовки."
                )
            elif point_biserial_r >= 0.30 and 0.25 <= difficulty_p <= 0.85:
                verdict = "excellent"
            else:
                verdict = "good"

            if difficulty_p > 0.85:
                recs.append("Задание слишком лёгкое (p > 0.85) — рассмотрите усложнение дистракторов.")
            elif difficulty_p < 0.25:
                recs.append("Задание слишком сложное (p < 0.25) — проверьте ясность условия или программу курса.")

            dead_opts = [d for d in distractors if d["status"] == "non_functional"]
            if dead_opts:
                recs.append(
                    f"Неработающих дистракторов: {len(dead_opts)} (никто не выбирает — замените на правдоподобные варианты)."
                )
            misleading = [d for d in distractors if d["status"] == "misleading"]
            if misleading:
                recs.append(
                    "Обнаружен «дистрактор-ловушка», который сильные студенты выбирают чаще слабых."
                )
            if violation_rate >= 35.0:
                recs.append(
                    f"Высокий индекс списывания ({violation_rate}% студентов нарушали прокторинг на этом вопросе) — переформулируйте вопрос против быстрого поиска."
                )
            if not recs:
                recs.append("Задание сбалансировано по трудности, дискриминативности и дистракторам.")

        items_report.append(
            {
                "question_id": q.id,
                "order_index": q_idx + 1,
                "text": q.text,
                "points": q.points,
                "difficulty_p": difficulty_p,
                "difficulty_label": difficulty_label,
                "discrimination_d": discrimination_d,
                "point_biserial_r": point_biserial_r,
                "discrimination_label": discrimination_label,
                "rasch_b": rasch_b,
                "icc_curve": icc_curve,
                "distractors": distractors,
                "avg_time_sec": avg_time_sec,
                "avg_answer_changes": avg_answer_changes,
                "violation_count": len(q_viols),
                "violation_rate": violation_rate,
                "quality_verdict": verdict,
                "recommendations": recs,
            }
        )

    return {
        "exam": {
            "id": exam.id,
            "title": exam.title,
            "exam_type": exam.exam_type,
            "passing_score": exam.passing_score,
            "questions_count": n_items,
        },
        "summary": {
            "attempts_count": n_students,
            "mean_score": mean_score,
            "median_score": median_score,
            "std_dev": std_dev,
            "pass_rate": pass_rate,
            "cronbach_alpha": cronbach_alpha,
            "alpha_interpretation": _interpret_alpha(cronbach_alpha),
            "sem": sem,
        },
        "items": items_report,
    }
