# Usage | USG-D01 E2 protected snapshot maintenance

2026-12-10. Follows the [simplified revision entry](usage--e2-simplified-revision--ef1f449a3b514e469c5ae979ef01cbbb.md) (candidate `e2b6a2fdb`).

**ChatGPT commission.**

- The measured single-transaction platform reconstruction is rejected. Keep its receipt; do not tune or rerun it.
- Select protected snapshot maintenance for independent defense: an off-lock REPEATABLE READ build into inactive rows of the two relations, durable lane and account fact epochs, and a short epoch-fenced activation.
- Reconcile allowance administration and the incident design: operation-scoped unknown, no unknown thresholds, no separate local clear.
- Run one focused 1M discriminator. Correct the attribution of the six earlier planner clarifications.

**Owner decision (direct, asked in this session).** Protected maintenance may pause fresh funded work for the affected scope (platform: its transport; account: that account and transport). Settlement, release, closure and authenticated recovery always stay available. Recorded in [OWNER-ACCEPTANCE](../../../designs/open/usage/OWNER-ACCEPTANCE.md#e2-snapshot-maintenance-2026-12-10) and Usage REQUIREMENTS.

**Corrections.**

- The six 2026-12-10 items were relabelled planner clarifications.
- The REQUIREMENTS statements that cited them now say "Needs clarification: owner ratification pending".
- The unratified first-time-allowance sentence was removed from REQUIREMENTS.

**Evidence (actually run).**

- A 20k development smoke (21/23) exposed a harness timing defect: the settlement was placed after a fast build had finished. The harness was fixed to wait for the builder's lock.
- One 1M campaign then ran on a disposable PostgreSQL 18.7 container (2 CPU, 2 GiB, no network), which was removed afterwards. [Receipt](../../../designs/open/usage/specimens/e2/receipts/2026-12-10-pg18-snapshot-reconstruction-1m.json): 23/23 PASS, 0 NOT RUN.
  - Platform mandatory build: 8.8 s off-lock.
  - Platform 20-rule build: about 25 s off-lock, 699 MB temp spill, peak about 977 MiB.
  - Activations held the finance lock for 5.6–7.6 ms.
  - A settlement during the platform build committed in 7.0 ms and made the build stale. Abandonment and cleanup reclaimed the stage, and a fresh rebuild activated with zero audit mismatches.
  - Corrupted stages, a changed revision and an abandoned session all refused activation. Account fencing ignored an unrelated account and refused after a same-account settlement.

**Source findings.**

- Admin `toAllowanceResult` maps any unlisted Usage refusal and `commitUnknown` to `outcome_unknown`. A first-time allowance needing preparation therefore has no truthful external outcome today; this is an owner-level contract decision.
- Epoch advancement covers `openIn`, `reserveIn`, `releaseReservedIn` and the release branch, `closeIn`, `authorizeIn`, `moveToUncertain`, and final settlement via `observeIn` and `reconcile_attempt`. Effect assignment and run binding are money-neutral.

**Open.**

- Liveness of platform maintenance under steady settlement traffic.
- The allowance external contract.
- Owner ratification of the incident restriction policy (M02) and the growth direction (M01).
- Native role, lock-mode and composed proof.

Candidate published on `design/usg-d01-e2-simplified` for independent design defense. No join, construction, migration, grant, paid call or activation.
