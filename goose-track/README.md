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
