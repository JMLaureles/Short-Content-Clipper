# V2.1 Implementation Progress

Updated: 2027-01-02

## Phase 0 — Safety and test harness

### 0.1 — Done

- Added `storage/assets/*` to `.gitignore`.
- Verified tracked `storage/` files are placeholders only; project asset media is not tracked and remains on disk.
- Real SQLite backup location: `C:\Users\Asus\Desktop\Coding Projects\v2-full-implementation-backups\2027-01-02\content_clipper.db`
- Backup integrity check: `ok`; SQLite `user_version`: `6`.

### 0.2 — Done

- Added `.github/copilot-instructions.md` with authoritative documents, safety, and validation commands.

### 0.3 — Not Started
- **Status:** Done
- Added Playwright with a temporary storage/database web server, an FFmpeg-generated seeded video, and a seeded project browser test.
- Test result: `npm run test:e2e` — 1 passed.

## Phase D — Fix, then finish

- D1 through D11: Not Started.

### D1 — Done
- **Status:** Done
- Added `POST /api/projects/{id}/timeline/restore`.
- Added one-SQLite-transaction restore that validates clips, caption cues, and placements before mutation, preserves IDs/tracks/enabled state, skips placements whose assets are missing, and reports them.
- Replaced the frontend restore call sequence with the atomic endpoint.
- Failing test first confirmed; implementation tests pass for rejection, missing assets, and swapped overlay times.
- Validation: frontend unit tests 22 passed; frontend build passed; backend suite 49 passed; Playwright seeded timeline test 1 passed; `git diff --check` passed.

### D2 — Done

- AI proposal Apply and Undo now ask for confirmation that existing editor undo history will be cleared.
- Asset deletion now confirms that its placements and old snapshots will invalidate history.
- Added `resetEditorHistory`, clearing past, future, pending edits, and stale snapshots after confirmed destructive/structural actions.
- Validation: frontend unit tests 23 passed; frontend build passed; backend suite 49 passed; Playwright 1 passed; `git diff --check` passed.

### D3 — Done

- Added canonical snapshot equality that ignores `updated_at`, `export_path`, and `export_url`.
- Added clip-patch no-op detection so clicking or pointer-up with unchanged bounds does not start undo history or save a clip.
- Added a Playwright assertion that clicking the active seed clip leaves Undo and Redo disabled.
- Validation: frontend unit tests 24 passed; frontend build passed; backend suite 49 passed; Playwright 2 passed; `git diff --check` passed.

### D4 — Done

- Right-click context menus now preserve a non-empty existing selection; empty selections select the target object.
- Left-button pointer handlers are guarded across timeline and canvas objects.
- Ctrl+D now duplicates through a temporary clipboard payload and restores the previous clipboard.
- Placement paste/duplicate chooses the next free same-type track and restores the placement enabled state.
- Validation: frontend unit tests 26 passed; frontend build passed; backend suite 49 passed; Playwright 3 passed; `git diff --check` passed.

### D5 — Done

- Added `useEditorShortcuts` and moved global editor key handling behind it.
- Added `useEditorHistory` for history state/sequence/reset, `useEditorClipboard` for clipboard payload ownership, and `useEditorCommands` for toolbar/menu/key command dispatch.

### D6 — Done

- Added Space playback toggle, with key repeat, text fields, focused buttons, and modal guards.
- Ctrl+C preserves normal browser copy when text is selected.
- Editor shortcuts are disabled while output/export modals are open.
- Split and Cut now use distinct toolbar icons.
- Validation: frontend unit tests 26 passed; frontend build passed; backend suite 49 passed; Playwright 3 passed; `git diff --check` passed.

### D7 — Done

- Placement bars support timeline move and left/right trim, update one placement API request at pointer-up, and surface overlap/API errors.
- Browser drag test passed for the seeded footage placement.

### D8 — Implemented, needs manual check

- Added object-type-aware context actions for clip split/trim, caption edit, hook edit, placement fit/layer order, copy/cut/paste/duplicate/delete.
- Clip mute and caption merge/split menus remain not implemented; the existing caption editing tab is the supported path.

### D9 — Done

- Added persisted placement `z_index`, migration column, API/update/restore support, and preview/export ascending z-index sorting.
- Backend z-index persistence test passes.

### D10 — Done

- Seeded browser footage asset is visible in the Asset tab with filename and footage metadata.

### D11 — Implemented, needs manual check

- Automated browser suite passes 5 tests covering timeline opening, no-op clip click, duplicate, placement drag, and asset metadata.
- Reload persistence, every shortcut/menu, and forced API-failure matrix still require broader manual or Playwright coverage.
- Validation: frontend unit 26 passed; frontend build passed; backend 50 passed; Playwright 5 passed; `git diff --check` passed.

### Phase E

#### E1 — Done

- Added `supports_images()` to detector interface with conservative default false.
- Ollama checks `/api/show` capabilities and only accepts explicit `"vision"` capability.
- Gemini verifies model metadata and fails honestly on unavailable metadata or unsupported image input.
- Test: Ollama capability parser passes 5 highlight parser tests.

#### E2 — Done

- Added `backend/app/services/frames.py` with timestamped interval sampling, FFmpeg JPEG extraction, hard frame count cap, source/settings cache key, and cached SHA-256 validation.
- Generated-video test passes: 3 frames, timestamps, JPEG signature, and cache reuse.

#### E3 — Done

- Added project `analysis_mode` (`transcript`, `visual`, `combined`) and frame interval/max-count settings with idempotent SQLite columns.
- Added API `PATCH /api/projects/{id}/analysis-settings` and editor output/settings controls.
- API test passes for persisted combined/interval/frame-limit settings.

#### E4–E7 — Not Started

- Visual observation storage/provider image inputs, visual/combined pipeline behavior, chunked combined context, and reproducibility metadata remain the next Phase E work.
