import os
import threading
import time
from typing import Any, Dict, List

import cv2
import mediapipe as mp
from ultralytics import YOLO

from backend.app.config import get_settings
from backend.core.logger import logger
from backend.utils.math_utils import (
    compute_gaze_ratio,
    compute_mouth_aspect_ratio,
    get_head_pose,
    normalize_angle_diff,
)


class VisionService:
    PERSON_CONF_THRESH = 0.45
    PHONE_CONF_THRESH = 0.45
    BOOK_CONF_THRESH = 0.55
    LAPTOP_CONF_THRESH = 0.65
    YAW_THRESH = 26.0
    PITCH_THRESH = 22.0
    GAZE_H_THRESH = 0.17
    GAZE_V_THRESH = 0.20
    MAR_THRESH = 0.30
    ALERT_COOLDOWNS_SEC = {
        "HEAD_TURNED": 15.0,
        "GAZE_AWAY": 15.0,
        "LIP_MOVEMENT": 15.0,
        "NO_PERSON": 15.0,
        "PHONE_DETECTED": 10.0,
        "MULTIPLE_PEOPLE": 10.0,
        "FORBIDDEN_OBJECT": 10.0,
    }

    def __init__(self):
        settings = get_settings()
        current_dir = os.path.dirname(os.path.abspath(__file__))
        weights_dir = os.path.abspath(os.path.join(current_dir, "..", "weights"))
        os.makedirs(weights_dir, exist_ok=True)

        target_path = os.path.join(weights_dir, settings.yolo_model_name)
        fallback_path = os.path.join(weights_dir, "yolov8n.pt")

        logger.info(f"Инициализация Vision Service ({settings.yolo_model_name} + MediaPipe Iris)...")
        try:
            self.yolo_model = YOLO(target_path)
            self.yolo_name = settings.yolo_model_name
        except Exception as exc:
            logger.warning(f"Не удалось загрузить {settings.yolo_model_name}: {exc}; откат на yolov8n.pt")
            self.yolo_model = YOLO(fallback_path)
            self.yolo_name = "yolov8n.pt"

        self.mp_face_mesh = mp.solutions.face_mesh
        self.face_mesh = self.mp_face_mesh.FaceMesh(
            static_image_mode=True,
            refine_landmarks=True,
            max_num_faces=2,
            min_detection_confidence=0.5,
        )
        self._lock = threading.Lock()
        self.baselines: Dict[int, Dict[str, Any]] = {}
        self.streaks: Dict[int, Dict[str, int]] = {}
        self.last_alert_ts: Dict[int, Dict[str, float]] = {}
        logger.info(f"Vision Service ({self.yolo_name} + MediaPipe Iris) успешно загружен!")

    def clear_attempt(self, attempt_id: int) -> None:
        with self._lock:
            self.baselines.pop(attempt_id, None)
            self.streaks.pop(attempt_id, None)
            self.last_alert_ts.pop(attempt_id, None)

    def _can_emit(self, attempt_id: int, violation_type: str, now_ts: float) -> bool:
        cooldown = self.ALERT_COOLDOWNS_SEC.get(violation_type, 10.0)
        attempt_alerts = self.last_alert_ts.setdefault(attempt_id, {})
        prev_ts = attempt_alerts.get(violation_type)
        if prev_ts is not None and (now_ts - prev_ts) < cooldown:
            return False
        attempt_alerts[violation_type] = now_ts
        return True

    def _detect_objects(self, img_np) -> Dict[str, Any]:
        person_count = 0
        mobile_detected = False
        forbidden_items: List[str] = []
        results = self.yolo_model(img_np, verbose=False)
        for row in results[0].boxes.data.tolist():
            conf = float(row[4])
            class_id = int(row[5])
            if class_id == 0 and conf >= self.PERSON_CONF_THRESH:
                person_count += 1
            elif class_id == 67 and conf >= self.PHONE_CONF_THRESH:
                mobile_detected = True
            elif class_id == 73 and conf >= self.BOOK_CONF_THRESH:
                forbidden_items.append("книга / конспект")
            elif class_id == 63 and conf >= self.LAPTOP_CONF_THRESH:
                forbidden_items.append("второй экран / ноутбук")
        return {
            "person_count": person_count,
            "mobile_detected": mobile_detected,
            "forbidden_items": list(dict.fromkeys(forbidden_items)),
        }

    def check_preflight(self, img_np) -> Dict[str, Any]:
        """Stateless pre-flight check verifying exactly one face is visible without mutating baselines."""
        with self._lock:
            obj = self._detect_objects(img_np)
            person_count = obj["person_count"]
            rgb_frame = cv2.cvtColor(img_np, cv2.COLOR_BGR2RGB)
            mesh_results = self.face_mesh.process(rgb_frame)
            faces = mesh_results.multi_face_landmarks or []

            if person_count == 0 or not faces:
                return {
                    "calibrated": False,
                    "person_count": person_count,
                    "face_detected": False,
                    "message": "Лицо не обнаружено в кадре. Проверьте выбранную камеру и посмотрите прямо в объектив.",
                }
            if person_count > 1 or len(faces) > 1:
                return {
                    "calibrated": False,
                    "person_count": max(person_count, len(faces)),
                    "face_detected": True,
                    "message": "В кадре обнаружено несколько человек.",
                }
            return {
                "calibrated": True,
                "person_count": person_count,
                "face_detected": True,
                "message": "Камера настроена, лицо успешно обнаружено",
            }

    def calibrate_attempt(self, img_np, attempt_id: int) -> Dict[str, Any]:
        with self._lock:
            obj = self._detect_objects(img_np)
            person_count = obj["person_count"]
            rgb_frame = cv2.cvtColor(img_np, cv2.COLOR_BGR2RGB)
            mesh_results = self.face_mesh.process(rgb_frame)

            faces = mesh_results.multi_face_landmarks or []
            if person_count == 0 or not faces:
                return {
                    "calibrated": False,
                    "person_count": person_count,
                    "face_detected": False,
                    "message": "Лицо не обнаружено в кадре. Посмотрите прямо в камеру.",
                }
            if person_count > 1 or len(faces) > 1:
                return {
                    "calibrated": False,
                    "person_count": max(person_count, len(faces)),
                    "face_detected": True,
                    "message": "В кадре обнаружено несколько человек.",
                }

            img_h, img_w, _ = img_np.shape
            landmarks = faces[0].landmark
            pitch, yaw = get_head_pose(landmarks, img_w, img_h)
            gaze_h, gaze_v = compute_gaze_ratio(landmarks)

            prev = self.baselines.get(attempt_id)
            if prev:
                count = prev["samples"] + 1
                avg_pitch = prev["pitch"] + normalize_angle_diff(pitch, prev["pitch"]) / count
                avg_yaw = prev["yaw"] + normalize_angle_diff(yaw, prev["yaw"]) / count
                avg_gh = prev["gaze_h"] + (gaze_h - prev["gaze_h"]) / count
                avg_gv = prev["gaze_v"] + (gaze_v - prev["gaze_v"]) / count
                self.baselines[attempt_id] = {
                    "pitch": avg_pitch,
                    "yaw": avg_yaw,
                    "gaze_h": avg_gh,
                    "gaze_v": avg_gv,
                    "samples": count,
                }
            else:
                self.baselines[attempt_id] = {
                    "pitch": pitch,
                    "yaw": yaw,
                    "gaze_h": gaze_h,
                    "gaze_v": gaze_v,
                    "samples": 1,
                }

            self.streaks[attempt_id] = {
                "no_person": 0,
                "head_turned": 0,
                "gaze_away": 0,
                "lip_movement": 0,
            }
            return {
                "calibrated": True,
                "person_count": person_count,
                "face_detected": True,
                "message": "Поза и взгляд успешно откалиброваны",
            }

    def process_frame(self, img_np, attempt_id: int) -> Dict[str, Any]:
        with self._lock:
            obj = self._detect_objects(img_np)
            person_count = obj["person_count"]
            mobile_detected = obj["mobile_detected"]
            forbidden_items = obj["forbidden_items"]

            rgb_frame = cv2.cvtColor(img_np, cv2.COLOR_BGR2RGB)
            mesh_results = self.face_mesh.process(rgb_frame)
            faces = mesh_results.multi_face_landmarks or []

            effective_persons = max(person_count, len(faces))
            streak = self.streaks.setdefault(
                attempt_id,
                {"no_person": 0, "head_turned": 0, "gaze_away": 0, "lip_movement": 0},
            )
            now_ts = time.monotonic()
            warnings: List[Dict[str, Any]] = []

            if effective_persons == 0:
                streak["no_person"] += 1
                if streak["no_person"] >= 2 and self._can_emit(attempt_id, "NO_PERSON", now_ts):
                    streak["no_person"] = 0
                    warnings.append({"type": "NO_PERSON", "details": "Студент отсутствует в кадре"})
            else:
                streak["no_person"] = 0
                if effective_persons > 1 and self._can_emit(attempt_id, "MULTIPLE_PEOPLE", now_ts):
                    warnings.append(
                        {
                            "type": "MULTIPLE_PEOPLE",
                            "details": f"Обнаружено людей в кадре: {effective_persons}",
                        }
                    )

            if mobile_detected and self._can_emit(attempt_id, "PHONE_DETECTED", now_ts):
                warnings.append({"type": "PHONE_DETECTED", "details": "Обнаружен мобильный телефон"})

            if forbidden_items and self._can_emit(attempt_id, "FORBIDDEN_OBJECT", now_ts):
                warnings.append(
                    {
                        "type": "FORBIDDEN_OBJECT",
                        "details": f"Посторонний предмет: {', '.join(forbidden_items)}",
                    }
                )

            head_direction = "Facing Forward"
            gaze_direction = "Center"
            mouth_open = False

            if len(faces) >= 1:
                img_h, img_w, _ = img_np.shape
                landmarks = faces[0].landmark
                pitch, yaw = get_head_pose(landmarks, img_w, img_h)
                gaze_h, gaze_v = compute_gaze_ratio(landmarks)
                mar = compute_mouth_aspect_ratio(landmarks)

                if attempt_id not in self.baselines:
                    self.baselines[attempt_id] = {
                        "pitch": pitch,
                        "yaw": yaw,
                        "gaze_h": gaze_h,
                        "gaze_v": gaze_v,
                        "samples": 1,
                    }

                base = self.baselines[attempt_id]
                delta_pitch = normalize_angle_diff(pitch, base["pitch"])
                delta_yaw = normalize_angle_diff(yaw, base["yaw"])

                if delta_yaw < -self.YAW_THRESH:
                    head_direction = "Looking Left"
                elif delta_yaw > self.YAW_THRESH:
                    head_direction = "Looking Right"
                elif delta_pitch < -self.PITCH_THRESH:
                    head_direction = "Looking Down"
                elif delta_pitch > self.PITCH_THRESH:
                    head_direction = "Looking Up"

                if head_direction != "Facing Forward":
                    streak["head_turned"] += 1
                    if streak["head_turned"] >= 2 and self._can_emit(attempt_id, "HEAD_TURNED", now_ts):
                        streak["head_turned"] = 0
                        warnings.append(
                            {
                                "type": "HEAD_TURNED",
                                "details": f"{head_direction} (yaw={delta_yaw:+.1f}°, pitch={delta_pitch:+.1f}°)",
                            }
                        )
                else:
                    streak["head_turned"] = 0

                # Iris Gaze tracking (especially catches reading off-screen when head is straight)
                dg_h = gaze_h - base["gaze_h"]
                dg_v = gaze_v - base["gaze_v"]
                if dg_h < -self.GAZE_H_THRESH:
                    gaze_direction = "Gaze Left"
                elif dg_h > self.GAZE_H_THRESH:
                    gaze_direction = "Gaze Right"
                elif dg_v > self.GAZE_V_THRESH:
                    gaze_direction = "Gaze Down"
                elif dg_v < -self.GAZE_V_THRESH:
                    gaze_direction = "Gaze Up"

                if head_direction == "Facing Forward" and gaze_direction != "Center":
                    streak["gaze_away"] += 1
                    if streak["gaze_away"] >= 2 and self._can_emit(attempt_id, "GAZE_AWAY", now_ts):
                        streak["gaze_away"] = 0
                        warnings.append(
                            {
                                "type": "GAZE_AWAY",
                                "details": f"Отвод взгляда ({gaze_direction}, dh={dg_h:+.2f}, dv={dg_v:+.2f})",
                            }
                        )
                else:
                    streak["gaze_away"] = 0

                # Mouth Aspect Ratio (whisper / speaking check)
                if mar > self.MAR_THRESH:
                    mouth_open = True
                    streak["lip_movement"] += 1
                    if streak["lip_movement"] >= 2 and self._can_emit(attempt_id, "LIP_MOVEMENT", now_ts):
                        streak["lip_movement"] = 0
                        warnings.append(
                            {
                                "type": "LIP_MOVEMENT",
                                "details": f"Артикуляция / шевеление губ (MAR={mar:.2f})",
                            }
                        )
                else:
                    streak["lip_movement"] = 0
            else:
                streak["head_turned"] = 0
                streak["gaze_away"] = 0
                streak["lip_movement"] = 0

            return {
                "person_count": effective_persons,
                "head_direction": head_direction,
                "gaze_direction": gaze_direction,
                "mouth_open": mouth_open,
                "warnings": warnings,
            }
