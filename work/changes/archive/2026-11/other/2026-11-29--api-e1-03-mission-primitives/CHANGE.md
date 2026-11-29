# API-E1-03 | Shared exact-start and identity primitives

**Status:** IMPLEMENTED; source gate passed on implementation/api-foundation (readiness [independent pass 03](../../../../open/api-foundation/committee/readiness-03.md) at `91c269948179acb7f0932783bd9ca1c4741ff10b`). Consolidated proof owned by API-E1-08. **Baseline:** `579aa750333be3df2b7ca23b5c1328962d74a27a` (`main`). **Authority:** owner ratification `52fafa61558bc6b85077da0c174498f07ce59ace`, [DEFENDED pass 02](../../../../open/api-foundation/../../../designs/open/api-foundation/committee/pass-02.md). **Target:** `implementation/api-foundation`, only create on explicit commission; own `change/api-e1-03-mission-primitives` linked worktree. [Group register](../../../../open/api-foundation/README.md).

**Outcome:** Extract one implementation of canonical start policy and identity/payload comparison; preserve CLI and proof wire behavior.

**Prerequisites:** 01 + 02. Verify actual joined receipts and named postconditions before dispatch; material drift returns to planner. **Shared ownership:** 02 writes admission, 12 later writes proof child; no broad CLI refactor.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). One bounded card at a time, parent owns branch guard, receipts, diff, required checks and serialized join. Only exact card write scope; no legacy redesign, provider spend, protected data, live Docker/Kind/SQL/Temporal/registry mutation or release cutover. Source joins on isolated design branch are not release or native acceptance. No commission yet. Permanent contracts in group README; update actual source/limitations at acceptance without racing E4. Archive per current lifecycle and reconcile links; no automatic next Change.
