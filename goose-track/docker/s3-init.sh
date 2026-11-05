#!/bin/sh
# One-shot bootstrap for the SeaweedFS S3 bucket (runs in the `s3-init` service).
#
# Creates the uploads bucket, registers the API access key and grants anonymous
# read on the bucket. Safe to re-run: every step is skipped or a no-op when it
# was already done. Exits non-zero only if the bucket really isn't there after
# a few attempts, and says why.
#
# NOTE: `weed shell` prints errors but usually exits 0, so this script never
# trusts its exit code - it checks the actual state instead.
set -u

: "${S3_BUCKET:?S3_BUCKET is required}"
: "${S3_ACCESS_KEY:?S3_ACCESS_KEY is required}"
: "${S3_SECRET_KEY:?S3_SECRET_KEY is required}"
MASTER="${S3_MASTER:-s3:9333}"
FILER_URL="${S3_FILER_URL:-http://s3:8888/}"
ATTEMPTS="${S3_INIT_ATTEMPTS:-10}"

log() { echo "[s3-init] $*"; }

shell() {
  echo "$1" | weed shell -master="${MASTER}" 2>&1 | sed 's/^/[weed] /'
}

bucket_exists() {
  # `s3.bucket.list` lines look like "[weed]   <bucket-name>"
  shell "s3.bucket.list" | awk '{ print $2 }' | grep -qx "${S3_BUCKET}"
}

access_key_exists() {
  # `s3.configure` with no flags dumps the current identities as JSON.
  shell "s3.configure" | grep -q "\"accessKey\": *\"${S3_ACCESS_KEY}\""
}

log "waiting for SeaweedFS filer at ${FILER_URL} ..."
i=0
until wget -q --spider "${FILER_URL}" 2>/dev/null; do
  i=$((i + 1))
  if [ "$i" -ge 60 ]; then
    log "ERROR: filer did not become reachable after 120s" >&2
    exit 1
  fi
  sleep 2
done

attempt=1
while [ "$attempt" -le "$ATTEMPTS" ]; do
  log "attempt ${attempt}/${ATTEMPTS}"

  if bucket_exists; then
    log "bucket '${S3_BUCKET}' already exists"
  else
    log "creating bucket '${S3_BUCKET}'"
    shell "s3.bucket.create -name ${S3_BUCKET}"
  fi

  if access_key_exists; then
    log "access key '${S3_ACCESS_KEY}' already registered"
  else
    # Re-registering an existing access key is rejected by SeaweedFS as a
    # duplicate, hence the check above.
    log "registering access key '${S3_ACCESS_KEY}' for the API"
    shell "s3.configure -user=api -access_key=${S3_ACCESS_KEY} -secret_key=${S3_SECRET_KEY} -actions=Admin,Read,Write,List,Tagging -apply"
  fi

  # Updating actions for an existing user is allowed, so this is always safe.
  log "allowing anonymous read on '${S3_BUCKET}'"
  shell "s3.configure -user=anonymous -buckets=${S3_BUCKET} -actions=Read -apply"

  if bucket_exists && access_key_exists; then
    log "OK - S3 bucket '${S3_BUCKET}' is ready."
    exit 0
  fi

  log "not ready yet (bucket: $(bucket_exists && echo yes || echo no), key: $(access_key_exists && echo yes || echo no)); retrying in 3s"
  attempt=$((attempt + 1))
  sleep 3
done

log "ERROR: could not prepare bucket '${S3_BUCKET}' after ${ATTEMPTS} attempts." >&2
log "Inspect with:  docker compose logs s3   and   docker compose exec s3 sh -c 'echo s3.bucket.list | weed shell -master=localhost:9333'" >&2
exit 1
