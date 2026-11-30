# D08-E1-02 | Shared native proof extraction and fail-closed runtime binding

**Status:** Proposed; ABI/source refinement recorded; final planner audit pending. Independent readiness pending. Not commissioned. **Baseline:** `f80dfad7a51e9e980a70285a67562436346c843e` (`main`). **Architecture:** [owner ratification](../../../../designs/open/authenticated-api-web-integration/OWNER-ACCEPTANCE.md) at `eaa59a7a5f9b4115a1289283255fab1fb45142a5`. Integration target `implementation/authenticated-api-web-integration` only on later commission; isolated `change/d08-e1-02-native-player` worktree. [Group register](../README.md).

**Outcome:** Shared native proof extraction and fail-closed runtime binding. **Predecessors:** none; recheck actual joined source/receipt and exact postcondition. **Selected authority:** [API-CONSTRUCTION.md](../API-CONSTRUCTION.md) points directly to canonical HTTP/identity owners. No independent architecture change. **Scale:** 3 serial draft cards; actual execution estimate and read budget to be measured at final planner audit, no invented timing. **Proof owner:** this Change's focused source gate, joint D08-E1-11 and separately authorized native A4/A5 through 12. No live permission. 

**Permitted lasting source paths (after readiness and later commission only):**

- `apps/api/src/application/config.ts`
- `apps/api/src/application/identity/player.ts`
- `apps/api/src/modules/auth/identity.ts`
- `apps/api/src/modules/auth/native-player-proof.ts`
- `apps/api/test/d08-player.test.mjs`

No unrelated write, broad redesign, new generic dispatcher/identity, domain or operator capability, provider calls, live operation, destructive cleanup, new service, queue or successor commission. Parent owns lifecycle and join; no staging by children. Stop material contradiction, failed indispensable test or missing authority. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). No task dispatch from this draft.
