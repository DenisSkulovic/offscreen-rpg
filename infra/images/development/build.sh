# Sourced dev image factory helpers. Caller holds the fingerprint flock through
# distribution and alias tagging.
# shellcheck shell=bash

write_image_ref_receipt() {
  local target="$1"
  local value="$2"
  local dir
  dir="$(dirname "$target")"
  mkdir -p "$dir"
  local tmp
  tmp="$(mktemp "${dir}/.ref.XXXXXX")"
  printf '%s\n' "$value" > "$tmp"
  mv -f "$tmp" "$target"
}

# Full context hash for the union dev image. Caller must hold the fingerprint flock.
computeDevImageFingerprint() {
  node --input-type=module -e "
import { fingerprintDevImageContext, UNION_ROLE_FILTER } from './infra/images/development/image-plan.mjs';
const result = fingerprintDevImageContext(process.cwd(), { roleFilter: UNION_ROLE_FILTER });
if (!result.ok) { console.error(result.reason); process.exit(2); }
process.stdout.write(result.fingerprint);
"
}

# Read the exact full fingerprint label and the Docker image Id of one ref.
# Sets IMAGE_LABEL and IMAGE_ID. Returns 1 when unreadable, 2 for a malformed Id.
readImageLabelAndId() {
  local ref="$1"
  IMAGE_LABEL=""
  IMAGE_ID=""
  IMAGE_LABEL="$(docker image inspect "$ref" --format '{{index .Config.Labels "offscreen.fingerprint"}}' 2>/dev/null)" || return 1
  IMAGE_ID="$(docker image inspect "$ref" --format '{{.Id}}' 2>/dev/null)" || return 1
  [[ "$IMAGE_ID" =~ ^sha256:[a-f0-9]{64}$ ]] || return 2
}

# Refuse unless the working tree still hashes to the verified union fingerprint.
# Caller holds the factory lock; there is no relabel and no automatic retry.
assertUnionSourceFresh() {
  local fingerprint="$1" fresh
  fresh="$(computeDevImageFingerprint)" || return 1
  if [[ "$fresh" != "$fingerprint" ]]; then
    echo "refusing dev image: source fingerprint changed (retry)" >&2
    return 1
  fi
}

