# LIB-E1-R04 | proof

Baseline `83125341c`. Source SHA: parent of the archive commit on `change/lib-e1-r04-knowledge-evidence`.

| Check | Result |
| --- | --- |
| `pnpm --filter @offscreen/library test` | PASS 292/292 (248 at R03R) |
| `pnpm --filter @offscreen/library typecheck` | PASS |

**Delivered**
- T01: `src/internal/selection.ts` (internal, not in public exports) holds the navigation selection code and the shared `selectEvidenceMember` (view match, attachment-set resolution, Story/Reference root, release/grant epoch+ID+active checks, scoped slot join, newest-at-or-before-ordinal with exact version identity and no latest-release fallback, role/authority/visibility/D01 revision, the member's own namespace). Workbench mutation, seal and passage preparation use it; Story-attachment and Story-namespace-equality requirements removed; each consulted document is read through its own namespace; candidate/passage writes keep the reserved Story namespace.
- T02: `src/internal/grants.ts` — `validateCurrentGrants` (read mode plain SELECTs; write mode release rows FOR SHARE ascending UUID then grant rows FOR SHARE ascending UUID), `assertCompleteGrantVector`, opening release locks without fabricated grant rows. Wired at navigation read/compare snapshots, workbench reserve/dispatch/recovery/settle/seal verify+commit, publication opening reserve/recheck/verify, reserveCapacity, passage prepare/adopt, ahead of stage/preparation/receipt locks. Removed an unsorted `FOR UPDATE` on release rows that followed the sorted `FOR SHARE` (lock-upgrade deadlock risk).
- T03: single provenance policy in `src/internal/evidence.ts` (`assertEvidenceSourcePolicy`, `assertEvidenceTargetPolicy`, `assertEvidenceListShape`, `assertCandidateProvenance`, empty ranges refused); revision target facts from the exact immutable base binding; duplicate (consultationId, relation) refused; origin reads deduplicated by consultation ID at seal/passage while every relationship is still validated; selected-source recheck at mutation dispatch (compared to captured identities), mutation settle (re-selected and re-policed, no captured identity compare) and seal commit (final-transaction reload with shape/source/target checks).

**Runtime-proven (pure):** grant vector (missing, duplicated, foreign, extra, wrong purpose/epoch/id, withdrawn release, revoked grant, partial vector), lock-order helper, forged nonselected vs old selected version, no latest-release fallback, provenance matrix (supports from world/rules, wrong role/authority/purpose, attributed vs canonical, inspiration vs supports, empty ranges, revised-target restrictions, distinct shelf/Story handles, reserved-scene vs inspiration, duplicate tuples).

**NOT done / not runtime-proven (recorded, not claimed closed)**
- NOT DONE: final-transaction selected-source recheck at passage adopt (`lockAndRecheckPassagePreparation`/adopt run the grant validator but do not re-select sources). Open source gap for the planner.
- Seal artifact-evidence recheck reloads candidate rows and re-applies policy but has no captured source identities to compare (`SealBodyVerifiedSnapshot` not public; extension not made); settle recheck likewise compares nothing to captured identities.
- Reserved-scene "not read evidence" rests on the entry type having no `relation`.
- All SQL behavior (selection joins, lock acquisition order, FOR SHARE, recheck paths, revocation races, cross-shelf origin, phase boundaries) is source-structure/recording-store only and NOT runtime-proven -> LIB-A2/A4/A5/A8 under LIB-E1-12.
- `listShelves` and `readArtifact` were not wired to the validator; withdrawal/revocation keep their existing single-row FOR UPDATE release-then-grant order (no sorted multi-row FOR SHARE). `test/export-closure.test.mjs` passes in the suite.
- Fixture change: recording-store golden fixture in adoption-contract seeded with attachment-set/attachment/release/grant rows. Native NOT RUN.
