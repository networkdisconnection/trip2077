#!/usr/bin/env bash
# CI, the same on GitHub Actions and on your own machine (bash, git, openssl, curl, Docker with Compose):
#     tools/ci/run.sh checks   code, types, pages, trip data, translations, generated files, packages,
#                              secrets; what npm run check does, all at the same time
#     tools/ci/run.sh stack    the whole site, started for real on networks of its own next to a stub
#                              instead of the services outside: imports the trip, asks the API as a
#                              visitor and as an editor, looks for private data in every answer
#                              (npm run audit:public) and opens the pages in Chromium
#     tools/ci/run.sh          both
# Touches no running site: own project, own names, no published port, everything in a temporary
# folder, removed at the end. Prints PASS or FAIL per step; exit code 1 when one failed.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
PART=${1:-all}
case $PART in all | checks | stack) ;; *) echo "usage: tools/ci/run.sh [checks|stack]"; exit 2 ;; esac
TMP=$(mktemp -d)
NODE_IMG=node:26.15.1-alpine
GITLEAKS_IMG=ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f
SHELLCHECK_IMG=koalaman/shellcheck-alpine:v0.11.0@sha256:9955be09ea7f0dbf7ae942ac1f2094355bb30d96fffba0ec09f5432207544002
PROJECT=trip2077-ci
CI_TMP=$TMP CI_USER=$(id -u):$(id -g) CI_POS_TOKEN=$(openssl rand -hex 24)
export CI_TMP CI_USER CI_POS_TOKEN
compose() { docker compose -f compose.yaml -f tools/ci/compose.ci.yaml --project-directory . "$@"; }
# a throwaway Node container on this folder, as the current user
node_run() { docker run --rm -i -u "$CI_USER" -v "$PWD:/work" -w /work -e HOME=/tmp -e NPM_CONFIG_UPDATE_NOTIFIER=false "$@"; }

