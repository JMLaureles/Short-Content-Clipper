## Content Clipper for YouTube Shorts, Instagram, and TikTok

**Branch:** `v2/full-implementation`  
**Version:** 2.1  
**Status:** Planned  
**Previous version:** v2

---

## 1. Overview

V2.1 focuses on improving the editing experience and expanding the AI capabilities of Content Clipper.

The current v2 implementation provides a foundation for video processing, transcription, AI-assisted highlight detection, captions, assets, and exporting. However, several editing interactions remain limited, and the AI highlight detection system primarily relies on transcript text rather than visual video content.

V2.1 addresses these limitations through:

1. Fixing existing interface issues.
    
2. Improving timeline interaction and selection.
    
3. Introducing a unified layer system.
    
4. Building a more capable editing canvas and asset browser.
    
5. Adding actual visual video analysis.
    
6. Introducing AI-generated montage editing.
    
7. Improving testing, reliability, and preview/export consistency.
    

The existing v2 functionality must remain operational throughout development.

## 2. Development Principles

All implementation work must follow these principles:

- Preserve existing v2 functionality unless a change is explicitly required.
    
- Inspect the existing architecture before introducing new abstractions.
    
- Prefer extending existing services and components over duplicating them.
    
- Keep timeline state, editing commands, and export data consistent.
    
- Make editing operations reversible through undo and redo.
    
- Keep visual analysis and transcription independently configurable.
    
- Never claim that an AI model has analyzed images or video unless actual visual input was provided.
    
- Keep AI-generated editing suggestions reviewable before applying them.
    
- Maintain compatibility with existing projects and saved data.
    
- Update documentation whenever architecture or behavior changes.
    

## 3. Phase A — Existing UI Fixes

**Goal:** Resolve existing interface problems before introducing more complex editing features.

### A.1 Caption controls

- Fix the caption delete button appearing outside its card.
    
- Separate timestamp controls from caption action buttons.
    
- Ensure controls remain inside the caption container at narrow sidebar widths.
    
- Prevent buttons and inputs from overflowing or shrinking unpredictably.
    
- Preserve existing caption editing behavior.
    

### A.2 Prompt asset upload

- Investigate why image uploads work in the editor but not in the AI prompting interface.
    
- Fix the upload interaction and ensure selected files are correctly retained.
    
- Display uploaded image previews and filenames.
    
- Clearly distinguish between assets supplied as metadata and assets actually passed to a vision-capable AI model.
    
- Display useful validation and error messages.
    

### A.3 General interface improvements

- Review editor spacing, alignment, overflow, and responsive behavior.
    
- Check that tooltips and button labels are understandable.
    
- Ensure loading, empty, and error states are handled consistently.
    

### Acceptance criteria

- Caption delete buttons remain inside their cards at supported window sizes.
    
- Prompt image uploads work reliably.
    
- Uploaded assets are represented accurately in the interface.
    
- No existing caption or editor functionality is broken.
    

---

## 4. Phase B — Timeline Interaction Foundation

**Goal:** Make the timeline behave more like a conventional video editor.

Before implementing advanced interactions, establish a shared timeline item model.

### B.1 Unified timeline item model

Create or adapt a common representation for timeline objects.

Each item should support common properties such as:

- `id`
    
- `type`
    
- `trackId`
    
- `start`
    
- `end`
    
- `visible`
    
- `locked`
    
- `selected`
    
- `order`
    

Specialized properties should remain specific to their object type.

Examples:

- Video clips retain source references and segment information.
    
- Captions retain text, timing, and styling.
    
- Images retain asset references and transform information.
    
- Audio retains source references, volume, and audio-specific properties.
    
- Text objects retain content, font, color, and positioning.
    

Avoid duplicating timeline behavior across separate object types.

### B.2 Layer visibility

- Add a visibility toggle to every timeline layer.
    
- Hidden objects must not appear in the preview or final export.
    
- Visibility changes must be reversible.
    
- Display a clear visual distinction between visible and hidden layers.
    

### B.3 Timeline selection

Implement:

- Click to select an individual item.
    
