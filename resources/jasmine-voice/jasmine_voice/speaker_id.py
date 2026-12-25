"""Local Owner Speaker Verification (WeSpeaker CAM++ ONNX + NumPy FBank).

Zero API cost, 100% offline:
- Extracts Kaldi-compatible 80-dim Log-Mel FBank features from 16 kHz PCM16 audio
  (preemph=0.97, 25ms frame, 10ms hop, Povey window, 20-7600 Hz, global-mean CMVN).
- Computes 512-dim speaker embeddings via `models/speaker_id.onnx` (`onnxruntime`).
- Verifies live user speech turns against the enrolled Owner voiceprint stored locally.
"""

from __future__ import annotations

import json
import os
import threading
import time
import wave
from pathlib import Path
from typing import Any

import numpy as np
from loguru import logger

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_MODEL_PATH = ROOT / "models" / "speaker_id.onnx"
DEFAULT_VOICEPRINT_PATH = Path(
    os.environ.get("JASMINE_VOICEPRINT_FILE")
    or (Path(os.environ.get("APPDATA") or Path.home()) / "Jasmine AI" / "owner_voiceprint.json")
)

SAMPLE_RATE = 16000
FRAME_LEN = 400       # 25 ms @ 16 kHz
FRAME_SHIFT = 160     # 10 ms @ 16 kHz
N_FFT = 512
NUM_MEL_BINS = 80
LOW_FREQ = 20.0
HIGH_FREQ = 7600.0
PREEMPH = 0.97
MIN_SPEECH_FRAMES = 42  # ~0.42s of voiced audio required for reliable embedding
MAX_SAMPLES = 10
MAX_CLIP_SECONDS = 90


