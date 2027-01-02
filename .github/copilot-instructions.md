# Copilot instructions

## Authoritative documents

- `V2_1_COPILOT_PLAN.md` defines task order and operating rules.
- `V2_1_ROADMAP.md` defines v2.1 requirements.
- `V2_ROADMAP.md`, `V2_PROGRESS.md`, and `V2_ARCHITECTURE.md` describe the existing implementation and progress.

## Safety

- Stay on `v2/full-implementation`.
- Never commit or push unless the active plan explicitly grants commit permission.
- Never reset, clean, force, stash, or discard existing work.
- Preserve `storage/` project media and database files.
- Stage files by name; never use `git add .`.
- Do not commit `storage/`, `.env`, generated media, or database files.
- Make migrations safe and idempotent; back up `storage/*.db*` outside the repository before schema changes.
- Run browser tests with temporary storage and databases only.

## Development commands

- Frontend tests: `cd frontend && npm test`
- Frontend type-check/build: `cd frontend && npm run build`
- Backend tests: `backend/.venv/Scripts/python.exe -m pytest -q backend/tests`
- Browser tests: `cd frontend && npm run test:e2e`
- Diff check: `git diff --check`