- Shift-click to add or remove items from the selection.
    
- Click-and-drag selection rectangle across timeline items.
    
- Visual highlighting of selected objects.
    
- Escape to clear the current selection.
    
- Delete and Backspace to remove selected objects.
    

Selection must work across supported timeline object types.

### B.4 Playhead interaction

- Make the playhead draggable.
    
- Update the video preview while dragging.
    
- Display the current timestamp when hovering over the playhead.
    
- Show a timestamp while dragging.
    
- Keep the playhead synchronized with video playback.
    
- Support precise seeking.
    

### B.5 Timeline zoom

- Add a continuous zoom slider.
    
- Retain the existing zoom-in and zoom-out controls.
    
- Keep the Fit Timeline action.
    
- Preserve the current playhead position when zooming.
    
- Support horizontal scrolling for longer timelines.
    

### Acceptance criteria

- Timeline items can be selected individually and in groups.
    
- Delete removes all selected items correctly.
    
- Visibility affects both preview and export.
    
- The playhead can be dragged and accurately seeks the source video.
    
- Zooming does not unexpectedly change timeline positions or playback time.
    

---

## 5. Phase C — Unified Layers and Editing Canvas

**Goal:** Make every editable object independently manageable.

### C.1 Independent timeline tracks

- Each image, video, audio, caption, and text object must have its own identity.
    
- Do not treat all images as one shared image lane or all videos as one shared video lane.
    
- Allow objects to be moved independently.
    
- Prevent overlapping items from occupying the same exclusive track.
    
- Automatically assign an item to another compatible track when a placement would overlap.
    
- Allow users to move items between tracks.
    
- Preserve each item's timing and source reference when moving it.
    

The track allocator must account for the actual time interval occupied by an item, not merely its starting position.

### C.2 Independent hook text

- Convert hook text into an independently editable text object.
    
- Give it its own timeline layer.
    
- Allow its timing to be changed independently of the video clip.
    
- Allow it to be hidden, moved, resized, and styled.
    
- Preserve its relationship to the clip when appropriate without making it permanently dependent on the clip's data structure.
    

### C.3 Dedicated editing canvas

Implement direct manipulation of canvas objects.

Users should be able to:

- Click an object to select it.
    
- Drag an object to reposition it.
    
- Resize it using corner handles.
    
- Resize it using edge handles where appropriate.
    
- Rotate objects using a rotation handle.
    
- Delete selected objects.
    
- Use numeric controls for precise positioning and dimensions.
    

The canvas should display:

- Selection outlines.
    
- Resize handles.
    
- Rotation controls.
    
- Alignment guides.
    
- Optional snapping guides.
    

### C.4 Coordinate system

- Store object transforms in output-canvas coordinates.
    
- Keep preview zoom and pan separate from actual object dimensions and positions.
    
- Ensure preview transformations do not alter exported coordinates.
    
- Maintain consistent positioning between preview and final output.
    

### Acceptance criteria

- Every canvas object has an independent layer.
    
- Objects can be selected and transformed directly.
    
- Numeric controls remain available.
    
- Canvas transformations match the exported result.
    
- Overlapping timeline items are assigned to separate compatible tracks.
    

---

## 6. Phase D — Asset Browser and Editing Commands

**Goal:** Improve asset management and provide familiar editing workflows.

### D.1 Asset browser

Replace the current primarily vertical asset list with a media browser.

Implement:

- Grid and list views.
    
- Image thumbnails.
    
- Video thumbnails where available.
    
- Custom file-type thumbnails for non-image assets.
    
- Filename and file-type information.
    
- Duration information for video and audio.
    
- Asset selection and preview.
    
- Search or filtering where practical.
    

For unsupported thumbnail formats, use a consistent fallback icon. Allow custom thumbnail assets to be added in a future iteration.

### D.2 Drag-and-drop

Support:

- Dragging assets from the browser into the editing canvas.
    
- Dragging assets into the timeline.
    
- Selecting an asset by clicking it on the canvas.
    
- Deleting selected canvas objects using the Delete key.
    
