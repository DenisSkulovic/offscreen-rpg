#!/usr/bin/env bash
# Common host lock for every writer of the release edge route (kind-offscreen-release).
# Sourceable: defines acquire_release_edge_lock (fixed open FD 9, nonblocking flock).
# Executable modes:
#   edge-route-lock.sh -- <command> [args...]   acquire, then exec the exact argv retaining FD 9
#   edge-route-lock.sh --verify-fd9             validate the inherited FD 9 is the held canonical lock
# Local owner serialization only (not a cross-host Kubernetes lock). The lock file is never unlinked.
# There is deliberately no skip-lock switch.

RELEASE_EDGE_LOCK_FD=9

_release_edge_lock_paths() {
  [[ -n "${HOME:-}" && "$HOME" == /* ]] || { echo "edge lock refused: HOME is unset or not absolute." >&2; return 1; }
  RELEASE_EDGE_LOCK_DIR="$HOME/.local/state/offscreen/locks"
  RELEASE_EDGE_LOCK_FILE="$RELEASE_EDGE_LOCK_DIR/kind-offscreen-release-edge.lock"
}

# Validate directory ownership/mode and the lock file type (no symlink, regular, owned by this user).
_release_edge_lock_validate_path() {
  local me mode
  me="$(id -u)"
  if [[ -L "$RELEASE_EDGE_LOCK_DIR" ]]; then
    echo "edge lock refused: lock directory is a symlink." >&2; return 1
  fi
  [[ -d "$RELEASE_EDGE_LOCK_DIR" ]] || { echo "edge lock refused: lock directory is absent." >&2; return 1; }
  [[ "$(stat -c '%u' "$RELEASE_EDGE_LOCK_DIR")" == "$me" ]] || { echo "edge lock refused: lock directory has a foreign owner." >&2; return 1; }
  mode="$(stat -c '%a' "$RELEASE_EDGE_LOCK_DIR")" || return 1
  [[ "$mode" == "700" ]] || { echo "edge lock refused: lock directory mode is ${mode}, expected 700." >&2; return 1; }
  if [[ -L "$RELEASE_EDGE_LOCK_FILE" ]]; then
    echo "edge lock refused: lock file is a symlink." >&2; return 1
  fi
  if [[ -e "$RELEASE_EDGE_LOCK_FILE" ]]; then
    [[ -f "$RELEASE_EDGE_LOCK_FILE" ]] || { echo "edge lock refused: lock file is not a regular file." >&2; return 1; }
    [[ "$(stat -c '%u' "$RELEASE_EDGE_LOCK_FILE")" == "$me" ]] || { echo "edge lock refused: lock file has a foreign owner." >&2; return 1; }
  fi
}

# Compare dev:inode:owner of FD 9 and of the exact regular lock file.
_release_edge_lock_fd_matches_path() {
  local fd_id path_id
  fd_id="$(stat -L -c '%d:%i:%u' "/proc/self/fd/${RELEASE_EDGE_LOCK_FD}" 2>/dev/null)" || return 1
  [[ -f "/proc/self/fd/${RELEASE_EDGE_LOCK_FD}" ]] || return 1
  path_id="$(stat -c '%d:%i:%u' "$RELEASE_EDGE_LOCK_FILE" 2>/dev/null)" || return 1
  [[ -n "$fd_id" && "$fd_id" == "$path_id" ]]
}

acquire_release_edge_lock() {
  _release_edge_lock_paths || return 1
  command -v flock >/dev/null 2>&1 || { echo "edge lock refused: flock is unavailable." >&2; return 1; }
  if [[ ! -e "$RELEASE_EDGE_LOCK_DIR" && ! -L "$RELEASE_EDGE_LOCK_DIR" ]]; then
    (umask 077 && mkdir -p -m 700 "$RELEASE_EDGE_LOCK_DIR") || return 1
  fi
  _release_edge_lock_validate_path || return 1
  # Append mode: creates the regular owner file, never truncates or unlinks it.
  (umask 077 && exec 9>>"$RELEASE_EDGE_LOCK_FILE") 2>/dev/null || { echo "edge lock refused: lock file cannot be opened." >&2; return 1; }
  _release_edge_lock_validate_path || return 1
  exec 9>>"$RELEASE_EDGE_LOCK_FILE" || return 1
  if ! _release_edge_lock_fd_matches_path; then
    exec 9>&-
    echo "edge lock refused: opened descriptor is not the canonical lock file." >&2
    return 1
  fi
  if ! flock -n 9; then
    exec 9>&-
    echo "edge lock refused: another release edge writer holds the lock." >&2
    return 1
  fi
}

verify_release_edge_lock_fd9() {
  _release_edge_lock_paths || return 1
  command -v flock >/dev/null 2>&1 || { echo "edge lock verify refused: flock is unavailable." >&2; return 1; }
  _release_edge_lock_validate_path || return 1
  [[ -e "$RELEASE_EDGE_LOCK_FILE" ]] || { echo "edge lock verify refused: lock file is absent." >&2; return 1; }
  _release_edge_lock_fd_matches_path || { echo "edge lock verify refused: FD 9 is not the canonical lock file." >&2; return 1; }
  # Same open file description already holding the lock converts; another holder or no FD fails.
  flock -n 9 || { echo "edge lock verify refused: FD 9 does not hold the lock." >&2; return 1; }
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  set -euo pipefail
  case "${1:-}" in
    --verify-fd9)
      [[ $# -eq 1 ]] || { echo "usage: edge-route-lock.sh --verify-fd9" >&2; exit 2; }
      verify_release_edge_lock_fd9 || exit 1
      ;;
    --)
      shift
      [[ $# -ge 1 ]] || { echo "usage: edge-route-lock.sh -- <command> [args...]" >&2; exit 2; }
      acquire_release_edge_lock || exit 1
      exec "$@"
      ;;
    *)
      echo "usage: edge-route-lock.sh -- <command> [args...] | --verify-fd9" >&2
      exit 2
      ;;
  esac
fi
