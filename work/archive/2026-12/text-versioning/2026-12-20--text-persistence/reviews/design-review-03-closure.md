# Design review 03, closure check | revision 4

Recorded unchanged by the integrator from the review 03 reviewer's report.

**Binding.** Candidate `1540e024e` (revision 4); prior `f1d49ad16`. Branch `design/text-persistence`. Role: the review 03 reviewer, read-only. Date: 2026-12-20. The reviewer read only the changed passages, and ran no PostgreSQL.

**Verdict: APPROVED, conditions closed.**

| Finding | Result                                                                                                                                                                                                                                 |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R3-H1   | Closed. `scopeErased` under `lockStoryRoot` is the single fact every writer consults, the cancellation flag is re-read after the lock, and the backstop binds `{ erased: true }` to the cancelled outcome. Tests R1c and R1d cover it. |
| R3-M1   | Closed. Erasing twice is a no-op.                                                                                                                                                                                                      |
| R3-M2   | Closed. The frame columns are granted now and forbidden by the triggers; the DC-66 cost is stated honestly.                                                                                                                            |
| R3-M3   | Closed in the design; its two-connection test is required before TP-02 relies on it.                                                                                                                                                   |
| R3-M4   | Closed: R1b, R1c and R1d are present. The integrator confirmed that R3b is present too, at line 316 of the proposal.                                                                                                                   |

**The `FOR SHARE` guard regresses nothing** (from PostgreSQL knowledge, not tested):

- _Privilege:_ `UPDATE (erased_at)` on `text_scope` suffices.
- _Conflict:_ it conflicts with `eraseScope`'s non-key update, and not with the foreign key's `KEY SHARE`.
- _Deadlock:_ none with `eraseScope`.
- _Migration:_ none, provided the triggers are created after the data steps, as stated.

**New Low findings:**

- **R3-L3:** a raw root's `chain_bytes` of 0. The integrator settled it: `chain_bytes` counts delta bytes only, and the root is not counted (`ChainPolicy` in `text-versioning/src/index.ts`). Both current implementations write 0 for a root, so no change is needed.
- **R3-L4:** each insert takes a shared lock on the scope row. Expected harmless under the caller lock; it is measured once in the TP-02 store test.
