#!/usr/bin/env bash
# Production deploy step. Plesk runs this after it pulls main into the app
# folder (os.ecohubs.community → Git → "Deployment actions"); a push to main
# reaches Plesk through the GitHub webhook.
#
# It installs dependencies, builds into build-next/, moves that build into place
# (scripts/publish-build.mjs) and restarts the app. The running app keeps its
# files until then, so nobody sees an error page. It does NOT touch the
# database: migrations are applied by hand with `sqlite3 -bail` (see the header
# of drizzle/0002 onward). Apply a migration before pushing code that needs it.
#
# The webhook fires for pushes to any branch, and Plesk re-deploys main each
# time, so the script skips the build when main has not moved since the last
# successful run. FORCE=1 builds anyway:
#
#     FORCE=1 bash scripts/deploy.sh
#
# If install or build fails, the live build/ stays untouched and the app keeps
# running the version it has. Output is appended to logs/deploy.log.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"

export PATH="/opt/plesk/node/22/bin:$PATH"
# No terminal here: pnpm must never stop to ask a question.
export CI=true

mkdir -p tmp logs
exec > >(tee -a logs/deploy.log) 2>&1

# Two pushes close together would otherwise run two builds into one folder.
exec 9>tmp/deploy.lock
flock 9

log() { echo "[$(date -Is)] deploy: $*"; }
trap 'log "FAILED (line $LINENO), app not restarted"' ERR

# Plesk keeps its copy of the repository next to the app folder.
PLESK_REPO="${PLESK_REPO:-$APP_DIR/../git/ecohubsOS.git}"
COMMIT="$(git --git-dir="$PLESK_REPO" rev-parse refs/heads/main 2>/dev/null || echo unknown)"

if [[ "${FORCE:-0}" != 1 && "$COMMIT" != unknown && -f tmp/deployed-commit &&
	"$(cat tmp/deployed-commit)" == "$COMMIT" ]]; then
	log "main is still at ${COMMIT:0:7}, nothing to build"
	exit 0
fi

log "building ${COMMIT:0:7}"
pnpm install --frozen-lockfile
rm -rf build-next
BUILD_DIR=build-next pnpm build
node scripts/publish-build.mjs build-next build tmp/builds
rm -rf build-next
touch tmp/restart.txt
echo "$COMMIT" > tmp/deployed-commit
log "done, app restarting on ${COMMIT:0:7}"