- Clear visual feedback for valid and invalid drop targets.
    

### D.3 Editing commands

Implement a shared command system for editing operations.

Required commands:

- Copy
    
- Cut
    
- Paste
    
- Duplicate
    
- Delete
    
- Undo
    
- Redo
    
- Select all
    
- Clear selection
    

Use a consistent command history so that operations across different object types can be reversed.

### D.4 Keyboard shortcuts

|Shortcut|Action|
|---|---|
|Ctrl/Cmd + C|Copy|
|Ctrl/Cmd + X|Cut|
|Ctrl/Cmd + V|Paste|
|Ctrl/Cmd + Z|Undo|
|Ctrl/Cmd + Shift + Z|Redo|
|Ctrl/Cmd + Y|Redo|
|Ctrl/Cmd + D|Duplicate|
|Ctrl/Cmd + A|Select all in the active editing context|
|Delete / Backspace|Delete selected objects|
|Space|Play or pause|
|Escape|Clear selection|

Shortcuts must not interfere with normal text editing inside inputs, textareas, or editable text fields.

### D.5 Context menus

Add right-click context menus for relevant objects.

Examples:

**Video**

- Split at playhead
    
- Duplicate
    
- Delete
    
- Trim
    
- Mute
    

**Caption**

- Edit
    
- Split
    
- Merge where applicable
    
- Delete
    

**Image**

- Duplicate
    
- Delete
    
- Fit to canvas
    
- Bring forward
    
- Send backward
    

**Text**

- Edit
    
- Duplicate
    
- Delete
    
- Bring forward
    
- Send backward
    

**Empty timeline area**

- Paste
    
- Select all
    
- Add track where supported
    

Context menu actions must use the same editing command system as keyboard shortcuts and toolbar controls.

### Acceptance criteria

- Assets display useful thumbnails and metadata.
    
- Assets can be dragged into the canvas and timeline.
    
- Copy, cut, paste, duplicate, delete, undo, and redo work consistently.
    
- Context menus expose appropriate actions.
    
- Keyboard shortcuts do not break text entry.
    

---

## 7. Phase E — AI Visual Understanding

**Goal:** Allow the AI to analyze actual video content instead of relying exclusively on transcription.

### E.1 Analysis modes

Support independently configurable analysis sources:

1. **Transcript analysis:** Uses speech transcription and text-based context.
    
2. **Visual analysis:** Uses extracted video frames and a vision-capable model.
    
3. **Combined analysis:** Uses both visual and transcript information.
    

Visual analysis must remain usable when transcription is disabled.

### E.2 Frame extraction

Implement a video frame extraction service using FFmpeg.

It should support:

- Configurable sampling intervals.
    
- Scene-change detection.
    
- Additional frame extraction around detected scene changes.
    
- Frame timestamps.
    
- Image resizing and compression for model input.
    
- Resource limits to avoid excessive memory usage.
    

Avoid sending every frame to the AI by default. Use sampling and adaptive extraction to balance cost, speed, and coverage.

### E.3 Visual analysis provider

- Verify that the selected provider and model support image input.
    
- Pass actual extracted image data to the model.
    
- Include timestamps with the frames.
    
- Request descriptions of visible actions, objects, environments, scene changes, and relevant events.
    
- Return structured, timestamped visual observations.
    
- Handle unsupported models and provider failures clearly.
    

Never treat filenames, descriptions, or asset metadata as equivalent to visual analysis.

### E.4 Combined context

Combine time-aligned information from:

- Transcription.
    
- Visual observations.
    
- Audio information where available.
    
- User instructions.
    

The AI should be able to identify moments where visual events and spoken content reinforce each other.

### E.5 Prompt behavior and evaluation

- Preserve user-provided prompts.
    
- Clearly define how prompts influence highlight selection.
    
- Avoid presenting model-generated scores as proven engagement predictions.
    
- Build repeatable test cases for prompt adherence.
    
- Evaluate whether suggested clips actually follow the user's requested criteria.
    
- Record provider, model, analysis mode, and relevant configuration for reproducibility.
    

### Acceptance criteria

