# D08-E1-R01 | Restore mandatory owned lifecycle fences and real selected readiness

**Status:** SOURCE COMPLETE (offline gate PASS at branch head); archived after T01–T04. Native qualification and owner acceptance NOT RUN; consumed by D08-E1-R03. **Baseline:** `1990a421c2070db107f3428483692e1a27386fed` on `implementation/authenticated-api-web-integration`. **Authority:** ratified D08 E1 `eaa59a7a5f9b4115a1289283255fab1fb45142a5`; restore existing S2/S4/P2 contracts, no architecture reopening. **Predecessors:** None beyond joined D08 01–12 at the baseline. **Target:** `implementation/authenticated-api-web-integration`; isolated `change/d08-e1-r01-lifecycle-custody` linked worktree. [Group register](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/README.md); [decided corrective contract](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C1–C3.

**Outcome:** Restore mandatory owned lifecycle fences and real selected readiness. 4 serial T-IDs. Existing source receipt retained; no re-execution of unaffected Changes. Parent owns lifecycle and join; no worker staging/commit in shared worktree. Only these lasting source/test paths may change:

- `tools/dev-environments/src/application/d08-ready.mjs`
- `tools/dev-environments/src/application/d08-zero-barrier.mjs`
- `tools/dev-environments/src/application/dev-agent-client.mjs`
- `tools/dev-environments/src/application/dev-api-foundation-client.mjs`
- `tools/dev-environments/src/application/dev-lifecycle.mjs`
- `tools/dev-environments/src/application/dev-status.mjs`
- `tools/dev-environments/src/cli/dev-tilt.mjs`
- `tools/dev-environments/src/domain/dev-environment-session.mjs`
- `tools/dev-environments/test/d08-joint.test.mjs`
- `tools/dev-environments/test/d08-lifecycle.test.mjs`
- `tools/dev-environments/test/d08-zero-barrier.test.mjs`
- `tools/dev-environments/test/dev-agent-proof-session.test.mjs`
- `tools/dev-environments/test/dev-agent-status-wiring.test.mjs`
- `tools/dev-environments/test/dev-agent-worker.test.mjs`
- `tools/dev-environments/test/dev-api-foundation-client.test.mjs`
- `tools/dev-environments/test/dev-api-foundation-joint.test.mjs`
- `tools/dev-environments/test/dev-fu03-startup.test.mjs`
- `tools/dev-environments/test/dev-tilt.test.mjs`
- `tools/dev-environments/test/dev-v2-cli-startup.test.mjs`

No other source, dependency, production behavior, schema, permission, queue or successor. No native command, Kubernetes/DB/browser/network or provider call. No main integration. Repair affected test fixtures rather than weaken guards. If a necessary test outside named files is affected, return exact file and gate to planner before expanding writes. No hidden fallback, broad refactor or unassigned test swarm. [TASKS](TASKS.md), [SOURCE-MAP](SOURCE-MAP.md), [PROOF](PROOF.md). Actual Change closure requires assigned focused source evidence; native and owner acceptance remain separate.
