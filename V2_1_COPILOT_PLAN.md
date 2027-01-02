# Content Clipper v2.1: Copilot Autonomous Plan (Phases D–G)

Reviewed at commit `05ef696` ("v2.1D Attempt 2") on `v2/full-implementation`. Findings come from reading code; nothing was run.

## Kickoff prompt (paste into Copilot agent mode)

```text
Read V2_1_COPILOT_PLAN.md, V2_1_ROADMAP.md, V2_ROADMAP.md, V2_1_PROGRESS.md and V2_ARCHITECTURE.md.
V2_1_ROADMAP.md defines the requirements for Phases D-G; the plan defines task order.
First follow "Resuming after an interruption". Then execute the remaining tasks in order.
Follow the Operating rules exactly. Continue without asking me unless a Stop condition applies.
```

## Operating rules

1. Start each session with `git status`, `git branch --show-current` and `git log -5 --oneline`. Stay on `v2/full-implementation`.
2. One task, one commit: `v2.1 <ID>: <summary>`. **Never push.** This local-commit permission overrides the roadmap's "no commit" rule.
3. Stage files by name. Never use `git add .`. Never commit `storage/` content, `.env` or media.
4. No reset, force, `git clean`, or deleting user projects or media. Before the first schema change, copy `storage/*.db*` to a dated backup folder outside the repo.
5. Write a failing test first for each bug. Add new frontend test files to the `test` script in `frontend/package.json`, which lists files one by one.
6. Before each commit: `npm test` and `npm run build` in `frontend/`, the backend `pytest` suite in `backend/`, and `git diff --check`. All must pass.
7. After each task, record in `V2_1_PROGRESS.md`: ID, what changed, actual test results, and anything unverified.
8. A UI task is "done" only with a passing browser test. Otherwise mark it "implemented, needs manual check" and continue.
9. Tests use a temporary database and storage folder, never the real ones.

**Stop and report if:** a migration could lose data, the same test still fails after three different fixes, a task needs a paid API call or a model download, or the code contradicts this plan in a way that changes the design.

## Resuming after an interruption

Work can stop at any point (quota, crash, closed window).

1. When starting a task, first write `<ID>: IN PROGRESS` in `V2_1_PROGRESS.md`, with the steps planned. Update it after each step.
2. On large tasks, commit each step that passes all checks: `v2.1 <ID> (part 1): <summary>`. This is the exception to one commit per task.
3. On resume, run `git status` and `git diff`. If a task is IN PROGRESS, treat uncommitted changes as its partial work: review them, run the tests, and finish that task. Never discard them.
4. If uncommitted changes don't match the IN PROGRESS task, stop and ask.
5. Skip tasks marked done or "implemented, needs manual check".

## Phase 0: Safety and test harness

**0.1 Ignore media.** Add `storage/assets/*` to `.gitignore` and untrack what is there with `git rm --cached` (files stay on disk).
*Done when:* `git ls-files storage` lists only placeholders. History is not rewritten.

**0.2 Copilot instructions.** Create `.github/copilot-instructions.md` with the rules above, the run and test commands, and which documents are authoritative.

**0.3 Browser tests.** Add Playwright. Its config starts backend and frontend itself, with temporary storage and a small generated test video (FFmpeg `testsrc` plus a tone).
*Done when:* one test opens a seeded project and sees the timeline. Earlier manual checks failed because the frontend server wasn't running, so the harness must start it.

## Phase D: Fix, then finish

### Confirmed by reading the code

| ID | Problem | Cause |
|---|---|---|
| B1 | Undo after applying an AI proposal can delete the proposed clips | History holds full snapshots and is not updated by proposal actions |
| B2 | Deleting a library asset can make undo fail repeatedly, after partly restoring | Old snapshots still reference the asset; restore is many separate calls |
| B3 | Undo or paste loses an overlay's track; paste also re-enables hidden overlays | `track_id: 0` is hardcoded and `enabled` is not carried |
| B4 | Clicking the active clip adds an empty undo step and clears redo | Pointer-up always saves, and the server's new `updated_at` counts as a change |
| B5 | Right-click drops a multi-selection on clips, captions and overlays | Pointer-down reselects on any mouse button |
| B6 | Ctrl+D overwrites the clipboard | Duplicate is built on copy |
| B7 | Space does not play or pause | Not implemented |
| B8 | Overlays cannot be moved or trimmed on the timeline | Placement bars only select and seek |
| B9 | Split and Cut use the same scissors icon | Both use `Scissors` |

### Tasks

**D1 Atomic restore (B1, B2, B3).** Add `POST /api/projects/{id}/timeline/restore` taking clips, caption cues and placements. In `db.py`, apply it in one SQLite transaction, keeping IDs, tracks and enabled state. Validate everything first; skip placements whose asset is gone and report them. Replace the call sequence in `restoreSnapshot` (`EditorPage.tsx`).
*Tests:* restore is all-or-nothing; swapped overlay times restore without false overlap errors; IDs and tracks survive.

**D2 History boundaries (B1, B2).** Applying or undoing an AI proposal, and deleting an asset, reset editor history after a confirmation that says so.
*Tests:* after each, Undo cannot restore stale state.

**D3 No-op edits (B4).** Skip saving when a drag changes nothing, and ignore `updated_at`, `export_path` and `export_url` when comparing snapshots.
*Tests:* click without moving leaves undo and redo unchanged.

**D4 Selection and clipboard (B3, B5, B6).** Only the left button starts drags or reselects. Right-click keeps an existing selection. Shift-click toggles. Duplicate uses a temporary payload. Paste and duplicate keep track (next free one if occupied) and enabled state.

