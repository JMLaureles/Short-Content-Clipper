# Content Clipper — Local-First AI Shorts Desktop App

A native Windows desktop app (**Electron** + embedded **Python FastAPI** backend) that turns long-form videos (local uploads or YouTube links) into engaging **9:16 vertical `.MP4` shorts** with word-by-word captions, multi-clip layers, a draggable work-area bar, and pluggable AI highlight detection (**local Ollama** or **Google Gemini API**).

## Features
- **Native Desktop Window:** Launches directly as a standalone Windows app (no browser tab or separate PowerShell window) and automatically starts/stops the local Python AI engine in the background.
- **Upload or YouTube URL:** Drop MP4/MOV/MKV/WEBM files or paste a YouTube link (`yt-dlp`).
- **Custom Prompting:** Pre-filled with your short-form clipping prompt. Choose **Multiple Clips (Layers)** or **Single Short**.
- **Pluggable AI Providers:**
  - **Ollama (local, default):** Runs `qwen3.5:4b` (offline & private, sized for 6 GB VRAM with sequential GPU unloading after Whisper).
  - **Gemini API (optional free tier):** Add `GEMINI_API_KEY` in Settings or `backend/.env` to switch to Gemini Flash.
- **Word-by-Word Transcription:** `faster-whisper` (`small`) with CUDA auto-detection and automatic CPU fallback.
- **Editing Studio:**
  - Ranked **multi-clip layers** across a shared timeline.
  - Draggable **work-area bar** handles, numeric IN/OUT fields, and `±0.5s` nudge buttons.
  - **Captions Tab:** 6 styled caption templates (`Hormozi Pop`, `Karaoke Glow`, `Clean Minimal`, `Neon Punch`, `Editorial`, `Word-by-Word`) + inline word-by-word caption rewriter.
  - **Framing & Hook Tab:** `Fill & Crop` (with horizontal pan) or `Blur Fit`, editable opening hook text overlay, and optional **Auto-Trim Pauses** jump-cut toggle.
- **9:16 MP4 Export:** Renders `1080×1920` H.264/AAC `.MP4` with burned-in `.ass` word-by-word captions and hook overlay, with native Explorer folder integration.

## Quick Start (Desktop App)

```powershell
.\start.ps1
```

Or directly inside `desktop/`:
```powershell
cd desktop
npm start
```

## Manual Setup

### 1. Backend
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
# Optional for CUDA Whisper acceleration:
# .\.venv\Scripts\pip install nvidia-cublas-cu12 nvidia-cudnn-cu12
copy .env.example .env
```

### 2. Frontend UI build
```powershell
cd frontend
npm install
npm run build
```

### 3. Desktop Shell
```powershell
cd desktop
npm install
npm start
```

### Running Tests
```powershell
cd backend
.\.venv\Scripts\python -m pytest -v
```
