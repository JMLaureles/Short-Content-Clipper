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
