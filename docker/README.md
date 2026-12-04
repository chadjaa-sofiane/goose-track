# Docker setup

The local stack is defined in **`docker-compose.yaml` at the repo root** (this
folder only holds helper scripts). Services:

- `mongo` – MongoDB
- `s3` – SeaweedFS, S3-compatible object storage for profile images and task attachments
- `s3-init` – one-shot job (`docker/s3-init.sh`) that creates the two buckets + access key, then exits
- `api` – Bun backend (hot reload)
- `client` – Vite frontend (hot reload)

## Run

From the project root — no other preparation is needed:

```bash
cp .env.example .env          # optional: every value has a dev default
docker compose up -d --build
```

`.env` in the root is picked up automatically. On boot the `api` container
generates the JWT key pair (`packages/api/*.pem`) if it is missing and both
`api` and `client` re-sync `node_modules` with their `package.json`, so adding
dependencies never requires `down -v`.

| Service       | URL                     | Notes                                                        |
| ------------- | ----------------------- | ------------------------------------------------------------ |
| client        | http://localhost:5173   |                                                              |
| api           | http://localhost:3000   |                                                              |
| mongo         | localhost:27017         |                                                              |
| s3 (S3 API)   | http://localhost:8333   | objects: `http://localhost:8333/<bucket>/<key>`              |
| s3 filer UI   | http://localhost:8888   | browse stored files (`/buckets/<bucket>/…`), no auth         |

## Startup order

```
mongo (healthy) ─┬─▶ api ─▶ client
s3 (healthy)  ───┤
                 └─▶ s3-init (one-shot, runs alongside api)
```

`api` deliberately does **not** wait for `s3-init`: a storage bootstrap problem
must never leave the app stuck in `Created`. Instead the API probes the bucket
on boot and prints either `object storage ready: …` or a yellow
`object storage NOT reachable …` warning in `docker compose logs api`.

`s3-init` runs `docker/s3-init.sh` via `weed shell`:
1. creates the `S3_BUCKET` bucket (default `goose-track-uploads`) and the `S3_ATTACHMENTS_BUCKET` bucket (default `goose-track-attachments`) if missing,
2. registers `S3_ACCESS_KEY` / `S3_SECRET_KEY` as an identity with full access (used by the API) — skipped when the key already exists, because SeaweedFS rejects duplicates,
3. grants **anonymous read** on `S3_BUCKET` only, so profile images work directly in `<img src>`. The attachments bucket gets **no** anonymous access: attachments are downloaded through `GET /api/v1/tasks/:id/attachments/:attachmentId`, which checks that the task belongs to the logged-in user,
4. verifies both buckets + the key are present (retrying up to 10×) and exits 0 — otherwise exits 1 with a clear error.

It never trusts `weed shell`'s exit code (it prints errors but exits 0) and is
safe to re-run on every `up`.

## Troubleshooting

**`api` / `client` show no logs, no ports, status `Created`** — a dependency
didn't come up (`mongo` or `s3` unhealthy), so Compose never started them:

```bash
docker compose ps -a                 # look for "unhealthy" / non-zero "Exited"
docker compose logs s3 mongo
docker compose up -d                 # retry once the cause is fixed
```

**`404 Cannot PUT /api/v1/user/avatar` (or any route you know exists)** — the
process on port 3000 is running older code than your working tree. Run the
collector and read it top to bottom (section 1 = files on disk, 2 = who owns
the port, 3 = what answers, 5 = what's inside the container):

```bash
sudo sh docker/doctor.sh
```

Or by hand:

```bash
curl -s http://localhost:3000/api/v1/health     # new build: JSON with "avatarUpload": true, "taskAttachments": true; old build: 404
sudo ss -ltnp | grep ':3000'                    # docker-proxy → container; "bun" → a bare-metal API process
sudo docker compose ps                          # is goose_track_api Up, and from project "goose-track"?
sudo docker compose logs api --tail 30          # watch for "the server is working on PORT"
```

Stop the stale process (bare-metal `bun`/turbo dev server, or a container from
an old project: `docker compose -p docker down --remove-orphans`) and run
`docker compose up -d --build` again.

**Uploads fail / `object storage NOT reachable` in the api logs**

```bash
docker compose logs s3-init          # should end with "[s3-init] OK - S3 buckets '…' (public read) and '…' (private) are ready."
docker compose up -d s3-init         # re-run the bootstrap (idempotent)
```

Check that the attachments bucket is really private (anonymous requests must
be refused, unlike the uploads bucket):

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8333/goose-track-attachments/   # expect 403
```

**`Cannot find package '…'` in `api`/`client` logs** — stale `node_modules`
volume. The entrypoints now sync on boot, but the brute-force fix is
`docker compose up -d --build -V` (`-V` recreates anonymous volumes).

**Stale or wrong compose file** — always run from the repo root; there is only
one `docker-compose.yaml` now.

## Stop

```bash
docker compose down
```

## Remove DB + uploads volumes too

```bash
docker compose down -v
```

## Talk to the bucket from your host

Any S3 client works, e.g. the AWS CLI:

```bash
AWS_ACCESS_KEY_ID=goosetrack AWS_SECRET_ACCESS_KEY=goosetrack-secret \
  aws --endpoint-url http://localhost:8333 s3 ls s3://goose-track-uploads/
```
