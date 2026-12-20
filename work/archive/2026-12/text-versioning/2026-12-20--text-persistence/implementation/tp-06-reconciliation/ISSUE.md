# TP-06 | Every affected specification, README and view describes what was built

**Type:** Documentation
**State:** Done
**Blocked:** no (after the joint merge)
**Parent:** [TP-E1](../EPIC.md)
**Target branch:** `implementation/text-persistence`
**Selected by:** owner, 2026-12-20 (TP-E1 selected whole, TP-01 through TP-06)

## Outcome

- No TV, DC or SP statement this epic built still carries `(not built)`.
- The Text Versioning, Document Collections and Story Play READMEs give the new source map and the store's development notes.
- The architecture views and the design proposal state what was built.
- The epic's open obligations are listed: owner authorization to apply migration N+1 to an existing database, DC-66, and erasure authority.

## Scope

- **In scope:** documentation only; it makes no executable edit.
- **Checks:** `pnpm docs:check`, `pnpm check:trace`.

## Closure

Reconciled against the joined integration branch at `2a9211b2c`, 2026-12-20.

| Owner                                                                           | Disposition                                                                                                                                                                                            |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Text Versioning contract                                                        | changed: no `(not built)` mark is left on TV-26 to TV-44, or on its owned-data section. TV-16 (module format) and TV-28 (preparation under a caller's lock) were restated during construction (TP-02). |
| Story Play requirements                                                         | changed: SP-204 and SP-205 are built.                                                                                                                                                                  |
| Document Collections requirements                                               | unchanged: DC-67 to DC-70, 76, 94 and 97 carried no mark after TP-01; DC-66 stays `(not built)` with no caller, as the design requires.                                                                |
| READMEs                                                                         | Text Versioning: the store section (TP-02). Document Collections: bodies by stored-text id (TP-04 review M2). Story Play: the `text.ts` and `sealed-texts` rows.                                       |
| Architecture views                                                              | information view: unchanged (TP-01 wrote the target, which is now built). Building blocks: Text Versioning lists Drizzle.                                                                              |
| [data integrity](../../../../../../../docs/system/data-integrity.md#invariants) | unchanged: TP-01 wrote the lock-order sentence, and the build matches it (no lock beyond the insert guard's shared scope-row lock).                                                                    |
| Design proposal                                                                 | changed in place: `prepareText`'s placement; the two migrations; the map table and the default creation time of collection copies; the CommonJS module format.                                         |
| Work catalog                                                                    | the text-persistence row states the built standing.                                                                                                                                                    |

**Restored verification:** TP-04 deleted `test/unit/content.test.ts` and with it the only DC-94 test. The `docs:check` trace caught it. DC-94 is now verified in `storage.integration.ts`: 40 edits drive a body chain to depth 32, and every edition reads back exact (PASS, disposable PostgreSQL 18.7). `docs:check` then passed, with 0 findings new against `origin/main`.

**Open obligations of the epic:**

- epic acceptance (`docs:check`, the scripted play journey on a fresh disposable stack);
- the owner's authorization before migration `0026` touches any existing database;
- DC-66 and erasure authority;
- the migration numbering against Usage's `0025` at integration to `main`.