# Build or reuse the canonical union dev image for one verified fingerprint.
# The canonical tag carries only 16 hex of the fingerprint, so an existing tag
# is reused only when its full label matches; it is never overwritten.
# Sets DEV_CANONICAL_REF, DEV_ARTIFACT_DIGEST, DEV_ARTIFACT_BUILDS.
# Prints "ref digest" on stdout for machine consumers.
ensureDevArtifact() {
  local fingerprint="$1"
  if [[ ! "$fingerprint" =~ ^[a-f0-9]{64}$ ]]; then
    echo "refusing build: invalid fingerprint" >&2
    return 1
  fi
  DEV_CANONICAL_REF="offscreen-dev-workspace:union-${fingerprint:0:16}"
  DEV_ARTIFACT_BUILDS=0
  local listed temp_tag post_build temp_id status

  # 1. Strict inventory: empty is a miss, only the exact ref is a hit candidate.
  listed="$(docker image ls --filter "reference=${DEV_CANONICAL_REF}" --format '{{.Repository}}:{{.Tag}}')" || {
    echo "refusing build: host image inventory unreadable" >&2
    return 1
  }
  local docker_started
  docker_started="$(startup_timing_begin)"
  if [[ -n "$listed" ]]; then
    if [[ "$listed" != "$DEV_CANONICAL_REF" ]]; then
      echo "refusing dev image: ambiguous host inventory for ${DEV_CANONICAL_REF}" >&2
      return 1
    fi
    # 2. Hit: exact full label and valid Id, else refuse without build/tag/delete.
    status=0
    readImageLabelAndId "$DEV_CANONICAL_REF" || status=$?
    if [[ "$status" == 1 ]]; then
      echo "refusing dev image: label unreadable for ${DEV_CANONICAL_REF}" >&2
      return 1
    elif [[ "$status" != 0 ]]; then
      echo "refusing build: invalid host digest for ${DEV_CANONICAL_REF}" >&2
      return 1
    fi
    if [[ "$IMAGE_LABEL" != "$fingerprint" ]]; then
      echo "refusing dev image: existing ${DEV_CANONICAL_REF} has a different fingerprint label (never overwritten)" >&2
      return 1
    fi
    # 3. A hit must still describe the current source before any publication.
    assertUnionSourceFresh "$fingerprint" || return 1
    DEV_ARTIFACT_DIGEST="$IMAGE_ID"
    if declare -F image_progress >/dev/null; then image_progress "Docker cache hit"; fi
    startup_timing_end docker-build images hit "$docker_started"
  else
    # 2. Miss: build into a unique temp tag, never into the canonical tag.
    if declare -F image_progress >/dev/null; then image_progress "building new Docker generation"; fi
    echo "phase=docker-build role=union" >&2
    temp_tag="offscreen-dev-workspace:union-build-$$-${RANDOM}"
    docker build \
      -f infra/images/development/Dockerfile \
      --build-arg "NODE_IMAGE=${TOOLCHAIN_NODE_IMAGE}" \
      --build-arg "PNPM_VERSION=${PNPM_VERSION}" \
      --label "offscreen.fingerprint=${fingerprint}" \
      -t "$temp_tag" \
      .
    # 3. Source must be unchanged and the temp image must carry our label.
    post_build="$(computeDevImageFingerprint)" || post_build=""
    if [[ "$post_build" != "$fingerprint" ]]; then
      docker rmi "$temp_tag" >/dev/null 2>&1 || true
      echo "refusing build: fingerprint changed during docker build (retry)" >&2
      return 1
    fi
    status=0
    readImageLabelAndId "$temp_tag" || status=$?
    if [[ "$status" != 0 || "$IMAGE_LABEL" != "$fingerprint" ]]; then
      docker rmi "$temp_tag" >/dev/null 2>&1 || true
      echo "refusing build: built image label or digest invalid" >&2
      return 1
    fi
    temp_id="$IMAGE_ID"
    # 4. Another writer may have published the canonical tag during the build.
    listed="$(docker image ls --filter "reference=${DEV_CANONICAL_REF}" --format '{{.Repository}}:{{.Tag}}')" || listed="unreadable"
    if [[ -n "$listed" ]]; then
      docker rmi "$temp_tag" >/dev/null 2>&1 || true
      echo "refusing build: ${DEV_CANONICAL_REF} appeared or became unreadable during build (never overwritten)" >&2
      return 1
    fi
    # 5. Publish once and prove the canonical tag is exactly our image.
    if ! docker tag "$temp_tag" "$DEV_CANONICAL_REF"; then
      docker rmi "$temp_tag" >/dev/null 2>&1 || true
      echo "refusing build: could not publish ${DEV_CANONICAL_REF}" >&2
      return 1
    fi
    status=0
    readImageLabelAndId "$DEV_CANONICAL_REF" || status=$?
    docker rmi "$temp_tag" >/dev/null 2>&1 || true
    if [[ "$status" != 0 || "$IMAGE_LABEL" != "$fingerprint" || "$IMAGE_ID" != "$temp_id" ]]; then
      echo "refusing build: published ${DEV_CANONICAL_REF} does not match the built image" >&2
      return 1
    fi
    DEV_ARTIFACT_DIGEST="$IMAGE_ID"
    DEV_ARTIFACT_BUILDS=1
    startup_timing_end docker-build images miss "$docker_started"
  fi
  printf '%s %s\n' "$DEV_CANONICAL_REF" "$DEV_ARTIFACT_DIGEST"
}

# Full context hash for the optional agent artifact (distinct filter and target).
# Caller must hold the fingerprint flock.
computeAgentImageFingerprint() {
  node --input-type=module -e "
import { fingerprintDevImageContext, AGENT_ROLE_FILTER, AGENT_BUILD_TARGET } from './infra/images/development/image-plan.mjs';
const result = fingerprintDevImageContext(process.cwd(), { roleFilter: AGENT_ROLE_FILTER, target: AGENT_BUILD_TARGET });
if (!result.ok) { console.error(result.reason); process.exit(2); }
process.stdout.write(result.fingerprint);
"
}

