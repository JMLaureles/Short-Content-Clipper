# Content Clipper v2 Roadmap

This is the requirements source of truth for the approved v2 work. Implementation is incremental; a phase is complete only after its acceptance criteria pass. Existing behavior and data must be preserved unless an explicit migration is justified.

## Engineering constraints

- Preserve the Electron + React + FastAPI + SQLite + FFmpeg architecture; do not rewrite working components for convenience.
- Keep source media, edited media, transcript data, caption data, project assets, and exported outputs distinct.
- Keep transcription, speech-caption rendering, and highlight analysis independent.
- Use safe, idempotent SQLite migrations and preserve v1 projects.
- Validate API requests and persisted data. Keep API and TypeScript contracts synchronized.
- Do not commit or push, upgrade dependencies without necessity, or claim unrun tests passed.
- Maintain explicit source-time/output-time mappings, output-canvas transforms, and preview viewport navigation as separate concepts.
- AI changes require structured proposals and user Apply/Discard review; support undo for applied edits.
- Avoid silent fallbacks and accurately report skipped, failed, fallback, and completed work.

## Phase 1 — Processing controls and recovery

### Requirements

- Transcription setting values are `auto`, `specified`, and `off`. `specified` requires a selected Whisper language such as Japanese (`ja`); it is not manual transcript entry.
- Speech-caption generation is an independent setting. Disabling it only suppresses speech captions in preview/export; it does not disable transcription or transcript-based analysis.
- Reuse a stored transcript only when source content and transcription settings are compatible. Record source SHA-256, requested mode, and requested language with each transcript.
- A changed explicit language or changed source requires transcription. `force_retranscribe` bypasses reuse for `auto` and `specified`; reject it with `off`.
- `off` preserves stored transcript data but never uses it for highlight analysis in that run.
- A skipped transcription has a persisted project state. Never pass `None` to database functions expecting a `TranscriptData`.
- When transcript context is unavailable, retain deterministic time-window fallback clips and identify them in processing/editor UI as not transcript-based AI highlights.
- Cancellation is cooperative. A processing job becomes terminal `cancelled` only after any running Whisper worker exits. Do not start overlapping processing/reanalysis jobs for one project. Offer restart with transcription off after cancellation finishes.
- Restore the real Whisper and transcript-based detector path. Surface failures as failed/retryable, not indefinitely transcribing.

### Acceptance

- A v1 database upgrades idempotently and retains project, clip, transcript, and job rows.
- Transcript reuse requires matching SHA-256 and requested settings; changed language/source and force option trigger new transcription.
- `off` does not invoke Whisper or pass a transcript to highlight analysis, and it preserves existing transcript rows.
- Captions off leaves transcription and highlight analysis on; speech-caption rendering is off while hook overlays remain.
- Japanese selection reaches Whisper's language parameter. Errors and cancellation reach honest terminal states.
- A cancellation request during Whisper does not report terminal cancellation or allow restart until the worker exits.
- No transcript context uses deterministic fallback and surfaces a clear label in the UI.

## Phase 2 — Output dimensions and timeline time zoom

### Requirements

- Provide aspect presets and custom width/height, with validated positive, even dimensions and supported FFmpeg limits.
- Keep output dimensions independent of the size of any media/overlay element.
- Add timeline zoom from Fit/overview to precise timing, horizontal scrolling, suitable ruler tick density, and zoom controls at the bottom of the work area.
- Keep timeline zoom, playhead/time coordinates, and preview viewport pan/zoom independent of clip timing and export.

### Acceptance

- Presets and valid custom dimensions preview and export at the requested dimensions; invalid dimensions return visible validation errors.
- Timeline zoom and horizontal scrolling preserve the playhead and clip positions and do not alter exported timing or framing.
- Ruler tick spacing responds to zoom, and Fit returns to the complete source timeline.

## Phase 3 — Editable caption source of truth

### Requirements

- Preserve original Whisper transcript and persist editable caption cues/words separately.
- Support phrase timing/text edits and adding missed caption text, plus basic delete/split/merge where supported by current data structures.
- Show caption blocks on the timeline aligned to the same project/source time mapping.
- Timeline, preview, and export consume the same persisted edits. Support word-level timing for existing word-by-word styles.
- For multi-segment clips, make the source-time to output-time mapping explicit.

### Acceptance

- Edits persist after reopening a project and do not mutate the source transcript.
- Adding a cue absent from Whisper appears in the timeline, preview, and export.
- Dragged/resized cue timing agrees in preview and exported output, including multi-segment clips.

## Phase 4 — Measured caption parity

### Requirements

