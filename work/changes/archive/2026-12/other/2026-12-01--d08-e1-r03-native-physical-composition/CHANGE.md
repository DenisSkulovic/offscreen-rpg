# D08-E1-R03 | Ship the actual authorized native runner and retain honest proof/cleanup disposition

**Status:** SOURCE COMPLETE (offline gate PASS at branch head); archived after T01–T04. Native A2/C2/A4/A5 qualification and owner acceptance NOT RUN. **Baseline:** `1990a421c2070db107f3428483692e1a27386fed` on `implementation/authenticated-api-web-integration`. **Authority:** ratified D08 E1 `eaa59a7a5f9b4115a1289283255fab1fb45142a5`; restore existing S2/S4/P2 contracts, no architecture reopening. **Predecessors:** D08-E1-R01 and D08-E1-R02 joined with their focused proof and source postconditions. **Target:** `implementation/authenticated-api-web-integration`; isolated `change/d08-e1-r03-native-physical-composition` linked worktree. [Group register](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/README.md); [decided corrective contract](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CORRECTIVE-CONSTRUCTION.md) C6–C7.

**Outcome:** Ship the actual authorized native runner and retain honest proof/cleanup disposition. 4 serial T-IDs. Existing source receipt retained; no re-execution of unaffected Changes. Parent owns lifecycle and join; no worker staging/commit in shared worktree. Only these lasting source/test paths may change:

- `tools/api-integration/scripts/d08-native-io.mjs`
- `tools/api-integration/scripts/d08-native-io.test.mjs`
- `tools/api-integration/scripts/d08-native.mjs`
- `tools/api-integration/scripts/d08-native.test.mjs`

No other source, dependency, production behavior, schema, permission, queue or successor. No native command, Kubernetes/DB/browser/network or provider call. No main integration. Repair affected test fixtures rather than weaken guards. If a necessary test outside named files is affected, return exact file and gate to planner before expanding writes. No hidden fallback, broad refactor or unassigned test swarm. [TASKS](TASKS.md), [SOURCE-MAP](SOURCE-MAP.md), [PROOF](PROOF.md). Actual Change closure requires assigned focused source evidence; native and owner acceptance remain separate.
