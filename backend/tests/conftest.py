from __future__ import annotations

import pytest

from app import config


@pytest.fixture(autouse=True)
def isolate_storage(tmp_path, monkeypatch):
    storage_dir = tmp_path / "storage"
    monkeypatch.setattr(config, "STORAGE_DIR", storage_dir)
    config.settings.ensure_dirs()
