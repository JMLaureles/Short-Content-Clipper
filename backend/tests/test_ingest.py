from __future__ import annotations

import sys
from types import SimpleNamespace

import pytest

from app.services import ingest


def test_youtube_download_error_includes_recovery_guidance_and_leaves_no_files(
    monkeypatch,
):
    class DownloadError(Exception):
        pass

    class YoutubeDL:
        def __init__(self, _options):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def extract_info(self, _url, download):
            assert download
            raise DownloadError("This video is unavailable")

    monkeypatch.setitem(
        sys.modules,
        "yt_dlp",
        SimpleNamespace(
            YoutubeDL=YoutubeDL,
            utils=SimpleNamespace(DownloadError=DownloadError),
        ),
    )
    monkeypatch.setattr(ingest, "resolve_ffmpeg", lambda: None)

    with pytest.raises(RuntimeError, match="This video is unavailable") as exc_info:
        ingest.download_youtube_video("https://youtube.invalid/watch?v=test", "project")

    message = str(exc_info.value)
    assert "publicly accessible" in message
    assert "age-restricted" in message
    assert "upload an authorized local copy" in message
    assert list(ingest.settings.uploads_dir.iterdir()) == []
