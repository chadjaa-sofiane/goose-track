# GooseTrack

## Description
GooseTrack is a calendar-first task management app for planning daily and weekly work with drag-and-drop task boards, timeline navigation, and account-based persistence. This repository is a monorepo that ships the frontend and backend together for local development and single-service deployment.

GooseTrack is a monorepo with:
- `packages/client`: React + Vite frontend
- `packages/api`: Bun + Express + MongoDB backend

## Prerequisites
- Bun `1.2.4+`
- MongoDB (local or hosted)
- An S3-compatible bucket for profile pictures (the Docker stack ships SeaweedFS, see `docker/README.md`)

## Local Setup
1. Install dependencies:
```bash
bun install
```
2. Generate the JWT key pair (`*.pem` files are not committed):
```bash
bun --cwd packages/api scripts/generateKeys.js
```
3. Set backend env vars (see `.env.example` for the full list and defaults):
```bash
export NODE_ENV=development
export MONGODB_DEVELOPMENT_URI="mongodb://localhost:27017/development"
# S3-compatible storage for profile pictures (defaults match the Docker stack)
export S3_ENDPOINT="http://localhost:8333"
export S3_ACCESS_KEY=goosetrack
export S3_SECRET_KEY=goosetrack-secret
export S3_BUCKET=goose-track-uploads
export S3_PUBLIC_URL="http://localhost:8333"
```
The quickest way to get a bucket locally is to start only the storage services from the Docker stack:
```bash
docker compose up -d s3 s3-init
```
4. Run API:
```bash
bun run --cwd packages/api dev
```
5. Run client (new terminal):
```bash
npm run --workspace packages/client dev
```

Frontend default URL: `http://localhost:5173`  
Backend default URL: `http://localhost:3000`

## Docker (Local Development)
Everything (MongoDB, S3 storage, API, client with hot reload) in one go, from the repo root:
```bash
cp .env.example .env   # optional – all values have dev defaults
docker compose up -d --build
```
Client: `http://localhost:5173`, API: `http://localhost:3000`. See `docker/README.md` for the service table, startup order and troubleshooting.

## Seed Demo User
Creates/updates a shared demo account (`demo@orbitflow.app`) using the password in `DEMO_USER_PASSWORD`. The seed is skipped when it is not set.

Run:
```bash
DEMO_USER_PASSWORD=<choose-a-password> npm run seed:dummy-user
```

To show the demo account card on the home page, set `VITE_DEMO_USER_PASSWORD` to the same value when building the client.

## Profile Pictures
Users can upload a profile picture on the **User Profile** page (pick → preview → "save changes").

- Endpoint: `PUT /api/v1/user/avatar` (`multipart/form-data`, field `avatar`, auth cookie required)
- Accepted types: JPEG, PNG, GIF, WebP (checked on the client by mime type and on the server by **magic bytes**, not just the declared type; SVG is rejected on purpose)
- Size limit: `UPLOAD_MAX_IMAGE_SIZE_MB` (default 5 MB) on the API, mirrored by `VITE_UPLOAD_MAX_IMAGE_SIZE_MB` on the client for instant feedback. Too large → `413`, wrong type → `415`.
- Storage: objects are written to `S3_BUCKET` under `avatars/<userId>/<uuid>.<ext>`; the user document stores `avatarKey` and the public `avatarURL` (`S3_PUBLIC_URL/S3_BUCKET/key`). Replacing a picture deletes the previous object.
- Works against any S3-compatible provider (AWS S3, Cloudflare R2, Backblaze B2, …) — only the `S3_*` variables change. The bucket must allow anonymous reads (or sit behind a CDN) so `avatarURL` can be used directly in `<img>`.

## Task Descriptions
Tasks can have an optional description (up to 2000 characters) for details, links or notes. It is written in the task dialog when creating or editing a task — with a live character counter — and saved on the server.

- Board cards show a short one-glance preview (line breaks collapsed, cut at about 120 characters); hovering shows the full text.
- The full text, with its line breaks, is shown in the edit dialog and in the month view's day details.
- API: `description` is accepted by `POST /api/v1/tasks` and `PATCH /api/v1/tasks/:id` (send `""` to clear it) and returned with every task. It is trimmed; longer than 2000 characters → `400`. Tasks created before the field existed come back with `""`.

## Task Attachments
Files can be attached to a task in the **Calendar**, both while creating it and when editing it later — from a board card or from the **Edit** button in the month view's day list. The task dialog shows the task's fields on the left and its attachments on the right (stacked on small screens).

