from typing import Optional, Tuple

LOG_FORMAT = "%Y-%m-%d %H:%M:%S"
FILE_ENCODER = "utf-8"

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_HOURS = 24

VIOLATION_META = {
    "IDENTITY_MISMATCH": {"weight": 35, "severity": "high"},
    "PHONE_DETECTED": {"weight": 25, "severity": "high"},
    "MULTIPLE_PEOPLE": {"weight": 25, "severity": "high"},
    "DEVTOOLS_OPEN": {"weight": 25, "severity": "high"},
    "FORBIDDEN_OBJECT": {"weight": 20, "severity": "high"},
    "CAMERA_LOST": {"weight": 20, "severity": "high"},
    "TAB_SWITCH": {"weight": 15, "severity": "high"},
    "COPY_PASTE": {"weight": 15, "severity": "high"},
    "FULLSCREEN_EXIT": {"weight": 15, "severity": "medium"},
    "SPEECH_DETECTED": {"weight": 10, "severity": "medium"},
    "NO_PERSON": {"weight": 10, "severity": "medium"},
    "WINDOW_BLUR": {"weight": 10, "severity": "medium"},
    "GAZE_AWAY": {"weight": 8, "severity": "medium"},
    "HEAD_TURNED": {"weight": 5, "severity": "low"},
    "LIP_MOVEMENT": {"weight": 5, "severity": "low"},
}


def calculate_grade(score: Optional[int]) -> Tuple[str, float]:
    """Convert 0-100 score to Kazakhstan ECTS letter grade and 4.0 GPA points."""
    if score is None:
        return ("—", 0.0)
    if score >= 95:
        return ("A", 4.0)
    if score >= 90:
        return ("A-", 3.67)
    if score >= 85:
        return ("B+", 3.33)
    if score >= 80:
        return ("B", 3.0)
    if score >= 75:
        return ("B-", 2.67)
    if score >= 70:
        return ("C+", 2.33)
    if score >= 65:
        return ("C", 2.0)
    if score >= 60:
        return ("C-", 1.67)
    if score >= 55:
        return ("D+", 1.33)
    if score >= 50:
        return ("D", 1.0)
    return ("F", 0.0)
