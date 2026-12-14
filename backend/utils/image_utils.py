import base64

import cv2
import numpy as np


def decode_base64_to_cv2(image_base64: str) -> np.ndarray:
    """Decode base64 image string (with optional data URL prefix) to OpenCV BGR ndarray."""
    if not image_base64 or not isinstance(image_base64, str):
        raise ValueError("Invalid image payload")
    payload = image_base64.split(",", 1)[1] if "," in image_base64 else image_base64
    try:
        raw = base64.b64decode(payload, validate=True)
    except Exception as exc:
        raise ValueError("Invalid base64 image encoding") from exc
    if not raw:
        raise ValueError("Empty image payload")

    nparr = np.frombuffer(raw, np.uint8)
    img_np = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    if img_np is None or img_np.size == 0:
        raise ValueError("Unable to decode image bytes")
    return img_np


def encode_cv2_to_jpeg(img_np: np.ndarray, quality: int = 75) -> bytes:
    """Encode OpenCV BGR ndarray to JPEG bytes."""
    ok, buf = cv2.imencode(".jpg", img_np, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        raise ValueError("Failed to encode JPEG screenshot")
    return buf.tobytes()
