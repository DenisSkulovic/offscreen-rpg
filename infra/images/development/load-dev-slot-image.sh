#!/bin/bash
# Build the shared dev image once per fingerprint, then alias one slot role tag.
# A second slot or role waits on the fingerprint lock and must not build again.
set -euo pipefail
repo="$(cd "$(dirname "$0")/../../.." && pwd)"
test -f "$repo/package.json"

tilt_ref_mode=false
agent_mode=false
api_foundation_mode=false
slot=""
role=""
cluster="offscreen-dev"

if [[ "${1:-}" == --tilt-ref ]]; then
  tilt_ref_mode=true
  expected_ref="${2:?expected image ref with --tilt-ref}"
  if [[ "${expected_ref}" =~ ^offscreen-lab-dev-workspace: ]]; then
    echo "refusing legacy dev workspace ref ${expected_ref}" >&2
    exit 1
  fi
  if [[ ! "${expected_ref}" =~ ^offscreen-dev-workspace:dev-[1-9][0-9]*-(web|api|authority|worker)$ ]]; then
    slot_env="${OFFSCREEN_DEV_SLOT:-}"
    if [[ ! "$slot_env" =~ ^dev-[1-9][0-9]*$ ]]; then
      echo "refusing ref ${expected_ref} without valid OFFSCREEN_DEV_SLOT" >&2
      exit 1
    fi
    if [[ "${expected_ref}" =~ ^offscreen-dev-workspace: ]]; then
      echo "refusing malformed slot ref ${expected_ref}" >&2
      exit 1
    fi
    echo "refusing ref ${expected_ref}" >&2
    exit 1
  fi
  parsed="${expected_ref#offscreen-dev-workspace:}"
  ref_role="${parsed##*-}"
  ref_slot="${parsed%-${ref_role}}"
  slot_env="${OFFSCREEN_DEV_SLOT:-}"
  if [[ ! "$slot_env" =~ ^dev-[1-9][0-9]*$ ]] || [[ "$ref_slot" != "$slot_env" ]]; then
    echo "refusing slot ref ${expected_ref} for OFFSCREEN_DEV_SLOT=${slot_env:-unset}" >&2
    exit 1
  fi
  receipt_key="$ref_role"
  if [[ "$ref_role" == authority ]]; then
    receipt_key="game-authority"
  fi
  export OFFSCREEN_IMAGE_REF_FILE="$repo/.offscreen/tilt-image-refs/${ref_slot}/${receipt_key}.ref"
  rm -f "$OFFSCREEN_IMAGE_REF_FILE"
  unset OFFSCREEN_IMAGE_FINGERPRINT
  slot="$ref_slot"
  role="$ref_role"
  cluster="offscreen-dev"
