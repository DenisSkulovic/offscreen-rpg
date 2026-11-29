# OBS-E2-09 | Scope-aware inventory and exact operational history classification

**Kind:** implementation. **Standing:** DONE source (focused gate 591/591 PASS serial; native and joint proof NOT RUN, assigned to 13; source `054790b99a5f84599ebfea98d3eb6025b5cc454d`). Previously READY — [review 08](https://github.com/DenisSkulovic/offscreen-rpg/blob/9c82c257dc98825e320a3acf6f45123fbff162d1/work/designs/archive/observability-infrastructure-visibility/implementation-record/READINESS-REVIEW-08.md) at `6d0a2f78421a8c4bd775d2bc45339918f4aba78a`, commissioned 2026-11-28. **Baseline:** `main` `1fa759b980d275ef4ad9d11590cf080fc807ccd2`. **Authority:** [defended E2](<../../../../../designs/archive/observability-infrastructure-visibility/README.md>), [pass 02](<../../../../../designs/archive/observability-infrastructure-visibility/committee/pass-02.md>) at `0e731739c8a97e6e83896612acec40f89a26516f`; [selected technical direction](<../../../../../../docs/technical/platform/observability-native-infrastructure.md>). See [group register](https://github.com/DenisSkulovic/offscreen-rpg/blob/9c82c257dc98825e320a3acf6f45123fbff162d1/work/designs/archive/observability-infrastructure-visibility/implementation-record/README.md) for branch, custody, source dependencies and acceptance. Recheck exact source and target before dispatch; no remote or live permission is granted by this packet.

## Outcome and boundaries

One bounded read, exact named cluster RBAC ownership, exact histories and separate structural readiness vs desired convergence. Preserve legacy wrappers for existing historical proof callers; new classifier consumed by later Changes.

**Requires:** 01 pure history table and 08 exact artifact bundle/inventory joined.

**Exclusive write owners:** `inventory.mjs`, `readiness.mjs`, `tests/{inventory,readiness}.test.mjs`, `tests/snapshot-fixtures.mjs`, new `tests/e2-history.test.mjs`.

**Collisions:** 09 owns readiness/inventory and fixture edits; later 10 may migrate public observation wrapper after 09; others consume API not edit these files.

No unrelated cleanup, E1 re-certification, release mutation, paid work, external telemetry, auto-recovery or permission expansion. No implementation of a missing native fact by guess. This packet must not introduce a new public scope switch.

## Execution and closure

- [Tasks](TASKS.md) (one bounded card at a time; coordinator may execute directly).
- [Source map](SOURCE-MAP.md) (coordinator/reference, not wholesale worker preload).
- [Proof](PROOF.md) (assigned source boundary; no shared-cluster command unless separately authorized).

**Downstream obligation:** 10/11/12 consume exact matched descriptor/history and owned verifier.

At source closure: retain actual command/result, changed paths, commit, failed/not-run evidence and durable limitations. Transfer remaining joint proof to the Design, archive this Change before joining the Design branch only if its assigned gate passed. Otherwise leave it open. Do not merge main or dispatch another uncommissioned Change.
