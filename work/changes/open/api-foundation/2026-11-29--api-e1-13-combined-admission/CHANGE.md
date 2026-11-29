# API-E1-13 | Combined optional capacity and exact zero-create admission

**Status:** READY (dependency-gated); [independent pass 03](../committee/readiness-03.md) at `91c269948179acb7f0932783bd9ca1c4741ff10b`. Not commissioned. **Baseline:** `579aa750333be3df2b7ca23b5c1328962d74a27a` (`main`). **Authority:** owner ratification `52fafa61558bc6b85077da0c174498f07ce59ace`, [DEFENDED pass 02](../../../../designs/open/api-foundation/committee/pass-02.md). **Target:** `implementation/api-foundation`, only create on explicit commission; own `change/api-e1-13-combined-admission` linked worktree. [Group register](../README.md).

**Outcome:** One slot-locked reservation and ordered Worker/API admission, no ambiguous adoption or duplicate resource creation.

**Prerequisites:** 09 + 10 + 11 + 12 + 15; DER01–03; reconcile DER04 startup overlap. Verify actual joined receipts and named postconditions before dispatch; material drift returns to planner. **Shared ownership:** DER04 dev-slot-startup timing, DER01/02 common identity; 14 follows this join. No native build/import in this Change.

**Dispatch:** [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). One bounded card at a time, parent owns branch guard, receipts, diff, required checks and serialized join. Only exact card write scope; no legacy redesign, provider spend, protected data, live Docker/Kind/SQL/Temporal/registry mutation or release cutover. Source joins on isolated design branch are not release or native acceptance. No commission yet. Permanent contracts in group README; update actual source/limitations at acceptance without racing E4. Archive per current lifecycle and reconcile links; no automatic next Change.