# Build or reuse the immutable agent artifact for one verified full fingerprint.
# Caller holds the fingerprint flock. Never overwrites an existing tag, never
# creates an alias. Sets DEV_AGENT_REF, DEV_AGENT_DIGEST, DEV_AGENT_BUILDS.
# Prints nothing on stdout; build output goes to stderr.
ensureAgentArtifact() {
  local fingerprint="$1"
  if [[ ! "$fingerprint" =~ ^[a-f0-9]{64}$ ]]; then
    echo "refusing agent build: invalid fingerprint" >&2
    return 1
  fi
  DEV_AGENT_REF="offscreen-dev-workspace:agent-${fingerprint}"
  DEV_AGENT_BUILDS=0
  local listed recorded temp_tag post_build
  listed="$(docker image ls --filter "reference=${DEV_AGENT_REF}" --format '{{.Repository}}:{{.Tag}}')" || {
    echo "refusing agent build: host image inventory unreadable" >&2
    return 1
  }
  local agent_build_started agent_build_cache=""
  agent_build_started="$(startup_timing_begin)"
  if [[ -n "$listed" ]]; then
    if [[ "$listed" != "$DEV_AGENT_REF" ]]; then
      echo "refusing agent artifact: ambiguous host inventory for ${DEV_AGENT_REF}" >&2
      return 1
    fi
    recorded="$(docker image inspect "$DEV_AGENT_REF" --format '{{index .Config.Labels "offscreen.fingerprint"}}')" || {
      echo "refusing agent artifact: label unreadable for ${DEV_AGENT_REF}" >&2
      return 1
    }
    if [[ "$recorded" != "$fingerprint" ]]; then
      echo "refusing agent artifact: existing ${DEV_AGENT_REF} has a different fingerprint label (never overwritten)" >&2
      return 1
    fi
    # A hit must still describe the current source before distribution.
    post_build="$(computeAgentImageFingerprint)" || post_build=""
    if [[ "$post_build" != "$fingerprint" ]]; then
      echo "refusing agent artifact: source fingerprint changed (retry)" >&2
      return 1
    fi
    if declare -F image_progress >/dev/null; then image_progress "agent artifact cache hit"; fi
    agent_build_cache=hit
  else
    if declare -F image_progress >/dev/null; then image_progress "building agent artifact"; fi
    echo "phase=docker-build role=agent" >&2
    temp_tag="offscreen-dev-workspace:agent-build-$$-${RANDOM}"
    docker build \
      --target agent-runtime \
      -f infra/images/development/Dockerfile \
      --build-arg "NODE_IMAGE=${TOOLCHAIN_NODE_IMAGE}" \
      --build-arg "PNPM_VERSION=${PNPM_VERSION}" \
      --build-arg "AGENT_ROLE_FILTER=@offscreen/agent-worker..." \
      --label "offscreen.fingerprint=${fingerprint}" \
      -t "$temp_tag" \
      . 1>&2
    post_build="$(computeAgentImageFingerprint)"
    if [[ "$post_build" != "$fingerprint" ]]; then
      docker rmi "$temp_tag" >/dev/null 2>&1 || true
      echo "refusing agent build: fingerprint changed during docker build (retry)" >&2
      return 1
    fi
    listed="$(docker image ls --filter "reference=${DEV_AGENT_REF}" --format '{{.Repository}}:{{.Tag}}')" || listed="unreadable"
    if [[ -n "$listed" ]]; then
      docker rmi "$temp_tag" >/dev/null 2>&1 || true
      echo "refusing agent build: ${DEV_AGENT_REF} appeared during build (never overwritten)" >&2
      return 1
    fi
    local temp_id
    temp_id="$(docker image inspect "$temp_tag" --format '{{.Id}}')" || temp_id=""
    docker tag "$temp_tag" "$DEV_AGENT_REF"
    recorded="$(docker image inspect "$DEV_AGENT_REF" --format '{{index .Config.Labels "offscreen.fingerprint"}}')" || recorded=""
    DEV_AGENT_DIGEST="$(docker image inspect "$DEV_AGENT_REF" --format '{{.Id}}')" || DEV_AGENT_DIGEST=""
    docker rmi "$temp_tag" >/dev/null 2>&1 || true
    if [[ "$recorded" != "$fingerprint" || -z "$temp_id" || "$DEV_AGENT_DIGEST" != "$temp_id" ]]; then
      echo "refusing agent build: published ${DEV_AGENT_REF} does not match the built image" >&2
      return 1
    fi
    DEV_AGENT_BUILDS=1
    agent_build_cache=miss
  fi
  DEV_AGENT_DIGEST="$(docker image inspect "$DEV_AGENT_REF" --format '{{.Id}}')"
  if [[ ! "$DEV_AGENT_DIGEST" =~ ^sha256:[a-f0-9]{64}$ ]]; then
    echo "refusing agent artifact: invalid host digest for ${DEV_AGENT_REF}" >&2
    return 1
  fi
  # Artifact-level cache outcome only; BuildKit layer hits are not measured.
  startup_timing_end agent-docker-build images "$agent_build_cache" "$agent_build_started"
}

