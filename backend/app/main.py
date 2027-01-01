from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager

from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import db
from .api import assets, clips, exports, jobs, projects, settings as settings_api
from .config import ROOT_DIR, settings
from .services.events import event_bus


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings.ensure_dirs()
    db.init_db()
    event_bus.bind_loop(asyncio.get_running_loop())
    yield


app = FastAPI(
    title="Content Clipper API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(projects.router)
app.include_router(assets.router)
app.include_router(jobs.router)
app.include_router(clips.router)
app.include_router(exports.router)
app.include_router(settings_api.router)


@app.get("/api/health")
async def health() -> dict:
    return {"status": "ok"}


# Serve built React frontend directly so Electron loads a single self-contained app window
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"
if (FRONTEND_DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIST / "assets")), name="assets")


@app.get("/{full_path:path}")
async def serve_spa(full_path: str):
    if full_path.startswith("api/"):
        from fastapi import HTTPException

        raise HTTPException(status_code=404, detail="Not found")
    candidate = (FRONTEND_DIST / full_path).resolve()
    if (
        full_path
        and FRONTEND_DIST.is_dir()
        and candidate.is_file()
        and FRONTEND_DIST.resolve() in candidate.parents
    ):
        return FileResponse(str(candidate))
    index_file = FRONTEND_DIST / "index.html"
    if index_file.is_file():
        return FileResponse(str(index_file))
    return {"status": "ok", "note": "Frontend dist not built yet."}
