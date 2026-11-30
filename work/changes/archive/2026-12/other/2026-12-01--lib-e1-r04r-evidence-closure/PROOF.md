# LIB-E1-R04R | proof

Baseline `bf2895c09`. Source SHA: parent of the archive commit on `change/lib-e1-r04r-evidence-closure`.

| Check | Result |
| --- | --- |
| `pnpm --filter @offscreen/library test` | PASS 333/333 (292 at R04) |
| `pnpm --filter @offscreen/library typecheck` | PASS |

**Delivered**
- T01: `authorizeMissionRead` (exact scope fields, phase `running`, active operation, complete captured view) plus read-mode `validateCurrentGrants` on every mission read snapshot (list/browse/find/read/compare/inspectStage/readArtifact initial+final/discloseMutationReceipt); revoked reference grant refuses the mission read instead of omitting the shelf; historical passage reads unchanged. `grants.ts` validates all rows of the exact attachment set (extra rows refuse) and compares attachment purpose to the admitted release's collection purpose.
- T02: private evidence-snapshot codec (`buildEvidenceSnapshot`, tag `library.evidence-snapshot.v1`, sorted by consultation UUID, full-record equality on repeated IDs) in `src/internal/evidence.ts`; digest carried through mutation dispatch -> settle (compared before the stage lock and any write), recovery, and seal verify -> commit (compared before seal insert); `recheckSelectedSources` null-identity leniency removed. Passage: strict `parsePassageSparseDelta` with nullable `evidenceSnapshotDigest` in private sparseDelta (no table/migration/public format), persisted before permit, rechecked before permit/settlement/verified completion, recovery must match retained, verified preparation requires nonnull, adoption reselects sources and compares before any write (SQL-only).
- T03: one shared `buildCompletePassageRootDelta` (descriptive deltas + mandatory passage, sorted, count = parent + new slots + 1) used by verified-preparation commitment, next-root commitment, adoption verification, root insert/member_count and structural checks; `precheckPassageRootCapacity` and reserved-path check before origin, rechecked at adoption; adoption lock order is non-locking lookup -> stage -> preparation -> identity check. No pinned golden vector changed; the helper `runtimeVerifiedPreparationDigest()` in adoption-contract (a derived non-pinned runtime value that encoded the defective passage-less commitment) was updated to the complete root.

**Runtime-proven (pure/recording-store):** grant-vector discriminators (missing, extra, wrong purpose, stale epoch); each of revision/storage scope/namespace digest/handle/projection/member identity/authority changes the snapshot digest and refuses a mismatching recheck; strict sparseDelta parser; root counts parent+1/+1/+3; changing the passage revision changes root and preparation digests; capacity precheck bounds.

**NOT proven / open (recorded, not claimed closed)**
- All SQL behavior: revocation races, FOR SHARE/lock order incl. the new adoption order, rollback, by-set grant query, real evidence selection, dispatch→settle round trip with a tampered digest, and inserted root vs member rows (recording store enforces no constraints; root `delta_metadata` unchecked against members) → LIB-A2/A4/A5/A8 under LIB-E1-12.
- `lockAndRecheckPassagePreparation` (prepare path) still locks the preparation row first; only the adoption path was assigned.
- `quarantinePassagePreparation` and `persistReturnedPassagePermit` do not recheck the digest, so quarantine still works after a source change (intentional custody path, noted).
- Mutation target policy (`assertConsultationSourceRole`) remains applied in `verifyMutationConsultationsOffLock` and the seal artifact-provenance loop; the target is not part of the snapshot digest.
- No runtime recompute test against seeded evidence (recording-store fixture has no evidence shelf); no body-only vs provenance-only discriminator test.
- Supersedes the R04 "passage-adopt selected-source recheck NOT DONE" gap: adoption now reselects and compares the retained digest (source-structure + pure proof only).