- Visual analysis sends real image inputs to a verified vision-capable model.
    
- Visual analysis works without transcription.
    
- Combined analysis uses both visual and transcript context.
    
- Frame observations include timestamps.
    
- Provider failures are reported accurately.
    
- Tests verify that prompts influence the generated analysis under controlled examples.
    

---

## 8. Phase F — AI Edited Montage

**Goal:** Expand AI editing beyond generating separate highlight clips.

### F.1 Preserve existing highlight behavior

Keep the current independent highlight clip workflow.

**Highlight Clips mode:**

- Generates multiple individual clips.
    
- Each clip references the original source video.
    
- Each clip has its own start and end time.
    
- Users can edit and export clips independently.
    

### F.2 Introduce AI Edited Montage mode

Add a separate workflow that generates one edited video from multiple source segments.

Example:

1. Select a strong opening moment.
    
2. Include a relevant visual scene.
    
3. Cut to a supporting spoken statement.
    
4. Include another relevant scene.
    
5. Finish with a strong concluding moment.
    

The output should be one coherent edited sequence rather than a collection of unrelated clips.

### F.3 AI editing proposal schema

Extend the suggestion structure to support ordered segments.

Conceptual structure:

```
{
  "title": "Example montage",
  "hook_text": "Example opening text",
  "segments": [
    {
      "start": 12.5,
      "end": 18.0
    },
    {
      "start": 42.0,
      "end": 48.5
    },
    {
      "start": 76.0,
      "end": 83.0
    }
  ],
  "reason": "Why these segments were selected"
}
```

This is a conceptual example, not a requirement to use this exact schema.

The implementation must validate:

- Segment boundaries.
    
- Segment ordering.
    
- Source duration limits.
    
- Empty or invalid segments.
    
- Unintended duplicate segments.
    
- Output duration limits.
    

### F.4 Reviewable editing proposals

Before applying a montage:

- Display the selected segments.
    
- Show their source timestamps.
    
- Allow users to remove segments.
    
- Allow users to reorder segments.
    
- Allow users to adjust segment boundaries.
    
- Allow users to preview the proposed sequence.
    
- Allow users to apply or reject the proposal.
    

### F.5 Transitions and pacing

Support simple transitions where appropriate.

Start with:

- Direct cuts.
    
- Optional fades.
    
- Configurable transition duration where supported.
    

Do not add complex transition effects until basic segment ordering and export behavior are reliable.

### Acceptance criteria

- Existing independent highlight generation remains functional.
    
- Montage mode generates one output from multiple source segments.
    
- Segment order is preserved during preview and export.
    
- Users can edit the proposal before applying it.
    
- Invalid segment data is rejected safely.
    

---

## 9. Phase G — Integration and Quality Assurance

**Goal:** Ensure all new features work together without breaking existing functionality.

### G.1 Preview and export consistency

Verify that:

- Layer visibility matches between preview and export.
    
- Object positioning matches between preview and export.
    
- Caption styling and timing match.
    
- Hook text appears at the correct time.
    
- Image and video overlays render correctly.
    
- Multiple tracks are composited in the correct order.
    
- Audio behavior remains correct.
    
- Montage segments export in the intended sequence.
    

### G.2 Project persistence

- Save and restore independent timeline objects.
    
- Preserve track assignments.
    
- Preserve visibility and lock states.
    
- Preserve object transformations.
    
- Preserve asset references.
    
- Preserve montage segment ordering.
    
- Handle missing or unavailable source assets gracefully.
    

### G.3 Undo and redo testing

Test editing history across:

- Timeline movement.
    
- Resizing and positioning.
    
- Caption editing.
    
- Asset insertion and deletion.
    
- Visibility changes.
    
- Track assignment.
    
- Montage editing.
    

Undo and redo must not corrupt project state.

### G.4 Performance

Evaluate:

- Large timelines.
    
- Many independent layers.
    
- Numerous canvas objects.
    
- Large source videos.
    
- Frame extraction workloads.
    
- AI provider response times.
    
- Memory usage during preview and export.
    

