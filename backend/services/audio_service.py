import io
import re
from typing import Any, Dict

import av
import numpy as np
import torch
from faster_whisper import WhisperModel
from silero_vad import get_speech_timestamps, load_silero_vad

from backend.app.config import get_settings
from backend.core.logger import logger

HALLUCINATION_PHRASES = (
    "субтитры",
    "продолжение следует",
    "спасибо за просмотр",
    "подписывайтесь",
    "ставьте лайки",
    "редактор субтитров",
    "thank you for watching",
    "thanks for watching",
    "subscribe",
    "amara.org",
)


def filter_hallucinations(text: str) -> str:
    cleaned = text.strip()
    if not cleaned:
        return ""
    lowered = cleaned.lower()
    for phrase in HALLUCINATION_PHRASES:
        if phrase in lowered:
            return ""
    alpha_chars = re.findall(r"[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]", cleaned)
    if len(alpha_chars) < 3:
        return ""
    words = re.findall(r"[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]+", lowered)
    if len(words) >= 6 and (len(set(words)) / len(words)) < 0.45:
        return ""
    return cleaned


def decode_audio_to_16k_mono(audio_bytes: bytes) -> np.ndarray:
    """Decode arbitrary audio container (.webm/.ogg/.wav) into 16kHz mono float32 PCM via PyAV."""
    buf = io.BytesIO(audio_bytes)
    container = av.open(buf)
    resampler = av.AudioResampler(format="fltp", layout="mono", rate=16000)
    chunks = []
    for frame in container.decode(audio=0):
        resampled = resampler.resample(frame)
        for rf in resampled:
            arr = rf.to_ndarray()
            if arr.ndim == 2:
                arr = arr[0]
            chunks.append(arr.astype(np.float32))
    if not chunks:
        return np.zeros(0, dtype=np.float32)
    return np.concatenate(chunks)


class AudioService:
    def __init__(self):
        model_size = get_settings().whisper_model_size
        logger.info(f"Инициализация Audio Service (Silero VAD + Faster-Whisper '{model_size}')...")
        self.vad_model = load_silero_vad(onnx=True)
        self.model = WhisperModel(model_size, device="cpu", compute_type="int8")
        logger.info("Silero VAD + Whisper успешно загружены!")

    def analyze_audio(self, audio_bytes: bytes) -> Dict[str, Any]:
        if not audio_bytes:
            return {"text": "", "vad_triggered": False, "speech_ratio": 0.0}

        try:
            pcm = decode_audio_to_16k_mono(audio_bytes)
        except Exception as exc:
            logger.warning(f"PyAV не смог декодировать аудио ({exc}), прямой прогон в Whisper")
            pcm = np.zeros(0, dtype=np.float32)

        vad_triggered = True
        speech_ratio = 0.0

        if pcm.size > 0:
            timestamps = get_speech_timestamps(
                torch.from_numpy(pcm),
                self.vad_model,
                sampling_rate=16000,
                threshold=0.65,
                min_speech_duration_ms=500,
            )
            if not timestamps:
                return {"text": "", "vad_triggered": False, "speech_ratio": 0.0}
            speech_slices = [
                pcm[t["start"] : t["end"]] for t in timestamps if t["end"] > t["start"]
            ]
            if not speech_slices:
                return {"text": "", "vad_triggered": False, "speech_ratio": 0.0}
            speech_pcm = np.concatenate(speech_slices)
            rms = float(np.sqrt(np.mean(np.square(speech_pcm)))) if speech_pcm.size > 0 else 0.0
            if rms < 0.015:
                return {"text": "", "vad_triggered": False, "speech_ratio": 0.0}
            speech_ratio = round(float(speech_pcm.size / max(1, pcm.size)), 3)

        audio_input: Any = pcm if pcm.size > 0 else io.BytesIO(audio_bytes)
        if isinstance(audio_input, io.BytesIO):
            audio_input.name = "audio.webm"

        segments, info = self.model.transcribe(
            audio_input,
            beam_size=5,
            vad_filter=False if pcm.size > 0 else True,
            condition_on_previous_text=False,
            repetition_penalty=1.2,
            no_repeat_ngram_size=3,
            compression_ratio_threshold=2.0,
            log_prob_threshold=-0.8,
            no_speech_threshold=0.55,
        )

        allowed_langs = set(get_settings().whisper_allowed_languages)
        detected_lang = (getattr(info, "language", None) or "").lower()
        if allowed_langs and detected_lang and detected_lang not in allowed_langs:
            logger.debug(
                f"Пропуск аудио: язык '{detected_lang}' не входит в {sorted(allowed_langs)}"
            )
            return {"text": "", "vad_triggered": False, "speech_ratio": 0.0}

        kept_parts = []
        for seg in segments:
            no_speech_prob = getattr(seg, "no_speech_prob", 0.0)
            avg_logprob = getattr(seg, "avg_logprob", 0.0)
            if no_speech_prob > 0.55 or avg_logprob < -0.8:
                continue
            text = filter_hallucinations(seg.text)
            if text:
                kept_parts.append(text)

        return {
            "text": " ".join(kept_parts).strip(),
            "vad_triggered": vad_triggered,
            "speech_ratio": speech_ratio,
        }

    def transcribe_audio(self, audio_bytes: bytes) -> str:
        return self.analyze_audio(audio_bytes)["text"]
