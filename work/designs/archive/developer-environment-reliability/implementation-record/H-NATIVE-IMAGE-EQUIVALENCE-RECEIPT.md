# DER-E1 native acceptance correction | containerd runtime image equivalence receipt

**Commission:** owner, 2026-11-30, settled focused edit (no new Design). **Base:** `implementation/developer-environment-reliability` at `77c6ecb1b391e105ec11a63404ea9cadf675566b`. **Branch:** `change/der-e1-native-image-equivalence`. **Source commit:** `17b2c493d`. Prior receipts (including [H01–H03](H-SOURCE-ACCEPTANCE-RECEIPT.md)) stand unchanged. No native operation, provider call, registry edit, retag or tenant deletion.

**Native symptom:** fresh `verifyAdmittedAgentImage` passed on both Kind nodes (target `sha256:8ac87957…`, manifest `sha256:b8f99165…`, config `sha256:f335dc25…`), but the ready Pod on `offscreen-dev-worker` reported import wrapper `sha256:0097420c…`. `matchesRuntimeImageDigest` accepted that exact pair, `classifyAgentWorker` did not, so activation never completed.

| Part | Realized correction |
| --- | --- |
| Loader | The hash-verified descriptor traversal inside `matchesRuntimeImageDigest` is now one shared resolver (`resolveRuntimeImageGraph`): bounded depth, size and cycle checks, exact content-hash verification, single-child wrapper or unique node-platform selection, artifact/unknown descriptor refusal. `matchesRuntimeImageDigest` keeps its exact behavior. New export `resolveRuntimePlatformConfig({ profileId, node, digest, run })` adds the profile-node and discovery check and returns the platform config digest or `null`. |
| Observation | `collectAgentWorkerObservation` takes an injectable read-only `resolveRuntimeConfig` (default: the loader export on profile `dev`). For each exact named `agent-worker` container it records `runtimeImageEvidence` `{ podUid, node, containerId, restartCount, observedDigest, platformConfig }`. Identical node/digest reads are shared within one observation only; failure or a malformed answer yields no evidence. `evaluateAgentReadiness` passes the seam through. |
| Classifier | Still pure. Exact admitted reference and direct target/manifest/config digest acceptance unchanged. A different digest is accepted only when exactly one evidence entry matches Pod UID, node, container ID, restart count and digest and its `platformConfig` equals the admitted node `configId`. Anything else stays `image-identity`. Fresh host/all-node `imageProof` equality is still mandatory. The durable binding is neither replaced nor extended. |

Every consumer (startup `evaluateAgentReadiness`, status input, owned exec pre/post fences, park, native qualification) goes through `collectAgentWorkerObservation`; none has its own bypass.

## Proof (offline)

- `kind-image-loader.test.mjs` 37/37 (two new: hash-valid wrapper graph reproducing the native relationship; different config, corrupted bytes, missing content, ambiguous platform, artifact descriptor, foreign node, malformed digest).
- `dev-agent-worker.test.mjs` 57/57 (seven new: wrapper ready with one read per node/digest and bound evidence; different, unresolved, malformed and throwing resolver; tampered, missing, duplicate and foreign evidence; foreign node; readiness advances only with fresh proof, proof exception pending, wrong proof mismatch, no proof requested without evidence; direct-digest positives and unrelated negative; wrong reference refused; status and exec consumers).
- DER-E1-02 command (`der-agent-artifact`, loader, agent-worker, tilt, v2-cli-startup, web-readiness, qualification-native, qualification): 310/310 PASS. Adjacent generation, status-wiring, proof-session, slot-startup and qualification-watch suites: 125/125 PASS.
- Full `tools/dev-environments/test`: 649/651; the two failures (`dev-docker-context`, `dev-toy-breaker-campaign`) are identical at the base commit.
- Fingerprints (`fingerprintDevImageContext`, 1470 files each) identical before and after: ordinary `8e6d6a7d73cab3348276580e6b6efc44bfa56f329bb874208a7b4e4884f8ffa4`; Agent Worker `6bb23c1aaf8849e5769597468eba6e25b7f3ea4b4e205f2fd1f99bae691c7acc`. `tools/dev-environments/src|test` and `infra/` are outside the copied image inputs, so dev-3 can re-admit its retained binding.

## Known limits

Native requalification NOT RUN and remains with the owner and acceptance lead. The default resolver runs read-only `docker exec ctr content get` per observed node/digest on each observation, including park and status polling; a failing resolver only withholds evidence. The synthetic graph reproduces the native wrapper relationship, not the actual node content store.
