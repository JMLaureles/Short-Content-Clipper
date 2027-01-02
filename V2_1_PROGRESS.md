# V2.1 Implementation Progress

Updated: 2027-01-02

## Phase 0 — Safety and test harness

### 0.1 — IN PROGRESS

- Added `storage/assets/*` to `.gitignore`.
- Started removal of tracked project asset media from the Git index; asset files remain outside the source commit.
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

### D1 — IN PROGRESS

- Planned steps:
  1. Add failing backend tests for atomic timeline restore.
  2. Add `POST /api/projects/{id}/timeline/restore` and one-transaction database implementation.
  3. Replace the frontend restore call sequence.
  4. Run unit, browser, build, backend, and diff validation.
