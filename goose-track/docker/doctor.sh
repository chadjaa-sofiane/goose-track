#!/bin/sh
# Collects everything needed to explain "the API on :3000 doesn't have route X".
# Usage (from the repo root):  sh docker/doctor.sh        (add sudo if needed)
# Paste the whole output when asking for help.

cd "$(dirname "$0")/.." || exit 1
DC="${DC:-docker compose}"
hr() { printf '\n=== %s ===\n' "$1"; }

hr "1. repo on disk - does the working tree contain the feature?"
echo "pwd: $(pwd)"
git rev-parse --short HEAD 2>/dev/null && git status --short | head -20
printf 'health route in src/index.ts:        '; grep -c "api/v1/health" packages/api/src/index.ts
printf "avatar route in routes/user/index.ts: "; grep -c "'/avatar'" "packages/api/src/routes/user/index.ts"
printf 'controller file present:              '; [ -f "packages/api/src/routes/user/controllers/updateUserAvatar.ts" ] && echo yes || echo NO
if [ -d "packages/api/src/routes/user " ]; then
  echo "WARNING: stale directory 'packages/api/src/routes/user ' (trailing space) still exists - delete it:"
  echo "         rm -rf \"packages/api/src/routes/user \""
fi
printf 'compose file used from root:          '; ls docker-compose.y*ml 2>/dev/null | tr '\n' ' '; echo
grep -q "seaweedfs" docker-compose.yaml 2>/dev/null && echo "root docker-compose.yaml: current (has s3 service)" || echo "root docker-compose.yaml: OLD/STALE or missing"

hr "2. who is listening on :3000 and :5173 on the host?"
(command -v ss >/dev/null && ss -ltnp 2>/dev/null | grep -E ':(3000|5173) ') || \
(command -v lsof >/dev/null && lsof -nP -iTCP:3000 -iTCP:5173 -sTCP:LISTEN) || echo "(ss/lsof not available)"
echo "hint: 'docker-proxy' = a container; 'bun'/'node' = a process started outside Docker"

hr "3. what does the host get from :3000?"
printf 'GET /api/v1/health -> '; curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/v1/health
printf 'PUT /api/v1/user/avatar -> '; curl -s -o /dev/null -w '%{http_code}  (401 = new code, 404 = old code)\n' -X PUT http://localhost:3000/api/v1/user/avatar

hr "4. docker compose view (project: $($DC config --format json 2>/dev/null | sed -n 's/.*"name": *"\([^"]*\)".*/\1/p' | head -1))"
$DC ps -a 2>&1
echo "--- all containers publishing 3000 (any project) ---"
docker ps -a --filter publish=3000 --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}' 2>&1

hr "5. inside the api container"
if $DC ps --status running --services 2>/dev/null | grep -qx api; then
  $DC exec -T api sh -c '
    echo "mounted source has health route: $(grep -c api/v1/health /app/src/index.ts)";
    echo "node_modules has @aws-sdk/client-s3: $([ -d /app/node_modules/@aws-sdk/client-s3 ] && echo yes || echo NO)";
    echo "node_modules has multer:            $([ -d /app/node_modules/multer ] && echo yes || echo NO)";
    echo "processes:"; for p in /proc/[0-9]*; do c=$(tr "\0" " " < "$p/cmdline" 2>/dev/null); [ -n "$c" ] && echo "  $(basename "$p")  $c"; done;
    echo "health from inside: $(bun -e "fetch(\"http://localhost:3000/api/v1/health\").then(r => r.status + \" \" + r.headers.get(\"content-type\")).then(console.log).catch(e => console.log(String(e)))" 2>&1)";
  ' 2>&1
else
  echo "api container is NOT running"
fi

hr "6. last api logs"
$DC logs --no-color --tail 40 api 2>&1

hr "done"
