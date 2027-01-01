from __future__ import annotations

import sys
from types import SimpleNamespace

from app.services import transcription


def test_transcribe_audio_passes_explicit_language(monkeypatch, tmp_path):
    observed = {}

    class WhisperStub:
        def __init__(self, model_name, device, compute_type):
            observed["device"] = device

        def transcribe(self, audio, **kwargs):
            observed["language"] = kwargs["language"]
            return iter(()), SimpleNamespace(language="ja")

    monkeypatch.setitem(sys.modules, "faster_whisper", SimpleNamespace(WhisperModel=WhisperStub))
    monkeypatch.setattr(transcription, "load_wav_float32", lambda _path: object())
    monkeypatch.setattr(transcription, "_pick_device_and_compute", lambda: ("cpu", "int8"))

    result = transcription.transcribe_audio(
        tmp_path / "fake.wav", "project", 10.0, language="ja"
    )

    assert observed == {"device": "cpu", "language": "ja"}
    assert result.language == "ja"
    assert result.words == []
