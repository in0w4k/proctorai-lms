from typing import List, Tuple

import cv2
import numpy as np


def normalize_angle_diff(current: float, baseline: float) -> float:
    """Return signed angular difference wrapped cleanly into [-180, 180]."""
    return ((current - baseline + 180.0) % 360.0) - 180.0


def cosine_similarity(vec_a: List[float], vec_b: List[float]) -> float:
    """Compute cosine similarity between two embedding vectors."""
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return 0.0
    a = np.asarray(vec_a, dtype=np.float32)
    b = np.asarray(vec_b, dtype=np.float32)
    denom = float(np.linalg.norm(a) * np.linalg.norm(b))
    if denom <= 1e-8:
        return 0.0
    return float(np.dot(a, b) / denom)


def compute_gaze_ratio(landmarks) -> Tuple[float, float]:
    """
    Estimate normalized iris position within eye bounds using MediaPipe refine_landmarks=True.
    Returns (horizontal_ratio, vertical_ratio) centered around (0.5, 0.5).
    """
    if len(landmarks) < 474:
        return 0.5, 0.5

    def _ratio_1d(val: float, low: float, high: float) -> float:
        span = high - low
        if abs(span) < 1e-6:
            return 0.5
        return float(np.clip((val - low) / span, 0.0, 1.0))

    # Left eye: outer=33, inner=133, top=159, bottom=145, iris_center=468
    l_h = _ratio_1d(landmarks[468].x, min(landmarks[33].x, landmarks[133].x), max(landmarks[33].x, landmarks[133].x))
    l_v = _ratio_1d(landmarks[468].y, min(landmarks[159].y, landmarks[145].y), max(landmarks[159].y, landmarks[145].y))

    # Right eye: inner=362, outer=263, top=386, bottom=374, iris_center=473
    r_h = _ratio_1d(landmarks[473].x, min(landmarks[362].x, landmarks[263].x), max(landmarks[362].x, landmarks[263].x))
    r_v = _ratio_1d(landmarks[473].y, min(landmarks[386].y, landmarks[374].y), max(landmarks[386].y, landmarks[374].y))

    return float((l_h + r_h) / 2.0), float((l_v + r_v) / 2.0)


def compute_mouth_aspect_ratio(landmarks) -> float:
    """
    Estimate Mouth Aspect Ratio (MAR) from MediaPipe inner lip landmarks:
    vertical (13, 14) / horizontal (78, 308).
    """
    if len(landmarks) <= 308:
        return 0.0
    vert = abs(landmarks[14].y - landmarks[13].y)
    horiz = float(np.hypot(landmarks[308].x - landmarks[78].x, landmarks[308].y - landmarks[78].y))
    if horiz <= 1e-6:
        return 0.0
    return float(vert / horiz)


def get_head_pose(landmarks, image_width: int, image_height: int) -> Tuple[float, float]:
    image_points = np.array(
        [
            (landmarks[1].x * image_width, landmarks[1].y * image_height),  # Nose tip
            (landmarks[152].x * image_width, landmarks[152].y * image_height),  # Chin
            (landmarks[33].x * image_width, landmarks[33].y * image_height),  # Left eye
            (landmarks[263].x * image_width, landmarks[263].y * image_height),  # Right eye
            (landmarks[61].x * image_width, landmarks[61].y * image_height),  # Left mouth
            (landmarks[291].x * image_width, landmarks[291].y * image_height),  # Right mouth
        ],
        dtype="double",
    )

    model_points = np.array(
        [
            (0.0, 0.0, 0.0),
            (0.0, -330.0, -65.0),
            (-225.0, 170.0, -135.0),
            (225.0, 170.0, -135.0),
            (-150.0, -150.0, -125.0),
            (150.0, -150.0, -125.0),
        ]
    )

    camera_matrix = np.array(
        [
            [image_width, 0, image_width / 2],
            [0, image_width, image_height / 2],
            [0, 0, 1],
        ],
        dtype="double",
    )
    dist_coeffs = np.zeros((4, 1))

    success, rotation_vector, translation_vector = cv2.solvePnP(
        model_points,
        image_points,
        camera_matrix,
        dist_coeffs,
        flags=cv2.SOLVEPNP_ITERATIVE,
    )
    if not success:
        return 0.0, 0.0

    rmat, _ = cv2.Rodrigues(rotation_vector)
    proj_matrix = np.hstack((rmat, translation_vector))
    _, _, _, _, _, _, euler_angles = cv2.decomposeProjectionMatrix(proj_matrix)

    pitch, yaw, _ = euler_angles.flatten()
    return float(pitch), float(yaw)
