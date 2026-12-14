from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import numpy as np
from sklearn.ensemble import IsolationForest

from backend.database.models import ExamAttempt, ViolationLog

FEATURE_KEYS = [
    "violations_per_min",
    "high_severity_count",
    "gaze_head_count",
    "speech_count",
    "browser_cheat_events",
    "rapid_guess_ratio",
    "avg_answer_changes",
    "max_burst_60s",
]

# Synthetic baseline representing normal honest student behavior (60 reference profiles)
_RNG = np.random.default_rng(42)
_BASELINE_NORMAL = np.column_stack(
    [
        _RNG.uniform(0.0, 0.12, 60),  # violations_per_min
        np.zeros(60),                 # high_severity_count
        _RNG.integers(0, 2, 60),      # gaze_head_count
        np.zeros(60),                 # speech_count
        np.zeros(60),                 # browser_cheat_events
        _RNG.uniform(0.0, 0.15, 60),  # rapid_guess_ratio
        _RNG.uniform(0.0, 0.6, 60),   # avg_answer_changes
        _RNG.integers(0, 2, 60),      # max_burst_60s
    ]
)


def _to_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def extract_behavior_features(
    attempt: ExamAttempt, violations: List[ViolationLog]
) -> Dict[str, Any]:
    started = _to_utc(attempt.started_at) or datetime.now(timezone.utc)
    ended = _to_utc(attempt.submitted_at) or datetime.now(timezone.utc)
    duration_min = max(1.0, (ended - started).total_seconds() / 60.0)

    high_severity_count = sum(1 for v in violations if v.severity == "high")
    gaze_head_count = sum(
        1 for v in violations if v.violation_type in ("HEAD_TURNED", "GAZE_AWAY")
    )
    speech_count = sum(
        1 for v in violations if v.violation_type in ("SPEECH_DETECTED", "LIP_MOVEMENT")
    )
    browser_cheat_events = sum(
        1
        for v in violations
        if v.violation_type in ("TAB_SWITCH", "WINDOW_BLUR", "COPY_PASTE", "DEVTOOLS_OPEN", "FULLSCREEN_EXIT")
    )
    identity_mismatch_count = sum(
        1 for v in violations if v.violation_type == "IDENTITY_MISMATCH"
    )

    # Sliding 60-second burst count
    ts_list = sorted(
        int((_to_utc(v.timestamp) or started).timestamp()) for v in violations
    )
    max_burst_60s = 0
    left = 0
    for right in range(len(ts_list)):
        while ts_list[right] - ts_list[left] > 60:
            left += 1
        max_burst_60s = max(max_burst_60s, right - left + 1)

    timings = attempt.question_timings or {}
    time_values: List[float] = []
    change_values: List[int] = []
    for raw in timings.values():
        if isinstance(raw, dict):
            t_sec = float(raw.get("time_spent_sec", 0.0) or 0.0)
            chg = int(raw.get("answer_changes", 0) or 0)
            time_values.append(t_sec)
            change_values.append(chg)

    rapid_guesses = sum(1 for t in time_values if 0 < t < 4.0)
    rapid_guess_ratio = round(rapid_guesses / len(time_values), 3) if time_values else 0.0
    avg_time_per_question_sec = round(sum(time_values) / len(time_values), 2) if time_values else 0.0
    avg_answer_changes = round(sum(change_values) / len(change_values), 2) if change_values else 0.0

    return {
        "duration_minutes": round(duration_min, 2),
        "violations_per_min": round(len(violations) / duration_min, 3),
        "high_severity_count": high_severity_count,
        "gaze_head_count": gaze_head_count,
        "speech_count": speech_count,
        "browser_cheat_events": browser_cheat_events,
        "identity_mismatch_count": identity_mismatch_count,
        "rapid_guess_count": rapid_guesses,
        "rapid_guess_ratio": rapid_guess_ratio,
        "avg_time_per_question_sec": avg_time_per_question_sec,
        "avg_answer_changes": avg_answer_changes,
        "max_burst_60s": max_burst_60s,
    }


def _vectorize(feat: Dict[str, Any]) -> List[float]:
    return [float(feat.get(k, 0.0)) for k in FEATURE_KEYS]


def score_attempt_behavior(
    attempt: ExamAttempt,
    violations: List[ViolationLog],
    cohort_vectors: Optional[List[List[float]]] = None,
) -> Dict[str, Any]:
    features = extract_behavior_features(attempt, violations)
    vec = np.asarray([_vectorize(features)], dtype=np.float64)

    train_matrix = _BASELINE_NORMAL
    if cohort_vectors and len(cohort_vectors) >= 5:
        train_matrix = np.vstack([_BASELINE_NORMAL, np.asarray(cohort_vectors, dtype=np.float64)])

    iso = IsolationForest(n_estimators=100, contamination=0.15, random_state=42)
    iso.fit(train_matrix)

    # decision_function > 0 means inlier (normal), < 0 means outlier (anomalous)
    raw_decision = float(iso.decision_function(vec)[0])
    # Map roughly [-0.25 .. +0.25] -> [100 .. 0]
    anomaly_score = int(np.clip(round((0.18 - raw_decision) / 0.36 * 100.0), 0, 100))

    # Boost anomaly score explicitly if clear cheating signatures occurred
    if features["identity_mismatch_count"] > 0:
        anomaly_score = max(anomaly_score, 85)
    if features["high_severity_count"] >= 2 or features["max_burst_60s"] >= 3:
        anomaly_score = max(anomaly_score, 70)
    if len(violations) == 0 and features["rapid_guess_ratio"] < 0.35:
        anomaly_score = min(anomaly_score, 20)

    burst_penalty = 10 if features["max_burst_60s"] >= 3 else 0

    risk_factors: List[str] = []
    if features["identity_mismatch_count"] > 0:
        risk_factors.append(
            f"Несовпадение лица с эталоном ArcFace ({features['identity_mismatch_count']} раз)"
        )
    if features["browser_cheat_events"] > 0:
        risk_factors.append(
            f"События браузера (вкладки/буфер/DevTools): {features['browser_cheat_events']}"
        )
    if features["max_burst_60s"] >= 3:
        risk_factors.append(
            f"Кластер нарушений за 60 сек: {features['max_burst_60s']} событий подряд"
        )
    if features["rapid_guess_ratio"] >= 0.4 and features["rapid_guess_count"] >= 2:
        risk_factors.append(
            f"Сверхбыстрые ответы (<4 сек): {features['rapid_guess_count']} вопр."
        )
    if features["speech_count"] > 0:
        risk_factors.append(f"Речевая активность / губы: {features['speech_count']}")
    if features["gaze_head_count"] >= 2:
        risk_factors.append(f"Отводы взгляда/головы: {features['gaze_head_count']}")

    if not risk_factors:
        risk_factors.append("Поведенческий профиль соответствует норме")

    return {
        **features,
        "anomaly_score": anomaly_score,
        "is_anomalous": anomaly_score >= 60,
        "burst_penalty": burst_penalty,
        "risk_factors": risk_factors,
    }