names=()
step() {   # step "name" command...   in the background, at most four at a time
    local log=$TMP/step${#names[@]}
    names+=("$1")
    shift
    while [ "$(jobs -rp | wc -l)" -ge 4 ]; do wait -n; done
    { local t=$SECONDS; "$@"; echo "$? $((SECONDS - t))" > "$log.rc"; } > "$log.log" 2>&1 &
}
now() {   # the same, but waits for it; fails when it failed
    step "$@"
    wait
    [ "$(cut -d' ' -f1 "$TMP/step$((${#names[@]} - 1)).rc" 2>/dev/null)" = 0 ]
}
finish() {   # what every step said, then the list; on GitHub also the job's summary and a failed step's end as an annotation
    local i rc took line failed=0 results=()
    wait
    for i in "${!names[@]}"; do
        rc=stopped took='?'
        [ ! -f "$TMP/step$i.rc" ] || read -r rc took < "$TMP/step$i.rc"
        if [ "$rc" = 0 ]; then line=PASS; else line=FAIL; failed=1; fi
        results+=("$line  ${names[i]} ($took s)")
        if [ -n "${GITHUB_ACTIONS:-}" ] && [ $line = PASS ]; then
            echo "::group::${results[i]}"; cat "$TMP/step$i.log"; echo "::endgroup::"
        else
            echo "== ${results[i]}"; cat "$TMP/step$i.log"
        fi
        [ -z "${GITHUB_ACTIONS:-}" ] || [ $line = PASS ] ||
            echo "::error title=${names[i]}::$(grep -v '^OK\|s  OK ' "$TMP/step$i.log" | tail -n 25 | cut -c1-300 | sed 's/%/%25/g; s/\r/%0D/g' | sed ':a;N;$!ba;s/\n/%0A/g')"
    done
    echo
    printf '%s\n' "${results[@]}"
    [ -z "${GITHUB_STEP_SUMMARY:-}" ] || { echo "### $PART"; printf '%s\n' '```' "${results[@]}" '```'; } >> "$GITHUB_STEP_SUMMARY"
    if [ $failed -eq 0 ]; then echo "RESULT: PASS"; else echo "RESULT: FAIL"; fi
    exit $failed
}
STARTED=''
cleanup() {
    [ -z "$STARTED" ] || compose down --remove-orphans --timeout 3 > /dev/null 2>&1
    rm -rf "$TMP"
}
trap cleanup EXIT

# --- checks ---
packages() {
    if [ -L node_modules ]; then rm node_modules; fi
    [ -z "${GITHUB_ACTIONS:-}" ] && [ -f node_modules/.package-lock.json ] && [ ! package-lock.json -nt node_modules/.package-lock.json ] && { echo "node_modules is up to date"; return; }
    node_run "$NODE_IMG" npm ci --ignore-scripts --no-audit --no-fund
}
secrets() {   # the files git knows, without node_modules
    mkdir -p "$TMP/tree" && git ls-files -z --cached --others --exclude-standard | tar --null -T - -cf - | tar -xf - -C "$TMP/tree" &&
        docker run --rm --network none -u "$CI_USER" -v "$TMP/tree:/scan:ro" "$GITLEAKS_IMG" dir /scan --redact --verbose --no-banner --no-color --exit-code 1
}
checks() {
    now "npm ci" packages || return
    local c
    for c in typecheck lint html data public i18n rail validator errors sw security-txt refs; do step "npm run $c" node_run "$NODE_IMG" npm run -s "$c"; done
    step "npm audit" node_run "$NODE_IMG" npm audit --audit-level=high
    step "gitleaks" secrets
    step "shellcheck" docker run --rm --network none -v "$PWD:/w:ro" -w /w "$SHELLCHECK_IMG" shellcheck --severity=warning tools/ci/run.sh
    step "compose.yaml" docker compose -f compose.yaml config -q
}

# --- stack ---
start() {
    mkdir -p "$TMP/pb_data" "$TMP/out" && cp -r nginx "$TMP/nginx" || return
    # the CI network's gateway takes the place of the Cloudflare tunnel's address
    sed -i -E 's/^( +)[0-9.]+( +\$trip_tunnel_client;)/\110.207.78.1\2/' "$TMP/nginx/trip2077.conf"
    grep -q '^ *10\.207\.78\.1 *\$trip_tunnel_client;' "$TMP/nginx/trip2077.conf" || { echo "the tunnel's address was not found in nginx/trip2077.conf"; return 1; }
    compose build --quiet pocketbase && compose up -d --wait --wait-timeout 120 && compose exec -T web nginx -t && compose ps --format '{{.Service}} {{.Status}}'
}
import() {   # the trip in, out again, and nothing lost on the way
    compose exec -T pocketbase /pb/pocketbase trip-import /pb/seed/trip.json &&
        compose exec -T pocketbase /pb/pocketbase trip-export &&
        node_run -v "$TMP/pb_data:/pb_data" "$NODE_IMG" node tools/export-trip.mjs --from /pb_data/trip-export.json --check
}
accounts() {   # random, for this run only; the superuser's comes through stdin, never an argument
    local p
    p=$(openssl rand -hex 24)
    printf 'ci-owner@example.com\n%s\n' "$p" | compose exec -T pocketbase sh -c 'read -r E; read -r P; exec /pb/pocketbase superuser upsert "$E" "$P"' > /dev/null || return
    printf '{"superuser":{"email":"ci-owner@example.com","password":"%s"},"editor":{"email":"ci-editor@example.com","password":"%s"}}' "$p" "$(openssl rand -hex 24)" > "$TMP/accounts.json"
}
api() { node_run --network "${PROJECT}_default" --network "${PROJECT}_home" --network "${PROJECT}_gps-link" "$NODE_IMG" node tools/ci/api.mjs < "$TMP/accounts.json"; }
audit() { node_run --network "${PROJECT}_default" -v "$TMP/pb_data:/pb_data" "$NODE_IMG" node tools/audit-public.mjs http://10.207.78.10:8080 --db /pb_data/data.db; }
pages() {
    sed -E 's/.*"editor":(\{[^}]*\}).*/\1/' "$TMP/accounts.json" |
        node_run --network "${PROJECT}_default" --network "${PROJECT}_home" --shm-size 512m -v "$TMP/out:/out" trip2077-ci-chromium:test node tools/ci/browser.mjs /out
}
backup() {   # a backup holds the whole database; the zip is complete
    compose exec -T pocketbase /pb/pocketbase trip-backup && unzip -tq "$TMP"/pb_data/backups/manual_*.zip && unzip -l "$TMP"/pb_data/backups/manual_*.zip | grep 'data\.db'
}
quiet_logs() {   # no crash and no error of the hooks in PocketBase's output
    compose logs --no-color pocketbase > "$TMP/pb.log" 2>&1
    ! grep -iE 'panic|goroutine|TypeError|ReferenceError|failed to (load|run)' "$TMP/pb.log"
}
stack() {
    STARTED=1
    step "Chromium image" docker build -q -t trip2077-ci-chromium:test tools/ci/chrome
    [ "$PART" = all ] || step "npm ci" packages
    now "start the site" start || { compose logs --no-color --tail 40; return; }
    now "import the trip, export it again" import || return
    now "accounts" accounts || return
    now "API as a visitor and as an editor" api
    step "npm run audit:public" audit
    step "pages in Chromium" pages
    step "backup" backup
    wait
    now "PocketBase's log" quiet_logs
    [ -z "${CI_OUT:-}" ] || cp "$TMP"/out/*.png "$CI_OUT"/ 2>/dev/null
}

[ "$PART" = stack ] || checks
[ "$PART" = checks ] || stack
finish
