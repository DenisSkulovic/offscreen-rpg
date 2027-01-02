#!/bin/sh
# `pnpm dev:load:pages <pages>` (DEV-95): what that many open story pages cost one API process, on a
# database and a Redis of its own. Needs Docker.
set -eu
# shellcheck source=infra/development/load/own-server.sh
. "$(dirname "$0")/own-server.sh"
pnpm exec turbo run build --filter=@offscreen/api... >&2
start_server "storyhand-load-pages-$checkout" 2g -c fsync=off -c shared_preload_libraries=pg_stat_statements
start_redis "storyhand-load-redis-$checkout"
node infra/development/load/pages.ts "$@"
