from fastapi.testclient import TestClient

from app import db
from app.main import app


client = TestClient(app)


def test_health_and_templates():
    db.init_db()
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}

    tpl = client.get("/api/templates")
    assert tpl.status_code == 200
    assert len(tpl.json()) == 6


def test_clip_crud_flow():
    db.init_db()
    pid = "test_proj_crud"
    db.create_project(
        {
            "id": pid,
            "title": "CRUD Test Project",
            "source_type": "upload",
            "video_path": None,
            "duration": 90.0,
            "prompt": "Test prompt",
        }
    )
    try:
        add = client.post(
            f"/api/projects/{pid}/clips",
            json={"title": "Layer A", "start_time": 5.0, "end_time": 35.0},
        )
        assert add.status_code == 200
        clip_id = add.json()["id"]

        patch = client.patch(
            f"/api/clips/{clip_id}",
            json={
                "start_time": 8.0,
                "end_time": 38.0,
                "caption_template_id": "neon_punch",
                "caption_overrides": {"word_texts": {"0": "Yo"}, "hidden_word_ids": []},
            },
        )
        assert patch.status_code == 200
        body = patch.json()
        assert body["start_time"] == 8.0
        assert body["caption_template_id"] == "neon_punch"
        assert body["caption_overrides"]["word_texts"]["0"] == "Yo"

        detail = client.get(f"/api/projects/{pid}")
        assert detail.status_code == 200
        assert len(detail.json()["clips"]) == 1

        rm = client.delete(f"/api/clips/{clip_id}")
        assert rm.status_code == 200
    finally:
        db.delete_project(pid)
