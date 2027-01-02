# V2.1 Architecture

## Current implementation

The application retains the existing Electron, React, FastAPI, SQLite, FFmpeg, and project asset architecture.

## Safety and test storage

- Browser and test suites must use temporary SQLite databases and temporary storage directories.
- `CONTENT_CLIPPER_STORAGE_DIR` overrides the runtime storage root for isolated test processes.
- Project asset media is runtime data and must not be tracked by Git.
- SQLite migrations must remain idempotent and restore operations must be atomic.

## Upcoming v2.1 areas

- Atomic timeline restore
- Editor history and command extraction
- Overlay timeline editing
- Layer ordering and caption/hook stacking
- Visual understanding frame extraction
- AI montage segment sequencing
- Integration and parity QA

## D1 atomic timeline restore

- Timeline undo/redo now uses `POST /api/projects/{project_id}/timeline/restore` instead of separate caption, placement, and clip API calls.
- The backend validates the complete snapshot, replaces caption cues, clips, and placements in one SQLite transaction, and preserves clip IDs/layer values, placement IDs/tracks/enabled state, and hook fields.
- Placements referencing deleted assets are omitted and returned in `skipped_asset_placements`.
- Placement times are validated against the snapshot rather than the pre-restore state, preventing false overlap failures when overlay times are swapped.

## D2 history reset boundaries

- Applying or undoing an AI clip proposal clears editor undo/redo history after confirmation.
- Deleting a project asset clears editor undo/redo history after confirmation because old snapshots may reference the deleted asset.
- `resetEditorHistory` clears past/future entries and pending edit sequences before establishing the current server snapshot as the new baseline.

## D3 no-op edit detection

- Snapshot equality ignores server-only clip export timestamps and export paths.
- Clip patch application skips saves when no user-controlled field differs.
- Timeline pointer-up and numeric changes therefore do not create undo entries for unchanged values.

## D4 selection and clipboard

- Context-menu selection preserves an existing multi-selection and initializes selection only when no selection exists.
- Timeline and canvas object pointer handlers reject right/middle pointer buttons.
- Duplicate uses a temporary payload so Ctrl+D does not replace the normal copy/paste clipboard.
- Pasted placements choose a free same-type track and restore their enabled state.

## D5/D6 command and shortcut extraction

- `useEditorShortcuts` owns global editor key handling and shares the existing copy/cut/paste/duplicate/delete/undo/redo/select-all callbacks.
- `useEditorHistory` owns history state/sequencing/reset, `useEditorClipboard` owns the clipboard payload, and `useEditorCommands` provides the shared command dispatcher.
- Space toggles playback outside text fields and buttons and is suppressed in modal/key-repeat contexts.
- Text selection preserves browser-native Ctrl/Cmd+C behavior.
- Split and Cut have distinct toolbar icons.

## D7–D11 status

- Placement bars support pointer move and left/right trim, with track reassignment and one API save at pointer-up.
- Context menus include object-type actions for split/trim, caption edit, hook edit, placement fit, and z-index changes.
- Asset placements persist `z_index`; preview and FFmpeg export apply ascending z-index order.
- Playwright verifies timeline opening, no-op clip selection, duplicate, mixed selection/right-click, Space playback, placement movement and trim-handle visibility, asset thumbnail/metadata, clip mute, caption merge/split, history reset, and undo/redo/reload.
- The placement trim drag, all menu combinations, forced API failures, fallback icons, and export mute parity remain unverified.

### D8 context actions and clip mute

- Clip-level `muted` is a persisted SQLite column with a default of false. Timeline restore, replacement, creation, and clip splitting carry the value.
- Preview combines the clip mute state with the preview's temporary mute control. Export silences the base-source audio for muted clips.
- Context actions support mute/unmute and caption split/merge-with-next in addition to existing edit, split, trim, duplicate, delete, fit, and layer-order actions.
- Empty “Add track” is not implemented: timeline tracks currently exist only as per-item `track_id` values, with no persisted track entity.

## Phase E visual understanding

- Detector providers expose `supports_images()`; Ollama requires explicit `/api/show` vision capability. Gemini checks the real SDK `Model.name` and `supported_actions` fields; its metadata has no modality/capabilities field.
- Frame extraction supports interval sampling, JPEG caching keyed by source/settings, timestamped output, resizing, and hard frame caps.
- Projects persist `analysis_mode` and frame interval/max count; the editor exposes settings alongside output dimensions.
- The editor disables visual and combined modes and keeps saved settings in transcript mode until E5 pipeline routing is implemented.
- Visual observations, provider image inputs, visual/combined pipeline routing, and reproducibility metadata are not yet implemented.
