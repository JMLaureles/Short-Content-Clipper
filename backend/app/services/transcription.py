from __future__ import annotations

import gc
import subprocess
import wave
from pathlib import Path
from typing import Callable

import numpy as np

from ..config import resolve_ffmpeg, settings
from ..models import TranscriptData, TranscriptSegment, WordToken


def load_wav_float32(audio_path: Path) -> np.ndarray:
    """Load a 16 kHz mono 16-bit PCM WAV into a float32 array, bypassing PyAV."""
    with wave.open(str(audio_path), "rb") as wf:
        if wf.getnchannels() != 1 or wf.getsampwidth() != 2:
            raise RuntimeError(
                f"Expected mono 16-bit WAV, got {wf.getnchannels()}ch {wf.getsampwidth() * 8}-bit."
            )
        raw = wf.readframes(wf.getnframes())
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0


def extract_audio_wav(video_path: Path, project_id: str) -> Path:
    ffmpeg = resolve_ffmpeg()
    if not ffmpeg:
        raise RuntimeError(
            "FFmpeg was not found. Please install FFmpeg (e.g. `winget install Gyan.FFmpeg`)."
        )
    audio_path = settings.audio_dir / f"{project_id}.wav"
    cmd = [
        ffmpeg,
        "-y",
        "-i",
        str(video_path),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-acodec",
        "pcm_s16le",
        str(audio_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg audio extraction failed: {proc.stderr.strip()}")
    return audio_path


def detect_cuda_devices() -> int:
    try:
        import ctranslate2

        return int(ctranslate2.get_cuda_device_count())
    except Exception:
        return 0


def _pick_device_and_compute() -> tuple[str, str]:
    dev = settings.whisper_device.lower()
    comp = settings.whisper_compute_type.lower()

    if dev == "auto":
        cuda_count = detect_cuda_devices()
        dev = "cuda" if cuda_count > 0 else "cpu"

    if comp == "auto":
        comp = "int8_float16" if dev == "cuda" else "int8"
    return dev, comp


def transcribe_audio(
    audio_path: Path,
    project_id: str,
    total_duration: float,
    on_progress: Callable[[float, str], None] | None = None,
    language: str | None = None,
) -> TranscriptData:
    from faster_whisper import WhisperModel

    device, compute_type = _pick_device_and_compute()
    model_name = settings.whisper_model

    audio_array = load_wav_float32(audio_path)

    def _run_with(dev: str, comp: str, fallback_note: str = "") -> TranscriptData:
        if on_progress:
            prefix = f"{fallback_note} · " if fallback_note else ""
            on_progress(2.0, f"{prefix}Loading Whisper '{model_name}' on {dev} ({comp})...")
        model = WhisperModel(model_name, device=dev, compute_type=comp)
        try:
            segments_iter, info = model.transcribe(
                audio_array,
                beam_size=5,
                vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 500},
                word_timestamps=True,
                language=language,
            )

            words: list[WordToken] = []
            segments: list[TranscriptSegment] = []
            full_parts: list[str] = []
            word_id = 0
            seg_id = 0

            for seg in segments_iter:
                seg_text = (seg.text or "").strip()
                if not seg_text:
                    continue
                segments.append(
                    TranscriptSegment(
                        id=seg_id,
                        start=round(float(seg.start), 3),
                        end=round(float(seg.end), 3),
                        text=seg_text,
                    )
                )
                seg_id += 1
                full_parts.append(seg_text)

                if seg.words:
                    for w in seg.words:
                        wt = (w.word or "").strip()
                        if not wt:
                            continue
                        words.append(
                            WordToken(
                                id=word_id,
                                start=round(float(w.start), 3),
                                end=round(max(float(w.end), float(w.start) + 0.04), 3),
                                text=wt,
                            )
                        )
                        word_id += 1
                else:
                    # Fallback if word timestamps are missing on a segment
                    tokens = seg_text.split()
                    dur = max(0.1, float(seg.end) - float(seg.start))
                    step = dur / max(1, len(tokens))
                    for i, tok in enumerate(tokens):
                        ws = float(seg.start) + i * step
                        words.append(
                            WordToken(
                                id=word_id,
                                start=round(ws, 3),
                                end=round(ws + step, 3),
                                text=tok,
                            )
                        )
                        word_id += 1

                if on_progress and total_duration > 0:
                    pct = min(98.0, (float(seg.end) / total_duration) * 100.0)
                    on_progress(
                        pct,
                        f"Transcribing on {dev.upper()}... {pct:.0f}% ({seg.end:.0f}s / {total_duration:.0f}s)",
                    )

            return TranscriptData(
                project_id=project_id,
                language=getattr(info, "language", "en") or "en",
                full_text=" ".join(full_parts),
                words=words,
                segments=segments,
            )
        finally:
            # Always release Whisper from VRAM before running Ollama
            del model
            gc.collect()
            try:
                import torch

                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
            except Exception:
                pass

    try:
        return _run_with(device, compute_type)
    except Exception as exc:
        if device == "cuda":
            return _run_with("cpu", "int8", fallback_note=f"CUDA fallback ({exc.__class__.__name__})")
        raise