- Validate actual exported FFmpeg frames against browser preview captures at matched timestamps, dimensions, and template settings.
- Measure font/text bounds, line breaks, position, and outline differences; CSS/ASS calculations alone are insufficient.
- Document platform font availability and browser/libass renderer limitations. Do not claim pixel-perfect parity without evidence.

### Acceptance

- A repeatable fixture exports frames and captures the corresponding editor preview.
- The test/report records text bounds, line-break agreement, anchor position, and outline differences for representative ratios/templates.
- Any agreed tolerances and remaining differences are documented and testable.

## Phase 5 — Clip count, overlap, and AI edit proposals

### Requirements

- Treat requested clip count as a target passed to providers, not only a maximum.
- Permit meaningful partial overlap. Make overlap behavior configurable and reject near-duplicates using temporal overlap plus transcript-content similarity rather than overlap alone.
- Make bounded additional candidate requests when valid unique clips fall short. Never fabricate clips; report requested, achieved, and reason for shortfall.
- AI edits return validated structured proposals with Before/After information and Apply/Discard; applying is undoable.

Implementation policy: `max_clips` remains the compatible API/storage field but is presented and interpreted as the requested target. The overlap control sets the minimum temporal overlap ratio for duplicate consideration; rejection also requires transcript token-set Jaccard similarity of at least 0.8. Candidate generation is capped at three provider attempts total (the initial request plus at most two retries). No candidates are added just to meet the requested count; the existing deterministic fallback remains clearly labeled when the detector yields none or transcription is off.

Re-analysis proposals describe the current clip set and proposed replacement set. Applying one is explicit, transactional, and undoable while the applied clip set remains unchanged. A stale proposal or undo that would overwrite later clip edits must be rejected. First-time processing with no existing clips may commit its initial result directly; processing/re-analysis when clips already exist must use the review flow.

### Acceptance

- Different highlights with partial overlap can both be retained; near-identical repeated content is rejected.
- Retries are bounded and the shortfall is accurately surfaced.
- Invalid time, asset, dimension, or operation proposals cannot mutate project state.
- No AI proposal applies without user approval; applied changes can be undone.

## Phase 6 — Project assets and editing canvas

### Requirements

- Import supplementary video, images, and audio during initial prompting and later into an existing project.
- Keep source video distinct from supplementary footage, images, and audio; persist stable asset paths and metadata.
- Provide a project asset library and manual placement on corresponding timeline tracks. AI may suggest placements for review but must not silently rearrange the timeline.
- Give AI asset IDs and descriptive metadata; only provide visual/audio content when a specific supported analysis path is implemented and disclosed.
- Store media-element transforms in output-canvas coordinates. Keep preview viewport pan/zoom separate.
- Support basic audio placement/trim/volume without replacing source audio silently.

### Acceptance

- Prompt-phase and editor-phase uploads persist after restart and remain separately classified.
- Users can manually place video/image/audio assets on tracks; media additions do not silently alter existing timeline content.
- Moving/resizing an element changes preview and export; viewport navigation does not.
- AI proposals refer only to project-owned assets and require approval.

## Phase 7 — Advanced editing foundation

### Scope rule

Inspect the existing segment, clip, caption, and history structures first. Implement essential, directly supported operations; do not invent a broad NLE feature set. Conservative initial operations: split a clip at the playhead, trim/move clip boundaries, add/edit/delete caption cues, and undo/redo for supported edits. Keyboard shortcuts must avoid firing while typing in fields. Defer complex transitions, keyframes, audio mixing, and grouping unless the existing architecture supports them cleanly.

### Acceptance

- Supported edit operations have clear UI behavior, persist, and are undoable where specified.
- Shortcuts are documented and ignored in editable controls.
- Unsupported advanced operations are explicitly identified rather than presented as functional.

### Implemented behavior and limits

- Split operates at source time and requires one contiguous clip segment with at least 0.2 seconds on either side; multi-segment clips are rejected because no unambiguous split mapping exists.
- Undo/redo covers supported clip and caption edits in the current editor session, including split and clip recreation. The history is not persisted across editor reloads. AI proposal history remains on its separate persisted Apply/Discard/Undo path; asset-placement edits are not part of clip/caption history.
- Shortcuts are Ctrl/Cmd+Z for undo, Ctrl/Cmd+Shift+Z or Ctrl+Y for redo, and are suppressed in editable controls.

## Phase 8 — YouTube and final hardening

### Requirements

- Reproduce YouTube URL failures and capture actual yt-dlp errors/version/format constraints before changing ingestion.
- Verify progress reporting, temporary-file cleanup, and clear recovery for unsupported/private/age-restricted sources.
- Run backend suite, frontend type-check/build, migration checks, and representative real FFmpeg export tests.