**D5 Extract the command layer.** Before adding more commands, move history, clipboard, commands and shortcuts out of `EditorPage.tsx` into hooks (`useEditorHistory`, `useEditorCommands`, `useEditorShortcuts`). No behavior change.
*Done when:* existing tests pass and toolbar, menu and keys call the same functions.

**D6 Shortcuts and icons (B7, B9).** Add Space (ignored in text fields, on focused buttons and on key repeat). Disable editor shortcuts while a modal is open. Let Ctrl+C copy highlighted page text normally. Give Split its own icon.

**D7 Overlay timeline editing (B8).** Move and trim placement bars, including between tracks of the same type, as one undo step per drag. Reject overlaps visibly. Keep `asset_start_time` correct when trimming the left edge.

**D8 Remaining context menus.** Build menus per object type from one table:
- Video clip: split, duplicate, delete, trim to playhead, mute (add a clip `muted` field honored by preview and export).
- Caption: edit, split, merge with next, delete.
- Image or footage: duplicate, delete, fit to canvas, bring forward, send backward.
- Hook text: edit, duplicate, delete. Forward and backward apply only if D9 covers hooks.
- Empty timeline: paste, select all, add track.

**D9 Layer order.** Add `z_index` to placements; preview and export sort by it. Captions and hook stay on top.

**D10 Asset browser check.** Confirm video thumbnails, duration, file type, fallback icons and drop feedback against roadmap D.1 and D.2. Fix only what is missing.

**D11 Acceptance.** Browser tests for drag to canvas and timeline, each shortcut, each menu, and undo/redo followed by a reload.
**Checkpoint:** list anything still needing a human, then continue.

## Phase E: Visual understanding

**E1 Capability check.** A provider method `supports_images()`: for Ollama, read the model's capabilities from `/api/show`; for Gemini, verify against the configured model. Unsupported means a clear error, never a silent transcript-only run. Do not assume `qwen3.5:4b` qualifies.

**E2 Frame service.** New `services/frames.py`: interval sampling plus FFmpeg scene detection, resized JPEGs with timestamps, a hard frame cap, and a cache keyed by source hash and settings.
*Tests:* timestamps, cap and cache on the generated video.

**E3 Settings.** Store `analysis_mode` (`transcript`, `visual`, `combined`) and sampling options on the project, with a migration, API fields and UI. Default `transcript`.

**E4 Visual observations.** Send frames in small batches as real image inputs. Return validated `{start, end, description, events}` records and store them.
*Tests:* a fake provider asserts image bytes and timestamps are in the request.

**E5 Pipeline.** In `pipeline.py`, analysis must run when transcription is off if the mode is `visual` (today that path goes to time-based fallback, and re-analysis does the same). Change clip snapping in `base.py` so it works without words.

**E6 Combined context.** Merge transcript and observations by time window. Ollama is set to `num_ctx` 8192 with 480-second chunks, so size chunks from the actual prompt length and fail loudly rather than truncate.

**E7 Reproducibility and prompts.** Record provider, model, mode and sampling with each job. Add controlled examples where changing the user prompt changes the selection. Label scores as heuristics.
**Checkpoint:** one real run with a local vision model, done by the owner.

## Phase F: AI Edited Montage

Default design: a montage is one clip with `kind="montage"` and ordered `segments`, reusing the existing segment export. Overlays and captions stay tied to source time.

**F1 Make segments safe.** Today trimming on the timeline replaces `segments` with a single range, the preview plays straight from start to end, and the API rebuilds segments when only start or end is sent. Check whether `compute_effective_segments` and subtitle timing in `captions.py` preserve non-chronological order. Fix each so order is kept.
*Tests:* segments `[42–48, 12–18]` stay in that order through save, reload, subtitles and export.

**F2 Silent sources.** The multi-segment export without overlays maps `[0:a]` unconditionally, so a video with no audio would fail. Reuse the silent-audio handling from the overlay path.

**F3 Sequence preview.** Play segments in order, with a time map between output time and source time.

**F4 Schema and validation.** Montage proposal with ordered segments; reject out-of-range, empty, unintended duplicate and over-length input. Highlight mode stays unchanged.

**F5 Generation.** Montage prompt and parser for each analysis mode. Invalid output retries, then reports failure.

**F6 Review UI.** List segments with timestamps; remove, reorder, adjust, preview, apply or reject. Applying adds a montage clip and does not replace existing clips.

**F7 Transitions.** Direct cuts, then optional fades with a duration setting, identical in preview and export.

## Phase G: Integration and QA

**G1 Parity fixtures.** Export test videos and compare sampled frames with preview screenshots. Check these two first:
- Blur mode: the preview draws a gray gradient, while export draws a blurred copy of the video.
- Overlay letterboxing (likely, confirm by pixel test): JPG or footage overlays with a different aspect ratio may get black bars in export but not in preview. Fix by converting to RGBA before `pad`.

**G2 Persistence.** Reload keeps tracks, visibility, transforms, `z_index`, mute, asset references and montage order. A missing source file or asset shows a clear message.

**G3 Undo matrix.** Every edit type: do, undo, redo, reload, compare. Include forced API failures.

**G4 Performance.** Measure 200 caption cues, 20 clips, 30 overlays, a long source video and frame extraction memory. Optimize only measured problems.

**G5 Final.** Full test run, README and `V2_ARCHITECTURE.md` updates, and an honest list of unverified items.

## Decisions for the owner (defaults apply if unanswered)

1. Lock state: roadmap G.2 mentions it, but no lock field exists. Default: defer it and record that.
2. Overlays in a montage follow source time. Alternative: pin them to output time, which is more work.
3. Vision provider: support Ollama and Gemini; automated tests use a fake one.