def _build_mel_filterbank() -> np.ndarray:
    """Kaldi-compatible 80-bin triangular Mel filterbank for 512-point rfft."""
    def hz_to_mel(hz: np.ndarray | float) -> np.ndarray | float:
        return 1127.0 * np.log(1.0 + np.asarray(hz) / 700.0)

    fft_freqs = np.linspace(0.0, SAMPLE_RATE / 2.0, N_FFT // 2 + 1)
    bins_mel = hz_to_mel(fft_freqs)

    low_mel = float(hz_to_mel(LOW_FREQ))
    high_mel = float(hz_to_mel(HIGH_FREQ))
    mel_points = np.linspace(low_mel, high_mel, NUM_MEL_BINS + 2)

    fbanks = np.zeros((N_FFT // 2 + 1, NUM_MEL_BINS), dtype=np.float32)
    for m in range(NUM_MEL_BINS):
        left, center, right = mel_points[m], mel_points[m + 1], mel_points[m + 2]
        up = (bins_mel - left) / max(center - left, 1e-8)
        down = (right - bins_mel) / max(right - center, 1e-8)
        fbanks[:, m] = np.maximum(0.0, np.minimum(up, down))
    return fbanks


def _build_povey_window() -> np.ndarray:
    """Kaldi Povey window (Hamming-like raised cosine to 0.85 power)."""
    n = np.arange(FRAME_LEN, dtype=np.float32)
    return np.power(0.5 - 0.5 * np.cos(2.0 * np.pi * n / (FRAME_LEN - 1)), 0.85).astype(np.float32)


_MEL_FBANK = _build_mel_filterbank()
_POVEY_WIN = _build_povey_window()


def pcm16_duration_secs(pcm16_bytes: bytes, sample_rate: int = SAMPLE_RATE) -> float:
    return len(pcm16_bytes) / float(2 * max(sample_rate, 1))


def wav_bytes_to_pcm16(wav_bytes: bytes) -> bytes:
    """Decode WAV bytes (mono/stereo, arbitrary rate) into mono 16kHz PCM16."""
    import io

    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        ch = wf.getnchannels()
        sw = wf.getsampwidth()
        sr = wf.getframerate()
        if ch not in (1, 2) or not 8000 <= sr <= 192000 or wf.getnframes() > sr * MAX_CLIP_SECONDS:
            raise ValueError("Invalid or excessively long WAV")
        raw = wf.readframes(wf.getnframes())
    if sw != 2:
        raise ValueError(f"Unsupported WAV sample width: {sw * 8}-bit")
    arr = np.frombuffer(raw, dtype=np.int16).astype(np.float32)
    if ch > 1:
        arr = arr.reshape(-1, ch).mean(axis=1)
    if sr != SAMPLE_RATE:
        import soxr
        arr = soxr.resample(arr, sr, SAMPLE_RATE)
    arr = np.clip(arr, -32768.0, 32767.0).astype(np.int16)
    return arr.tobytes()


def decode_clip(raw: bytes, mime: str, rate: int = SAMPLE_RATE) -> bytes:
    """All callers receive mono 16 kHz PCM. Container metadata wins over the device rate."""
    mime = mime.split(";")[0].lower().strip()
    if not raw or len(raw) > 24 * 1024 * 1024:
        raise ValueError("Invalid recording length")
    if raw.startswith(b"RIFF") or mime in ("audio/wav", "audio/x-wav"):
        return wav_bytes_to_pcm16(raw)
    if mime in ("audio/pcm", "audio/pcm16"):
        if not 8000 <= rate <= 192000 or len(raw) % 2 or len(raw) > 2 * rate * MAX_CLIP_SECONDS:
            raise ValueError("Invalid PCM format")
        if rate == SAMPLE_RATE:
            return raw
        import soxr
        audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32)
        return np.clip(soxr.resample(audio, rate, SAMPLE_RATE), -32768, 32767).astype(np.int16).tobytes()
    # Android records AAC in an M4A container. Only accept in-memory audio containers.
    import av
    import io
    fmt = {"audio/mp4": "mov", "audio/m4a": "mov", "audio/x-m4a": "mov", "audio/aac": "aac",
           "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/ogg": "ogg", "audio/webm": "matroska"}.get(mime)
    if not fmt:
        raise ValueError("Unsupported voice recording")
    pcm = bytearray()
    resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
    with av.open(io.BytesIO(raw), format=fmt, options={"protocol_whitelist": "pipe"}) as container:
        for frame in container.decode(audio=0):
            for part in resampler.resample(frame):
                pcm.extend(part.to_ndarray().tobytes())
            if len(pcm) > 2 * SAMPLE_RATE * MAX_CLIP_SECONDS:
                raise ValueError("Voice clip exceeds 90 seconds")
        for part in resampler.resample(None):
            pcm.extend(part.to_ndarray().tobytes())
    return bytes(pcm)


def active_audio(pcm: bytes) -> bytes:
    """Exclude long pauses and mic silence from speaker features. Count audio, not wall time."""
    block = SAMPLE_RATE // 50
    data = np.frombuffer(pcm, dtype=np.int16)
    frames = data[:len(data) // block * block].reshape(-1, block)
    if not len(frames):
        return b""
    levels = frames.astype(np.float32).std(axis=1)
    threshold = max(45.0, float(np.percentile(levels, 95)) * 0.055)
    return frames[levels >= threshold].tobytes()


def enrollment_speech(pcm: bytes) -> bytes:
    """Keep speech from an enrollment clip. A loud microphone alone is not evidence of speech."""
    from importlib.resources import files
    from pipecat.audio.vad.silero import SileroOnnxModel

    # Silero maintains recurrent state. Never share it between recordings or with a live call.
    model = SileroOnnxModel(str(files("pipecat.audio.vad.data").joinpath("silero_vad.onnx")))
    samples = np.frombuffer(pcm, dtype=np.int16)
    width = 512  # 32 ms, mono 16 kHz
    frames = samples[:len(samples) // width * width].reshape(-1, width)
    speech = bytearray()
    start = None
    for index, frame in enumerate(frames):
        probability = float(model(frame.astype(np.float32) / 32768.0, SAMPLE_RATE).item())
        if probability >= 0.55:
            if start is None:
                start = index
        elif start is not None:
            # Ignore isolated transients. Keep short words and allow pauses between them.
            if index - start >= 5:
                speech.extend(frames[start:index].tobytes())
            start = None
    if start is not None and len(frames) - start >= 5:
        speech.extend(frames[start:].tobytes())
    return active_audio(bytes(speech))


def extract_fbank(pcm16_bytes: bytes, sample_rate: int = SAMPLE_RATE) -> np.ndarray | None:
    """Extract (T, 80) normalized log-mel fbank features from PCM16 mono audio."""
    if not pcm16_bytes or len(pcm16_bytes) < FRAME_LEN * 2:
        return None
    samples = np.frombuffer(pcm16_bytes, dtype=np.int16).astype(np.float32)
    if sample_rate != SAMPLE_RATE:
        import soxr
        samples = soxr.resample(samples, sample_rate, SAMPLE_RATE).astype(np.float32)
    if samples.size < FRAME_LEN + FRAME_SHIFT * 20:
        return None

    # Frame audio cleanly via strided view
    num_frames = 1 + (samples.size - FRAME_LEN) // FRAME_SHIFT
    if num_frames < MIN_SPEECH_FRAMES:
        return None
    stride = samples.strides[0]
    frames = np.lib.stride_tricks.as_strided(
        samples,
        shape=(num_frames, FRAME_LEN),
        strides=(stride * FRAME_SHIFT, stride),
    ).copy()

    # Keep voiced/active frames if utterance has long leading/trailing silence
    frame_rms = np.sqrt(np.mean(frames * frames, axis=1) + 1e-8)
    peak_rms = float(np.percentile(frame_rms, 92))
    if peak_rms > 60.0:
        active_mask = frame_rms >= max(peak_rms * 0.08, 35.0)
        frames = frames[active_mask]
    else:
        return None

    if frames.shape[0] < MIN_SPEECH_FRAMES:
        return None

    # Kaldi-style per-frame DC removal & preemphasis
    frames -= frames.mean(axis=1, keepdims=True)
    if PREEMPH > 0.0:
        prev = np.concatenate([frames[:, :1], frames[:, :-1]], axis=1)
        frames = frames - PREEMPH * prev

    frames *= _POVEY_WIN[None, :]
    spectrum = np.fft.rfft(frames, n=N_FFT, axis=1)
    power = (spectrum.real * spectrum.real + spectrum.imag * spectrum.imag).astype(np.float32)
    mel_energy = np.maximum(power @ _MEL_FBANK, 1e-6)
    feats = np.log(mel_energy).astype(np.float32)

    # WeSpeaker metadata: feature_normalize_type = "global-mean"
    feats -= feats.mean(axis=0, keepdims=True)
    return feats


class SpeakerIdentifier:
    """Thread-safe Owner Voiceprint enrollment and live verification engine."""

    def __init__(
        self,
        *,
        model_path: Path = DEFAULT_MODEL_PATH,
        profile_path: Path = DEFAULT_VOICEPRINT_PATH,
    ) -> None:
        self._model_path = Path(model_path)
        self._profile_path = Path(profile_path)
        self._lock = threading.RLock()
        self._session: Any = None
        self._load_error: str | None = None
        self._profile_mtime: float = 0.0
        self._data: dict[str, Any] = self._load_profile()

    def set_profile_path(self, path: str | Path) -> None:
        p = Path(path)
        with self._lock:
            if p != self._profile_path:
                self._profile_path = p
                self._profile_mtime = 0.0
                self._data = self._load_profile()

    def _default_data(self) -> dict[str, Any]:
        return {
            "enabled": False,
            "threshold": 0.44,
            "sensitivity": "balanced",
            "samples": [],
            "centroid": None,
            "updated_at": 0.0,
        }

    def _maybe_reload(self) -> None:
        """Reload voiceprint cleanly if modified externally (e.g. instant Settings toggle)."""
        try:
            st_mtime = self._profile_path.stat().st_mtime if self._profile_path.exists() else 0.0
            if abs(st_mtime - self._profile_mtime) > 1e-6:
                self._data = self._load_profile()
        except OSError:
            pass

    def _load_profile(self) -> dict[str, Any]:
        try:
            if self._profile_path.exists():
                self._profile_mtime = self._profile_path.stat().st_mtime
                raw = json.loads(self._profile_path.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    base = self._default_data()
                    base.update(raw)
                    # Auto-tune legacy defaults
                    if base.get("sensitivity") == "balanced" and float(base.get("threshold") or 0) in (0.56, 0.46):
                        base["threshold"] = 0.44
                    if base.get("enabled") and not base.get("centroid"):
                        raise ValueError("Missing owner profile")
                    return base
                raise ValueError("Invalid owner profile")
            self._profile_mtime = 0.0
        except Exception as error:  # noqa: BLE001
            logger.warning(f"SpeakerID: failed reading voiceprint ({error})")
            return {**self._default_data(), "enabled": True, "profileError": True}
        return self._default_data()

    def _save_profile(self) -> None:
        self._profile_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._profile_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self._data, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, self._profile_path)
        try:
            self._profile_mtime = self._profile_path.stat().st_mtime
        except OSError:
            pass

    def _ensure_session(self) -> Any:
        with self._lock:
            if self._session is not None:
                return self._session
            if self._load_error is not None:
                return None
            try:
                if not self._model_path.exists():
                    self._load_error = f"Missing model: {self._model_path}"
                    logger.warning(f"SpeakerID: {self._load_error}")
                    return None
                import onnxruntime as ort

                opts = ort.SessionOptions()
                opts.inter_op_num_threads = 1
                opts.intra_op_num_threads = 2
                self._session = ort.InferenceSession(
                    str(self._model_path),
                    sess_options=opts,
                    providers=["CPUExecutionProvider"],
                )
                logger.info(f"SpeakerID: loaded ONNX model ({self._model_path.name})")
                return self._session
            except Exception as error:  # noqa: BLE001
                self._load_error = str(error)
                logger.warning(f"SpeakerID: ONNX init failed ({error})")
                return None

    def compute_embedding(self, pcm16_bytes: bytes, sample_rate: int = SAMPLE_RATE) -> np.ndarray | None:
        feats = extract_fbank(pcm16_bytes, sample_rate=sample_rate)
        if feats is None:
            return None
        sess = self._ensure_session()
        if sess is None:
            return None
        inp_name = sess.get_inputs()[0].name
        emb = sess.run(None, {inp_name: feats[None, :, :]})[0][0]
        emb = np.asarray(emb, dtype=np.float32).reshape(-1)
        norm = float(np.linalg.norm(emb))
        if norm < 1e-8 or not np.isfinite(norm):
            return None
        return emb / norm

    def is_enrolled(self) -> bool:
        with self._lock:
            self._maybe_reload()
            return isinstance(self._data.get("centroid"), list) and len(self._data["centroid"]) > 0

    def is_enforced(self) -> bool:
        with self._lock:
            self._maybe_reload()
            return bool(self._data.get("enabled"))

    def status(self) -> dict[str, Any]:
        with self._lock:
            self._maybe_reload()
            samples = self._data.get("samples") or []
            return {
                "ok": True,
                "modelReady": self._model_path.exists(),
                "profileError": bool(self._data.get("profileError")),
                "enabled": bool(self._data.get("enabled")),
                "enrolled": bool(self._data.get("centroid")),
                "sampleCount": len(samples),
                "threshold": float(self._data.get("threshold") or 0.44),
                "sensitivity": str(self._data.get("sensitivity") or "balanced"),
                "updatedAt": float(self._data.get("updated_at") or 0.0),
                "profilePath": str(self._profile_path),
            }

    def configure(self, *, enabled: bool | None = None, sensitivity: str | None = None) -> dict[str, Any]:
        thresh_map = {"relaxed": 0.36, "balanced": 0.44, "strict": 0.55}
        with self._lock:
            self._maybe_reload()
            original = self._data.copy()
            if enabled is not None:
                if enabled and not self._data.get("centroid"):
                    return {"ok": False, "error": "Record your owner voice before enabling Owner Voice ID."}
                self._data["enabled"] = bool(enabled)
            if sensitivity is not None:
                s = str(sensitivity).strip().lower()
                if s in thresh_map:
                    self._data["sensitivity"] = s
                    self._data["threshold"] = thresh_map[s]
            try:
                self._save_profile()
            except OSError:
                self._data = original
                raise
            return self.status()

    def clear(self) -> dict[str, Any]:
        with self._lock:
            original = self._data
            self._data = self._default_data()
            try:
                self._save_profile()
            except OSError:
                self._data = original
                raise
            return self.status()

    def enroll(self, pcm16_bytes: bytes, *, sample_rate: int = SAMPLE_RATE, replace: bool = False, source: str = "ui") -> dict[str, Any]:
        dur = pcm16_duration_secs(pcm16_bytes, sample_rate)
        if dur < 1.2:
            return {
                "ok": False,
                "error": "Awaaz ka sample chhota hai. Kripya kam se kam 2-3 second tak saaf aur poora sentence bolein.",
            }
        if sample_rate != SAMPLE_RATE:
            import soxr
            arr = np.frombuffer(pcm16_bytes, dtype=np.int16).astype(np.float32)
            arr = soxr.resample(arr, sample_rate, SAMPLE_RATE)
            pcm16_bytes = np.clip(arr, -32768.0, 32767.0).astype(np.int16).tobytes()
            dur = pcm16_duration_secs(pcm16_bytes, SAMPLE_RATE)

        if dur > MAX_CLIP_SECONDS:
            return {"ok": False, "error": "Recording too long."}
        with self._lock:
            self._maybe_reload()
            initial_profile = self._data.copy()
        live = source == "voice_assistant"
        existing = bool(initial_profile.get("centroid") or initial_profile.get("samples"))
        if live and (initial_profile.get("profileError") or (existing and not initial_profile.get("enabled"))):
            return {"ok": False, "error": "Owner Voice ID is off or unavailable. Use Desktop Settings to manage the saved profile."}
        try:
            pcm16_bytes = enrollment_speech(pcm16_bytes)
        except Exception as error:
            logger.warning(f"SpeakerID: speech detection unavailable ({type(error).__name__})")
            return {"ok": False, "error": "Could not check speech. Voice profile unchanged. Please try again."}
        active = pcm16_duration_secs(pcm16_bytes)
        minimum = 4.0 if existing and not replace else 8.0
        if active < minimum:
            return {
                "ok": False,
                "error": f"Only {active:.1f}s of speech detected. Speak clearly for at least {minimum:.0f}s. Previous samples kept.",
            }
        # Distribute bounded, sample-aligned windows across the recording, including its end.
        new_embeddings: list[np.ndarray] = []
        limit = 3 if minimum == 4.0 else 6
        count = min(limit, max(1, int(active / 4)))
        width = min(len(pcm16_bytes) // 2, 6 * SAMPLE_RATE)
        for start in np.linspace(0, len(pcm16_bytes) // 2 - width, count, dtype=int):
            emb = self.compute_embedding(pcm16_bytes[2 * start : 2 * (start + width)])
            if emb is not None:
                new_embeddings.append(emb)
        if not new_embeddings:
            return {
                "ok": False,
                "error": "Voice clip too short or quiet. Please speak clearly for at least 2 seconds.",
            }
        with self._lock:
            self._maybe_reload()
            if self._data != initial_profile:
                return {"ok": False, "error": "Voice settings changed during recording. Please try again."}
            if live and existing:
                # Check this recording against the original profile even when replacing it.
                # Neither a cached caller flag nor a disabled check can authorize a write.
                threshold = float(initial_profile.get("threshold") or 0.44)
                centroid = initial_profile.get("centroid")
                prior = initial_profile.get("samples") or []
                if not centroid or not all(self._match_score(emb, centroid, prior) >= threshold for emb in new_embeddings):
                    return {"ok": False, "error": "Owner voice did not match. Saved voice profile unchanged."}
            samples: list[list[float]] = [] if replace else list(self._data.get("samples") or [])
            if samples and max(float(np.max(np.asarray(samples) @ emb)) for emb in new_embeddings) < 0.36:
                return {"ok": False, "error": "New sample did not match. Try again closer to the microphone."}
            for emb in new_embeddings:
                samples.append([round(float(v), 6) for v in emb.tolist()])
            if len(samples) > MAX_SAMPLES:
                samples = samples[-MAX_SAMPLES:]
            mat = np.asarray(samples, dtype=np.float32)
            centroid = mat.mean(axis=0)
            norm = float(np.linalg.norm(centroid))
            if norm > 1e-8:
                centroid = centroid / norm
            original = self._data.copy()
            self._data.pop("profileError", None)
            self._data["samples"] = samples
            self._data["centroid"] = [round(float(v), 6) for v in centroid.tolist()]
            self._data["enabled"] = True
            self._data["updated_at"] = time.time()
            try:
                self._save_profile()
            except OSError:
                self._data = original
                raise
            logger.info(f"SpeakerID: enrolled +{len(new_embeddings)} owner voice embedding(s) (total={len(samples)}) via {source}")
            return {**self.status(), "durationSeconds": round(dur, 1), "activeSeconds": round(active, 1)}

    def enroll_authorized_live(
        self,
        pcm16_bytes: bytes,
        *,
        sample_rate: int = SAMPLE_RATE,
        replace: bool = False,
        caller_verified: bool = False,
    ) -> dict[str, Any]:
        """Keep caller_verified for compatibility. Only the submitted speech can authorize changes."""
        return self.enroll(pcm16_bytes, sample_rate=sample_rate, replace=replace, source="voice_assistant")

    def verify(self, pcm16_bytes: bytes, *, sample_rate: int = SAMPLE_RATE) -> tuple[bool, float, str]:
        """Return (is_owner, score, reason)."""
        with self._lock:
            self._maybe_reload()
            enabled = bool(self._data.get("enabled"))
            centroid_raw = self._data.get("centroid")
            samples_raw = self._data.get("samples") or []
            threshold = float(self._data.get("threshold") or 0.44)

        if not enabled:
            return True, 1.0, "not_enforced"
        if not centroid_raw:
            return False, 0.0, "profile_error"

        if sample_rate != SAMPLE_RATE:
            pcm16_bytes = decode_clip(pcm16_bytes, "audio/pcm", sample_rate)
        pcm16_bytes = active_audio(pcm16_bytes)
        if pcm16_duration_secs(pcm16_bytes) < 0.46:
            return False, 0.0, "too_short"
        emb = self.compute_embedding(pcm16_bytes)
        if emb is None:
            return False, 0.0, "model_error" if self._load_error else "too_short"

        score = self._match_score(emb, centroid_raw, samples_raw)
        ok = score >= threshold
        return ok, score, "match" if ok else "mismatch"

    @staticmethod
    def _match_score(emb: np.ndarray, centroid_raw: list, samples_raw: list) -> float:
        centroid = np.asarray(centroid_raw, dtype=np.float32)
        sim_centroid = float(np.dot(emb, centroid))
        best_sample = sim_centroid
        if samples_raw:
            mat = np.asarray(samples_raw, dtype=np.float32)
            sims = mat @ emb
            best_sample = float(np.max(sims))

        # Blend centroid stability + nearest enrollment sample
        return 0.68 * sim_centroid + 0.32 * best_sample


_global_speaker_id: SpeakerIdentifier | None = None
_global_lock = threading.Lock()


def get_speaker_id() -> SpeakerIdentifier:
    global _global_speaker_id
    with _global_lock:
        if _global_speaker_id is None:
            _global_speaker_id = SpeakerIdentifier()
        return _global_speaker_id