elif [[ "${1:-}" == --agent-artifact ]]; then
  # Explicit internal dev-only mode for the optional agent artifact. No other
  # flag, ref or cluster is accepted; the ref is derived from the fingerprint.
  agent_mode=true
  slot="${2:?slot with --agent-artifact}"
  if [[ $# -ne 2 || ! "$slot" =~ ^dev-[1-9][0-9]*$ ]]; then
    echo "refusing agent artifact request ${*}" >&2
    exit 1
  fi
  role="agent"
  cluster="offscreen-dev"
elif [[ "${1:-}" == --api-foundation-artifact ]]; then
  # Explicit internal dev-only mode for the optional API foundation artifact.
  # Exact arity: --api-foundation-artifact dev-N. No other flag, ref, alias or
  # cluster is accepted; the ref is derived from the full fingerprint.
  api_foundation_mode=true
  slot="${2:?slot with --api-foundation-artifact}"
  if [[ $# -ne 2 || ! "$slot" =~ ^dev-[1-9][0-9]*$ ]]; then
    echo "refusing api foundation artifact request ${*}" >&2
    exit 1
  fi
  role="api-foundation"
  cluster="offscreen-dev"
else
  slot="${1:?slot}"
  role="${2:?role}"
  cluster="${3:-offscreen-dev}"
  if [[ "$cluster" == @* ]]; then cluster="${4:-offscreen-dev}"; fi
  case "$role" in
    all|web|api|authority|worker) ;;
    *)
      echo "refusing role ${role}" >&2
      exit 1
      ;;
  esac
  if [[ "$cluster" != "offscreen-dev" || ! "$slot" =~ ^dev-[1-9][0-9]*$ ]]; then
    echo "refusing image target ${cluster}/${slot}" >&2
    exit 1
  fi
fi

cd "$repo"
if [[ "$tilt_ref_mode" != true && -n "${OFFSCREEN_IMAGE_REF_FILE:-}" ]]; then
  rm -f "$OFFSCREEN_IMAGE_REF_FILE"
fi
# shellcheck source=/dev/null
source "$repo/infra/images/common/read-toolchain-pin.sh"
read_offscreen_toolchain_pin "$repo"
# shellcheck source=startup-timing.sh
source "$repo/infra/images/development/startup-timing.sh"
# shellcheck source=build.sh
source "$repo/infra/images/development/build.sh"
# Human-only progress bypasses captured machine stdout/stderr in an interactive
# launch. No arbitrary build output or secrets are sent to the terminal.
image_progress() {
  if [[ "${OFFSCREEN_DEV_PROGRESS:-}" == quiet || "$tilt_ref_mode" == true ]]; then return 0; fi
  if [[ -t 3 ]]; then
    if [[ "${OFFSCREEN_DEV_UI:-}" == plain || "${TERM:-}" == dumb ]]; then
      printf '[dev] images / %s\n' "$*" >&3 || true
    elif [[ -v NO_COLOR ]]; then
      printf '     │  %s\n' "$*" >&3 || true
    else
      printf '\033[90m     │  %s\033[0m\n' "$*" >&3 || true
    fi
  fi
}
if [[ "$tilt_ref_mode" != true && "${OFFSCREEN_DEV_PROGRESS:-}" != quiet ]]; then
  { exec 3>/dev/tty; } 2>/dev/null || true
fi
if [[ "$agent_mode" == true ]]; then
  # Same fingerprint flock discipline as the union artifact: held through build,
  # label check, publish and Kind distribution. No alias, no overwrite.
  unset OFFSCREEN_IMAGE_FINGERPRINT OFFSCREEN_IMAGE_REF_FILE
  mkdir -p "${TMPDIR:-/tmp}/offscreen-dev-image-locks"
  agent_fp_started="$(startup_timing_begin)"
  exec 8>"${TMPDIR:-/tmp}/offscreen-dev-image-locks/.recompute.lock"
  flock 8
  agent_fingerprint="$(computeAgentImageFingerprint)"
  flock -u 8
  if [[ ! "$agent_fingerprint" =~ ^[a-f0-9]{64}$ ]]; then
    echo "refusing agent artifact: unproven fingerprint" >&2
    exit 1
  fi
  startup_timing_end agent-fingerprint images "" "$agent_fp_started"
  exec 9>"${TMPDIR:-/tmp}/offscreen-dev-image-locks/${agent_fingerprint}.lock"
  agent_lock_started="$(startup_timing_begin)"
  flock 9
  startup_timing_end agent-image-lock-wait images "" "$agent_lock_started"
  if [[ "$(computeAgentImageFingerprint)" != "$agent_fingerprint" ]]; then
    echo "refusing agent artifact: recomputed context differs (retry)" >&2
    exit 1
  fi
  ensureAgentArtifact "$agent_fingerprint"
  # Distribution output is held until the source is proven unchanged.
  agent_status=0
  agent_dist_started="$(startup_timing_begin)"
  agent_output="$(node "$repo/infra/images/distribution/kind-image-loader.mjs" agent-artifact "$DEV_AGENT_REF" "$agent_fingerprint" "$DEV_AGENT_DIGEST")" || agent_status=$?
  if [[ "$agent_status" != 0 ]]; then
    if [[ -n "$agent_output" ]]; then printf '%s\n' "$agent_output"; fi
    exit "$agent_status"
  fi
  # Elapsed covers the whole loader call, including its receipt verification.
  startup_timing_end agent-artifact-distribution images "" "$agent_dist_started"
  if [[ "$(computeAgentImageFingerprint)" != "$agent_fingerprint" ]]; then
    echo "refusing agent artifact: source changed during distribution (retry)" >&2
    exit 1
  fi
  if [[ -n "$agent_output" ]]; then printf '%s\n' "$agent_output"; fi
  exit 0
fi
if [[ "$api_foundation_mode" == true ]]; then
  # Full-fingerprint lock api-foundation-<fullhex>.lock (distinct from
  # union-<16hex>.lock and the agent <fullhex>.lock), held through build, label
  # check, publication and Kind distribution. No alias, no overwrite.
  unset OFFSCREEN_IMAGE_FINGERPRINT OFFSCREEN_IMAGE_REF_FILE
  mkdir -p "${TMPDIR:-/tmp}/offscreen-dev-image-locks"
  api_fp_started="$(startup_timing_begin)"
  exec 8>"${TMPDIR:-/tmp}/offscreen-dev-image-locks/.recompute.lock"
  flock 8
  api_fingerprint="$(computeApiFoundationImageFingerprint)"
  flock -u 8
  if [[ ! "$api_fingerprint" =~ ^[a-f0-9]{64}$ ]]; then
    echo "refusing api foundation artifact: unproven fingerprint" >&2
    exit 1
  fi
  startup_timing_end api-foundation-fingerprint images "" "$api_fp_started"
  exec 9>"${TMPDIR:-/tmp}/offscreen-dev-image-locks/api-foundation-${api_fingerprint}.lock"
  api_lock_started="$(startup_timing_begin)"
  flock 9
  startup_timing_end api-foundation-image-lock-wait images "" "$api_lock_started"
  if [[ "$(computeApiFoundationImageFingerprint)" != "$api_fingerprint" ]]; then
    echo "refusing api foundation artifact: recomputed context differs (retry)" >&2
    exit 1
  fi
  ensureApiFoundationArtifact "$api_fingerprint"
  # Distribution output is held until the source is proven unchanged.
  # Fixed loader CLI (implemented by T03), exact arity 4:
  #   node infra/images/distribution/kind-image-loader.mjs api-foundation-artifact <ref> <fullFingerprint> <dockerImageId>
  api_status=0
  api_dist_started="$(startup_timing_begin)"
  api_output="$(node "$repo/infra/images/distribution/kind-image-loader.mjs" api-foundation-artifact "$DEV_API_FOUNDATION_REF" "$api_fingerprint" "$DEV_API_FOUNDATION_DIGEST")" || api_status=$?
  if [[ "$api_status" != 0 ]]; then
    if [[ -n "$api_output" ]]; then printf '%s\n' "$api_output"; fi
    exit "$api_status"
  fi
  startup_timing_end api-foundation-artifact-distribution images "" "$api_dist_started"
  if [[ "$(computeApiFoundationImageFingerprint)" != "$api_fingerprint" ]]; then
    echo "refusing api foundation artifact: source changed during distribution (retry)" >&2
    exit 1
  fi
  if [[ -n "$api_output" ]]; then printf '%s\n' "$api_output"; fi
  exit 0
fi
image_progress "checking fingerprint and waiting for image lock"
fingerprint_hint="${OFFSCREEN_IMAGE_FINGERPRINT:-}"
# A malformed hint must be refused before any lock path is derived or opened.
if [[ -n "$fingerprint_hint" && ! "$fingerprint_hint" =~ ^[a-f0-9]{64}$ ]]; then
  echo "refusing malformed fingerprint hint" >&2
  exit 1
fi
mkdir -p "${TMPDIR:-/tmp}/offscreen-dev-image-locks"
fingerprint_started="$(startup_timing_begin)"
# Factory lock identity is the canonical union tag suffix (16 hex), so every
# invocation that could publish one tag serializes; the full label still
# decides hit or refusal. Held through publication, distribution and receipts.
if [[ -n "$fingerprint_hint" ]]; then
  lock="${TMPDIR:-/tmp}/offscreen-dev-image-locks/union-${fingerprint_hint:0:16}.lock"
  exec 9>"$lock"
  lock_wait_started="$(startup_timing_begin)"
  flock 9
  startup_timing_end image-lock-wait images "" "$lock_wait_started"
  fingerprint_started="$(startup_timing_begin)"
  fingerprint="$(computeDevImageFingerprint)"
  if [[ "$fingerprint" != "$fingerprint_hint" ]]; then
    echo "refusing stale fingerprint hint: recomputed context differs (retry)" >&2
    exit 1
  fi
  fingerprint_cache="invocation"
else
  recompute_lock="${TMPDIR:-/tmp}/offscreen-dev-image-locks/.recompute.lock"
  exec 8>"$recompute_lock"
  flock 8
  fingerprint="$(computeDevImageFingerprint)"
  flock -u 8
  if [[ ! "$fingerprint" =~ ^[a-f0-9]{64}$ ]]; then
    echo "refusing dev image: unproven fingerprint" >&2
    exit 1
  fi
  fingerprint_cache="miss"
  lock="${TMPDIR:-/tmp}/offscreen-dev-image-locks/union-${fingerprint:0:16}.lock"
  exec 9>"$lock"
  startup_timing_end fingerprint images "$fingerprint_cache" "$fingerprint_started"
  lock_wait_started="$(startup_timing_begin)"
  flock 9
  startup_timing_end image-lock-wait images "" "$lock_wait_started"
  # The source may have changed while waiting for the lock.
  if [[ "$(computeDevImageFingerprint)" != "$fingerprint" ]]; then
    echo "refusing dev image: recomputed context differs (retry)" >&2
    exit 1
  fi
fi
if [[ -n "$fingerprint_hint" ]]; then
  startup_timing_end fingerprint images "$fingerprint_cache" "$fingerprint_started"
fi
image_progress "fingerprint verified; checking Docker artifact"
ensureDevArtifact "$fingerprint"
canonical="$DEV_CANONICAL_REF"
digest="$DEV_ARTIFACT_DIGEST"
builds="$DEV_ARTIFACT_BUILDS"
image_progress "artifact ready; builds=$builds; checking node images and aliases"
# Exact immutable target equality proves every alias in one inventory per node.
# Any missing/stale/unreadable identity uses the existing full reconciliation.
warm_hit=false
if [[ "$builds" == 0 ]]; then
  warm_started="$(startup_timing_begin)"
  if node "$repo/infra/images/development/verify-warm-aliases.mjs" "$slot" "$role" "$canonical" "$digest"; then
    warm_hit=true
  else
    startup_timing_end warm-alias-verification images miss "$warm_started"
  fi
fi
if [[ "$warm_hit" == true ]]; then
  assertUnionSourceFresh "$fingerprint"
  startup_timing_end warm-alias-verification images hit "$warm_started"
  if [[ -n "${OFFSCREEN_IMAGE_REF_FILE:-}" ]]; then
    write_image_ref_receipt "$OFFSCREEN_IMAGE_REF_FILE" "$canonical"
  fi
  image_progress "warm image reuse verified on both nodes"
  echo "builds=0 kindLoads=0 digest=${digest} ref=${canonical} warmAliasProof=hit"
  exit 0
fi
image_progress "reconciling canonical image on Kind nodes"
kind_started="$(startup_timing_begin)"
kind_json="$(node "$repo/infra/images/distribution/kind-image-loader.mjs" dev "$canonical" "$digest")"
startup_timing_end kind-distribution images "" "$kind_started"
image_progress "canonical distribution verified; reconciling slot aliases"
kind_loads="$(node --input-type=module -e "
const receipt = JSON.parse(process.argv[1]);
process.stdout.write(String(receipt.loadedNodes.length));
" "$kind_json")"
alias_started="$(startup_timing_begin)"
node "$repo/infra/images/development/verify-warm-aliases.mjs" --reconcile "$slot" "$role" "$canonical" "$digest"
startup_timing_end alias-reconciliation images "" "$alias_started"
image_progress "all requested aliases verified"
assertUnionSourceFresh "$fingerprint"
if [[ -n "${OFFSCREEN_IMAGE_REF_FILE:-}" ]]; then
  write_image_ref_receipt "$OFFSCREEN_IMAGE_REF_FILE" "$canonical"
fi
echo "builds=${builds} kindLoads=${kind_loads} digest=${digest} ref=${canonical}"