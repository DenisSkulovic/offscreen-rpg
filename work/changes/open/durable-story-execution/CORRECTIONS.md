# D06 E1 | post-join corrections

Corrections found by review of already-joined Changes. They are not new Changes and do not reopen the ratified architecture or restart 01–16. A1–A8 NOT RUN; J1–J4 held.

## D6-AC-H01 | SQL qualification CLI (joined 2026-12-01)

**Defect:** `apps/agent-worker/test/story-execution-qualification.mjs` exported injected runners but no executable CLI, so the documented command could exit without running the suite (CONSTRUCTION §5.1/§5.2).

| Finding                        | Closure                                                                                                                                                                                                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| H01 silent exit                | Strict direct-execution CLI; exact arguments; inert import; native suites fail closed; a run that never invoked the fixed suite cannot succeed.                                                                                                                                      |
| H02 scenario settlement        | Actual scenario promise retained; timeout latches, signals, releases barriers; one 60s cleanup window; each cleanup action independent; quiescent journal/lease only on actual settlement.                                                                                           |
| H03 credential custody         | Each URL file read once through a no-follow descriptor and served from a snapshot to admission, identity, migration, grants and pool; actual runtime session identity (database/role OIDs, host, port, version, postmaster start) verified before scenario work.                     |
| H04 compiled artifact identity | Explicit clean+frozen+forced build step records a protected receipt; the launcher recomputes dist digests and the resolved external closure (including direct harness imports) and refuses stale, changed or missing evidence; workspace ownership verified before any dist removal. |
| H05 ESM entry deadlock         | Top-level await replaced by a non-awaited bootstrap with explicit exit status; module graph preloaded before any effect; real entry-point subprocess regression under pinned Node (exit 13 with the old shape).                                                                      |
| database.mjs predicate         | PUBLIC USAGE on `pg_catalog`/`information_schema` no longer counts as excess runtime privilege; any CREATE and application-schema USAGE still refuse. Proven by query text only.                                                                                                     |

**Sources:** candidate `3680c53e8366a098830eb493b9d49fc95734fe29` (from `b46c8c78f`, `8872f7045`) on `change/d6-ac-h01-qualification-cli`, based on `cd15452ef`. Independent focused review PASS at that SHA. Joined with `--no-ff` under the repository join lock; integration SHA recorded in the join commit and the lifecycle receipt in chat.

**Evidence (offline only):** CLI 29, artifact 12, entry-point subprocess 1, db-target and target suites; full agent-worker glob 277/277 at `8872f7045`; prettier, both eslint configs and `git diff --check` clean; real-tree build and artifact verification PASS and tamper refusal observed. No PostgreSQL, Temporal, provider or native contact.

**Operator prerequisite:** run `node apps/agent-worker/test/story-execution-qualification-build.mjs --source-sha <HEAD>` on the exact clean candidate before a qualification run; without a matching receipt the CLI refuses.

**Retained, not closed:** M01 scenario-specific deadlines and custody and M02 detailed assertion receipts, for final qualification composition. Transport, recovery and joint CLI composition remain unavailable and fail closed (native composition review separate). The build receipt is self-attested trusted-local evidence, not a supply-chain attestation. The corrected predicate and `readRuntimeIdentity` are unexercised against a live catalog until the first authorized SQL run.
