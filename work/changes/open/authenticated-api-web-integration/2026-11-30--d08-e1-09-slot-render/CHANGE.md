# D08-E1-09 | Frozen launch rendering and disabled cold baseline

**Status:** Proposed; PLANNER-BLOCKED (see group hold). Independent readiness pending. Not commissioned. **Baseline:** `f80dfad7a51e9e980a70285a67562436346c843e` (`main`). **Architecture:** [owner ratification](../../../../designs/open/authenticated-api-web-integration/OWNER-ACCEPTANCE.md) at `eaa59a7a5f9b4115a1289283255fab1fb45142a5`. Integration target `implementation/authenticated-api-web-integration` only on later commission; isolated `change/d08-e1-09-slot-render` worktree. [Group register](../README.md).

**Outcome:** Frozen launch rendering and disabled cold baseline. **Predecessors:** D08-E1-07; recheck actual joined source/receipt and exact postcondition. **Selected authority:** [SLOT-CONSTRUCTION.md](../SLOT-CONSTRUCTION.md) points directly to canonical environment/deployment owners. No independent architecture change. **Scale:** 3 serial draft cards; actual execution estimate and read budget to be measured at final planner audit, no invented timing. **Proof owner:** this Change's focused source gate, joint D08-E1-11 and separately authorized native A4/A5 through 12. No live permission. 

**Permitted lasting source paths (after readiness and later commission only):**

- `infra/workloads/tests/d08-fixture.test.mjs`
- `tools/dev-environments/src/application/dev-slot-startup.mjs`
- `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs`
- `tools/dev-environments/src/rendering/d08-fixture-render.mjs`
- `tools/dev-environments/src/rendering/dev-slot-project.mjs`
- `tools/dev-environments/test/d08-render.test.mjs`

No unrelated write, broad redesign, new generic dispatcher/identity, domain or operator capability, provider calls, live operation, destructive cleanup, new service, queue or successor commission. Parent owns lifecycle and join; no staging by children. Stop material contradiction, failed indispensable test or missing authority. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). No task dispatch from this draft.

**Planner hold:** Renderer owner/session readback, cold path and same-launch receipt mapping require final planner closure.
