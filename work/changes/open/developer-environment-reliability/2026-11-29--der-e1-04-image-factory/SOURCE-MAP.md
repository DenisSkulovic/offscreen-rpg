# DER-E1-04 | inspected source

Baseline: `eb38918dbb42dca0033b8e2a09db34c83188fdcb`. Paths relative to repository root; `D/` = `tools/dev-environments/src/`, `DT/` = `tools/dev-environments/test/`, `AW/` = `apps/agent-worker/`, `IM/` = `infra/images/`.

| Source | Actual current mechanism |
| --- | --- |
| `IM/development/build.sh` `ensureDevArtifact` | Union ref uses first 16 fingerprint hex; inspect error swallowed, differing label enters build and overwrites canonical tag. Agent full tag already uses explicit inventory/never overwrite. Both recompute after build; hit path lacks final source revalidation. |
| `IM/development/load-dev-slot-image.sh` agent mode and no-hint path | Agent recomputes under full fingerprint flock; both union paths currently lock by full hash despite 16-hex tag suffix. H04 selects one canonical union-prefix lock in both branches, full label still required; no-hint union computes before waiting and does not recheck after acquisition. Hint path rechecks; ordinary warm aliases verifies both nodes before zero-load return. |
| `IM/development/startup-timing.sh` | Existing JSONL phase name/parent/ms/cache/timestamps; no new telemetry storage. |
| `D/application/dev-slot-startup.mjs` 300–327 | Union images timePhase; optional admission outside its own timed phase. |
| `IM/distribution/kind-image-loader.mjs` `ensureKindImage` | Already verifies all targets, returns loadedNodes/reusedNodes and digest, one archive export for both dev nodes; DO NOT edit here. Agent `ensureAgentArtifact` currently discards counts in public binding. |
| `DT/dev-slot-startup.test.mjs` 443–587, 1245–1492 | Existing image shell failures/concurrent-build fixtures and optional start ordering. |

No Dockerfile/ignore/graph/physical context change in this packet. Existing union short tag retained (collision refusal, no migration). Docker layer cache is distinct from artifact hit. Agent public binding shape remains unchanged; count visibility currently agent build hit/miss plus loader stderr `kind-load` messages, 04 does not add fake node count to binding.
