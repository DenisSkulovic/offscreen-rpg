#!/bin/sh
# `pnpm dev:load:money` (DEV-75): how many changes of money a second Usage makes on a database of
# its own with durable commits. Needs Docker.
set -eu
# shellcheck source=infra/development/load/own-server.sh
. "$(dirname "$0")/own-server.sh"
# Before any work of our own, so it is what else the computer does (DEV-78).
LOAD_BEFORE=$(node -p 'require("node:os").loadavg()[0]')
export LOAD_BEFORE
pnpm exec turbo run build --filter=@offscreen/db... --filter=@offscreen/usage... --output-logs=errors-only >&2
start_server "storyhand-load-money-$checkout" 2g -c fsync=on
node infra/development/load/money.ts