- Every image gets a small thumbnail; other files show a type badge (PDF, DOCX, …). Clicking a thumbnail or "Preview" opens images inline and PDFs in the browser's reader, with a download button.
- Closing the dialog without saving (cancel, ✕ or clicking outside) discards what was typed and any files that were only queued. It can't be closed while a save and its uploads are in progress.

- When creating a task the files are queued: the task is saved first, then the files are uploaded to it while the dialog stays open and shows the progress of each file. If a file fails, the task is still saved and a message explains which file to attach again.
- When editing a saved task the upload starts immediately; a failed upload can be retried or removed.
- Files are refused before any upload with a clear reason: unsupported type, larger than `VITE_UPLOAD_MAX_ATTACHMENT_SIZE_MB` (default 25 MB), empty, or over the 10-file limit (the "Add files" button is disabled once a task is full).

### API
All endpoints need the auth cookie and only work on the user's own tasks (anything else → `404`).

| Method | Endpoint | Notes |
| ------ | -------- | ----- |
| `POST` | `/api/v1/tasks/:id/attachments` | `multipart/form-data`, field `file` → `201` with the attachment |
| `GET` | `/api/v1/tasks/:id/attachments/:attachmentId` | streams the file as a download |
| `DELETE` | `/api/v1/tasks/:id/attachments/:attachmentId` | removes it from the task and the bucket |

- Attachment metadata (`_id`, `name`, `size`, `mimeType`, `uploadedAt`) comes back with the tasks in `GET /api/v1/tasks`; the storage key is never exposed. Only these endpoints can change it — `PATCH /tasks/:id` ignores an `attachments` field.
- Accepted: `.jpg .jpeg .png .gif .webp .pdf .txt .md .markdown .csv .docx .xlsx .pptx .doc .xls .ppt .zip`. The extension selects the type and the **content is verified** against it (magic bytes / strict UTF-8 for text); the declared mime type is ignored. Wrong type or mismatching content → `415`, empty file → `400`.
- Limits: `UPLOAD_MAX_ATTACHMENT_SIZE_MB` (default 25 MB) per file → `413`; at most 10 attachments per task → `409` (enforced atomically).
- Previews and thumbnails: because the bucket is private and the API serves files as downloads, the client fetches the bytes (with the auth cookie) and renders them from a `blob:` URL. Each file is downloaded once while on screen (a thumbnail and its preview share it) and freed when the dialog closes. Thumbnails use the full image, so large photos cost their full size to display.
- Storage: a **private** bucket, `S3_ATTACHMENTS_BUCKET`, under `attachments/<userId>/<taskId>/<uuid>.<ext>`. No public URLs: downloads go through the API with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` and a sandbox CSP. Deleting an attachment or its task deletes the objects (best-effort; failures are logged).

## Tests
```bash
cd packages/client && npx vitest run      # client (jsdom)
cd packages/api && NODE_ENV=test bun test # API (needs MongoDB at MONGODB_TEST_URI)
```

Known issue: in a single `bun test` run, `src/__tests__/avatarUpload.e2e.test.ts` replaces the User model for the whole process (`mock.module`), which breaks the database-backed files that run after it. Run API test files individually (`bun test <file>`) until that is fixed.

Client render helpers (`setup`, `setupWithStore`) live in `src/testUtils.tsx`, not in the vitest setup file: modules imported by a setup file load before a test's `vi.mock(...)` and would stay unmocked. Mock HTTP with msw using the full API URL (`http://localhost:3000/api/v1/...`).

## Production (Single Service)
In production, the API serves the built frontend from `packages/client/dist`, so the app runs as one service.

Build client:
```bash
npm run build:client
```

Start server:
```bash
npm run start
```

## Railway Deployment
This repo includes:
- `Dockerfile` (builds client and runs API)
- `railway.json` (tells Railway to use Dockerfile)

Required Railway variables:
- `NODE_ENV=production`
- `MONGODB_PRODUCTION_URI=<your-mongodb-uri>`
- `PORT` (Railway injects this automatically)
- `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`, `S3_PUBLIC_URL` (any S3-compatible provider; set `S3_FORCE_PATH_STYLE=false` for AWS S3)

Optional:
- `CORS_ORIGIN` (used in non-production; defaults to `http://localhost:5173`)
- `UPLOAD_MAX_IMAGE_SIZE_MB` (profile picture size limit, default `5`) and `VITE_UPLOAD_MAX_IMAGE_SIZE_MB` (same value, baked into the client at build time)

Note: in Railway Docker deploys, the container now runs `seed:dummy-user` automatically before starting the API (skipped unless `DEMO_USER_PASSWORD` is set).
