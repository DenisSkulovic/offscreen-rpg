# DER-E1-02 | inspected source

Baseline: `eb38918dbb42dca0033b8e2a09db34c83188fdcb`. Paths relative to repository root; `D/` = `tools/dev-environments/src/`, `DT/` = `tools/dev-environments/test/`, `AW/` = `apps/agent-worker/`, `IM/` = `infra/images/`.

| Source / anchor | Actual realization / affected seam |
| --- | --- |
| `IM/distribution/kind-image-loader.mjs` 115, 366, 449, 536–659, 684, 702–799 | Distinct Docker target digest, manifest and config IDs; loader strict all-node mapping; bundle read currently by mutable ref, checks hash and external package pins only. `ensureAgentArtifact` returns `{ref,fingerprint,digest,bundleSha256,nodes}`. Keep exact wire shape. |
| `AW/src/build-bundle.ts` `resolveComposition` 124, `assertComposition` 163, `assertLockfileComposition` 222, `buildReceipt` 373, `buildBundle` 411 | Existing non-building pure/inspection helpers verify exact installed app/core/plugin package roots and complete peer snapshot. Build receipt includes format, hash, bytes, path, pins, resolved, pluginSnapshot. Import compiled module, do not invoke buildBundle or compileBundle. |
| `D/application/dev-agent-observation.mjs` `classifyAgentWorker` 341–435, `evaluateAgentReadiness` | Existing active vs pending generation, UID, ownership, manifest, pod checks; accepted IDs derived from mutable ref, node membership only. Change proof argument, preserve all other checks. |
| `D/application/dev-agent-client.mjs` `verifyIdentity`, `sameIdentity`, `withOwnedAgentExec` | Repeats exact identity before spawn/after close under lock. Add immutable proof, namespace UID, container ID and restart count to internal tuple. |
| `D/application/dev-lifecycle.mjs` 1609–1621, `D/application/dev-agent-status.mjs::collectAgentWorkerStatusInput`, `D/application/dev-status.mjs::classifyOptionalAgentWorker` 628–643, `D/cli/dev-tilt.mjs` selected status | Startup and status classifier consumers; existing fake readiness seam remains. |
| `AW/test/qualification-native.mjs` 217–225, 326–336, 366–444, replay 650ff | Host receipt hash required erroneously; config digest chosen as replay imageId; `kindTargetEqual` derived from persisted record. Existing replay Docker `.Id` lookup and isolated run. |
| `AW/test/qualification.mjs` 334, 356–366, 576, 597–598, 657–695, 1033–1036 | Journal artifact keys and exact fallback, fence and replay command; preserve original UUID/run/deadline semantics and add exact plugin/node identity. |
| `DT/dev-agent-worker.test.mjs` 115, 408, 881–1157; `AW/test/qualification-native.test.mjs`, `AW/test/qualification.test.mjs` | Current fixture owners, expand same-source tests. |

Actual native run host and image bundle hashes differed while pins/plugin snapshot matched; that is not a reason to weaken artifact proof. The accepted actual binding SHA is authoritative. Docker 29 target may be an index; config digest not substituted. No record schema change, no rewriting old journal or previous receipt.