Avoid unnecessary re-rendering and repeated frame extraction.

### G.5 Automated tests

Add or update:

- Backend unit tests.
    
- Backend integration tests.
    
- Frontend component tests.
    
- Timeline interaction tests.
    
- Editing command tests.
    
- Project persistence tests.
    
- AI provider input tests.
    
- Montage validation tests.
    
- Export integration tests.
    

Where browser automation is available, add end-to-end tests for important editing workflows.

### Acceptance criteria

- Existing v2 tests continue to pass.
    
- New features have relevant automated coverage.
    
- Preview and export produce consistent results.
    
- Project data survives saving and reopening.
    
- No known critical regressions remain.
    

---

## 10. Implementation Order

Follow this order to minimize architectural rework.

|Order|Phase|Priority|
|---|---|---|
|1|Phase A — Existing UI Fixes|High|
|2|Phase B — Timeline Interaction Foundation|High|
|3|Phase C — Unified Layers and Editing Canvas|High|
|4|Phase D — Asset Browser and Editing Commands|High|
|5|Phase E — AI Visual Understanding|High|
|6|Phase F — AI Edited Montage|Medium|
|7|Phase G — Integration and Quality Assurance|High|

Some work may be developed in parallel when dependencies allow, but the unified timeline and editing command foundations must be established before implementing advanced selection, copy/paste, and canvas interactions.

---

## 11. Documentation Requirements

Maintain the following project documentation:

### `V2_1_ROADMAP.md`

The authoritative feature roadmap, phases, dependencies, and acceptance criteria.

### `V2_1_PROGRESS.md`

A running record of:

- Completed tasks.
    
- Tasks currently in progress.
    
- Remaining tasks.
    
- Tests executed and their actual results.
    
- Known issues.
    
- Deferred work.
    
- Current recommended next task.
    

### `V2_1_ARCHITECTURE.md`

Document:

- Unified timeline item model.
    
- Track allocation strategy.
    
- Editing command and history system.
    
- Canvas coordinate system.
    
- Asset browser architecture.
    
- Visual analysis pipeline.
    
- AI provider capabilities.
    
- Montage proposal and export flow.
    

Update `.github/copilot-instructions.md` to explain how Copilot should use these documents when continuing development.

---

## 12. Git and Data Safety

V2.1 must be implemented on the existing `v2/full-implementation` branch unless the project owner explicitly authorizes another branch.

Before making changes:

1. Inspect the current Git branch and working tree.
    
2. Identify modified, staged, and untracked files.
    
3. Inspect recent commits.
    
4. Identify project databases and user-generated media.
    
5. Back up important project data before potentially destructive changes.
    
6. Record the starting commit in the progress documentation.
    

Do not:

- Reset the branch.
    
- Force-push.
    
- Run destructive cleanup commands without inspecting their effects.
    
- Delete existing project data.
    
- Replace user-owned media.
    
- Discard uncommitted work.
    
- Commit or push changes without explicit authorization.
    

If a data-integrity issue prevents safe continuation, stop and report the specific issue.

---

## 13. Definition of Done

V2.1 is considered complete when:

- Existing v2 functionality remains operational.
    
- Caption and prompt upload issues are resolved.
    
- Timeline objects can be independently selected, moved, hidden, and deleted.
    
- The playhead is draggable and synchronized with the preview.
    
- Timeline zoom is adjustable.
    
- Layers support independent image, video, audio, caption, and text objects.
    
- Canvas objects can be manipulated directly.
    
- Assets can be browsed and dragged into the editor.
    
- Editing commands support undo and redo.
    
- Keyboard shortcuts and context menus work consistently.
    
- AI visual analysis processes actual video frames.
    
- Visual analysis can run without transcription.
    
- Combined visual and transcript analysis works.
    
- AI montage mode produces a single edited output from multiple source segments.
    
- Preview and export remain consistent.
    
- Project persistence is reliable.
    
- Relevant automated tests pass.
    
- Documentation accurately reflects the implementation.
    

**A feature must not be marked complete merely because its interface exists.** Its behavior must be implemented, tested, and verified.