### Acceptance

- Supported YouTube URLs ingest successfully in the available environment, or remaining external restrictions are reported with actionable errors.
- Existing pre-v2 projects open without data loss.
- Final report lists exact tests/results, known limitations, and incomplete requirements.

### Implemented behavior and limits

- yt-dlp `DownloadError` details remain visible and are augmented with recovery steps for unavailable/restricted sources; retry UI distinguishes reusing an existing downloaded file from retrying the original YouTube URL.
- Live download, progress callback, ffprobe, and failure-cleanup checks passed with a short public video in temporary storage. A separate unavailable test URL returned yt-dlp's provider error. This does not certify every private/age-restricted case.
- Live English/Japanese Whisper inference remains unverified because no model is cached; do not mark final integration fully verified until representative inference can run.

## v2.1 Phase B — Timeline Interaction Foundation

### Acceptance

- Individual and grouped item selection works across clips, captions, and assets.
- Delete/Backspace removes selected items; Escape clears selection.
- Playhead is draggable and synchronized; hover/drag time is visible.
- Timeline zoom slider/controls preserve source and playhead mapping.
- Clip, caption, and placement visibility affects preview/export or is explicitly represented as hidden.

### Implemented behavior

- Shift-click toggles item selection; time-range marquee selects intersecting items.
- The playhead can be dragged from ruler or timeline.
- The existing zoom controls are accompanied by a 1–8x slider and synchronized horizontal scrolling.

## v2.1 Phase C — Unified Layers and Editing Canvas

### Acceptance

- Asset placements occupy independent tracks and overlapping placements receive separate compatible tracks.
- Hook text is a persistent independent text object with timing and canvas transforms.
- Canvas objects are selectable and support direct drag/resize.
- Numeric controls remain available and remain consistent with preview/export coordinates.

### Implemented behavior

- SQLite v6 adds placement/caption track metadata and persisted hook object fields.
- Placement creation allocates the lowest non-overlapping type-compatible track.
- Hook text supports independent source timing, visibility, track ID, normalized position/size, and rotation.
- Active image/footage placements and hook text support direct canvas drag and bottom-right resize; numeric controls remain available.

## v2.1 Phase D — Asset Browser and Editing Commands

### Requirements

- Provide a project asset browser with grid/list views, filename/type/duration and available media metadata, image/video thumbnails with type-icon fallbacks, audio/video/image preview, and practical search/type filters.
- Keep source video and project footage, images, and audio distinct. Asset records remain source-media references; timeline placements are the editable objects.
- Allow dragging a project asset to the output canvas or timeline. Show valid/invalid target feedback, map canvas drops to normalized output-canvas coordinates and timeline drops to source time, and reject incompatible typed tracks with a visible message.
- Reuse the existing project-asset and placement APIs and automatic track allocator. Preserve a valid track where possible; when a requested base track is occupied, safely allocate another track or surface the API rejection.
- Provide shared editor commands for copy, cut, paste, duplicate, delete, undo, redo, select all, and clear selection. Support clips, caption cues, asset placements, and hook text within the current clip/hook data model.
- Use context menus on supported timeline/canvas objects. Shortcuts must not fire while the user is editing text or a form field.
- Keep copy/cut/paste/duplicate and asset-placement changes undoable in the current editor session. Do not copy or delete source asset files through editing commands; copy/cut operates on timeline objects/placements.
- Preserve source-time and output-canvas coordinate distinctions. Pasting places items at the playhead; duplicate uses a conservative 0.5-second source-time offset when available.

### Acceptance

- Browser grid/list, search, type filters, metadata, preview, and fallback icons operate without changing project data.
- Image/footage assets can be dropped at a visible canvas location; audio drops on canvas are rejected with clear feedback.
- Assets dropped on a matching timeline lane are placed at the pointer's source time. Mismatched lanes are rejected; occupied tracks are reassigned safely or produce a clear error.
- Timeline and canvas selection use one shared selection set; normal and Shift selection remain consistent.
- Copy/cut/paste/duplicate/delete work for supported objects. Multi-caption deletion is persisted in one caption update. Clip-plus-hook deletion avoids redundant hook writes.
- Undo/redo persist the supported clip, caption, hook, and placement changes. Shortcuts and context menus invoke the same command paths and do not hijack editable controls.
- Automated tests, TypeScript check, production build, backend suite, and diff validation pass. Live browser checks cover asset preview/drop and representative editing commands before this phase is marked complete.
