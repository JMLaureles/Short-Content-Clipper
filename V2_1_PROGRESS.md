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
- **Status:** Done
- Added `POST /api/projects/{id}/timeline/restore`.
- Added one-SQLite-transaction restore that validates clips, caption cues, and placements before mutation, preserves IDs/tracks/enabled state, skips placements whose assets are missing, and reports them.
- Replaced the frontend restore call sequence with the atomic endpoint.
- Failing test first confirmed; implementation tests pass for rejection, missing assets, and swapped overlay times.
- Validation: frontend unit tests 22 passed; frontend build passed; backend suite 49 passed; Playwright seeded timeline test 1 passed; `git diff --check` passed.
