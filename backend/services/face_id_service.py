import threading
from typing import Any, Dict, List, Optional

import numpy as np

from backend.app.config import get_settings
from backend.core.logger import logger
from backend.utils.math_utils import cosine_similarity


class FaceIdService:
    """ArcFace ONNX identity verification via InsightFace (buffalo_sc)."""

    def __init__(self):
        self._lock = threading.Lock()
        self.available = False
        self.app = None

        if not get_settings().face_id_enabled:
            logger.info("FaceIdService отключён в настройках (FACE_ID_ENABLED=False).")
            return

        try:
            from insightface.app import FaceAnalysis

            logger.info("Инициализация FaceIdService (InsightFace buffalo_sc ONNX)...")
            face_app = FaceAnalysis(name="buffalo_sc", providers=["CPUExecutionProvider"])
            face_app.prepare(ctx_id=-1, det_size=(320, 320))
            self.app = face_app
            self.available = True
            logger.info("FaceIdService успешно загружен!")
        except Exception as exc:
            logger.warning(f"FaceIdService недоступен (graceful fallback): {exc}")
            self.available = False

    def extract_embedding(self, img_np: np.ndarray) -> Optional[List[float]]:
        if not self.available or self.app is None:
            return None
        with self._lock:
            faces = self.app.get(img_np)
            if not faces:
                return None
            # Pick the largest face bounding box
            best_face = max(
                faces,
                key=lambda f: float((f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1])),
            )
            emb = getattr(best_face, "normed_embedding", None)
            if emb is None:
                raw_emb = getattr(best_face, "embedding", None)
                if raw_emb is None:
                    return None
                norm = float(np.linalg.norm(raw_emb))
                if norm <= 1e-8:
                    return None
                emb = raw_emb / norm
            return [float(x) for x in emb.tolist()]

    def verify_face(
        self,
        img_np: np.ndarray,
        reference_embedding: Optional[List[float]],
        threshold: Optional[float] = None,
    ) -> Dict[str, Any]:
        if not self.available or not reference_embedding:
            return {
                "checked": False,
                "verified": True,
                "similarity": None,
                "face_detected": False,
            }

        thresh = threshold if threshold is not None else get_settings().face_id_threshold
        emb = self.extract_embedding(img_np)
        if emb is None:
            return {
                "checked": True,
                "verified": False,
                "similarity": 0.0,
                "face_detected": False,
            }

        sim = cosine_similarity(emb, reference_embedding)
        return {
            "checked": True,
            "verified": sim >= thresh,
            "similarity": round(sim, 4),
            "face_detected": True,
        }