# Full context hash for the optional API foundation artifact (distinct filter and
# target). Caller must hold the recompute or fingerprint flock.
computeApiFoundationImageFingerprint() {
  node --input-type=module -e "
import { fingerprintDevImageContext, API_FOUNDATION_ROLE_FILTER, API_FOUNDATION_BUILD_TARGET } from './infra/images/development/image-plan.mjs';
const result = fingerprintDevImageContext(process.cwd(), { roleFilter: API_FOUNDATION_ROLE_FILTER, target: API_FOUNDATION_BUILD_TARGET });
if (!result.ok) { console.error(result.reason); process.exit(2); }
process.stdout.write(result.fingerprint);
"
}

# Build or reuse the immutable API foundation artifact for one verified full
# fingerprint. Caller holds the api-foundation-<fullhex>.lock flock. Never
# overwrites an existing tag, never creates an alias. A hit validates the exact
# full label, an immutable Docker Id and a fresh source fingerprint; a miss builds
# into a temp tag and publishes only when the canonical ref is still absent.
# Sets DEV_API_FOUNDATION_REF, DEV_API_FOUNDATION_DIGEST, DEV_API_FOUNDATION_BUILDS.
# Prints nothing on stdout; build output goes to stderr.
ensureApiFoundationArtifact() {
  local fingerprint="$1"
  if [[ ! "$fingerprint" =~ ^[a-f0-9]{64}$ ]]; then
    echo "refusing api foundation build: invalid fingerprint" >&2
    return 1
  fi
  DEV_API_FOUNDATION_REF="offscreen-dev-workspace:api-foundation-${fingerprint}"
  DEV_API_FOUNDATION_DIGEST=""
  DEV_API_FOUNDATION_BUILDS=0
  local listed temp_tag post_build temp_id status
  listed="$(docker image ls --filter "reference=${DEV_API_FOUNDATION_REF}" --format '{{.Repository}}:{{.Tag}}')" || {
    echo "refusing api foundation build: host image inventory unreadable" >&2
    return 1
  }
  local api_build_started api_build_cache=""
  api_build_started="$(startup_timing_begin)"
  if [[ -n "$listed" ]]; then
    if [[ "$listed" != "$DEV_API_FOUNDATION_REF" ]]; then
      echo "refusing api foundation artifact: ambiguous host inventory for ${DEV_API_FOUNDATION_REF}" >&2
      return 1
    fi
    status=0
    readImageLabelAndId "$DEV_API_FOUNDATION_REF" || status=$?
    if [[ "$status" == 1 ]]; then
      echo "refusing api foundation artifact: label unreadable for ${DEV_API_FOUNDATION_REF}" >&2
      return 1
    elif [[ "$status" != 0 ]]; then
      echo "refusing api foundation artifact: invalid host digest for ${DEV_API_FOUNDATION_REF}" >&2
      return 1
    fi
    if [[ "$IMAGE_LABEL" != "$fingerprint" ]]; then
      echo "refusing api foundation artifact: existing ${DEV_API_FOUNDATION_REF} has a different fingerprint label (never overwritten)" >&2
      return 1
    fi
    # A hit must still describe the current source before distribution.
    post_build="$(computeApiFoundationImageFingerprint)" || post_build=""
    if [[ "$post_build" != "$fingerprint" ]]; then
      echo "refusing api foundation artifact: source fingerprint changed (retry)" >&2
      return 1
    fi
    DEV_API_FOUNDATION_DIGEST="$IMAGE_ID"
    if declare -F image_progress >/dev/null; then image_progress "api foundation artifact cache hit"; fi
    api_build_cache=hit
  else
    if declare -F image_progress >/dev/null; then image_progress "building api foundation artifact"; fi
    echo "phase=docker-build role=api-foundation" >&2
    temp_tag="offscreen-dev-workspace:api-foundation-build-$$-${RANDOM}"
    docker build \
      --target api-foundation-runtime \
      -f infra/images/development/Dockerfile \
      --build-arg "NODE_IMAGE=${TOOLCHAIN_NODE_IMAGE}" \
      --build-arg "PNPM_VERSION=${PNPM_VERSION}" \
      --build-arg "API_FOUNDATION_ROLE_FILTER=@offscreen/api..." \
      --label "offscreen.fingerprint=${fingerprint}" \
      -t "$temp_tag" \
      . 1>&2
    post_build="$(computeApiFoundationImageFingerprint)" || post_build=""
    if [[ "$post_build" != "$fingerprint" ]]; then
      docker rmi "$temp_tag" >/dev/null 2>&1 || true
      echo "refusing api foundation build: fingerprint changed during docker build (retry)" >&2
      return 1
    fi
    status=0
    readImageLabelAndId "$temp_tag" || status=$?
    if [[ "$status" != 0 || "$IMAGE_LABEL" != "$fingerprint" ]]; then
      docker rmi "$temp_tag" >/dev/null 2>&1 || true
      echo "refusing api foundation build: built image label or digest invalid" >&2
      return 1
    fi
    temp_id="$IMAGE_ID"
    # Recompute immediately before publication; another writer may also have
    # published the canonical ref during the build.
    post_build="$(computeApiFoundationImageFingerprint)" || post_build=""
    listed="$(docker image ls --filter "reference=${DEV_API_FOUNDATION_REF}" --format '{{.Repository}}:{{.Tag}}')" || listed="unreadable"
    if [[ "$post_build" != "$fingerprint" || -n "$listed" ]]; then
      docker rmi "$temp_tag" >/dev/null 2>&1 || true
      echo "refusing api foundation build: context changed or ${DEV_API_FOUNDATION_REF} appeared/unreadable before publication (never overwritten)" >&2
      return 1
    fi
    if ! docker tag "$temp_tag" "$DEV_API_FOUNDATION_REF"; then
      docker rmi "$temp_tag" >/dev/null 2>&1 || true
      echo "refusing api foundation build: could not publish ${DEV_API_FOUNDATION_REF}" >&2
      return 1
    fi
    status=0
    readImageLabelAndId "$DEV_API_FOUNDATION_REF" || status=$?
    docker rmi "$temp_tag" >/dev/null 2>&1 || true
    if [[ "$status" != 0 || "$IMAGE_LABEL" != "$fingerprint" || "$IMAGE_ID" != "$temp_id" ]]; then
      echo "refusing api foundation build: published ${DEV_API_FOUNDATION_REF} does not match the built image" >&2
      return 1
    fi
    DEV_API_FOUNDATION_DIGEST="$IMAGE_ID"
    DEV_API_FOUNDATION_BUILDS=1
    api_build_cache=miss
  fi
  # Artifact-level cache outcome only; BuildKit layer hits are not measured.
  startup_timing_end api-foundation-docker-build images "$api_build_cache" "$api_build_started"
}
