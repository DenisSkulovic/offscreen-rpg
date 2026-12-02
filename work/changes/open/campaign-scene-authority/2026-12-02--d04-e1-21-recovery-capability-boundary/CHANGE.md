# D04-E1-21 | Recovery capability entry boundary and transition outcome

**PROPOSED; independent readiness and explicit commission pending.** Target `implementation/campaign-scene-authority`. Baseline `9a0f01037e6adde2a480fe803b50a35b861498f8`; architecture `d393d956244753659401d019780fb7005a36d4c4`. [Independent source acceptance](../readiness/source-acceptance-pass-01.md). [Register](../README.md). [Selected contract](../../../../../packages/domain/campaign-authority/README.md).

Branch `change/d04-e1-21-recovery-capability-boundary` only on commission. Root corrective Change; T01 then T02. Outcome: structural RecoveryClaim cannot reach final publication, and managed transition errors never mislabel commit-unknown as confirmed rollback. C01 and source-classification part of H02. No production host exposure, migration, public DTO, capability issuance redesign, fixture child registration redesign or native run. H01/H03–H09 and H02 actual primary observation proof remain scheduled later. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).

| Plane | Selected delta | Proof |
| --- | --- | --- |
| Product | No player-facing change; ordinary and recovery authority remain distinct | unchanged seven-method player service |
| Technical | Closed recovery publication, synchronous burn, typed managed outcome | actual driver factory regression |
| Code | `src/server/publication.ts`, `src/server/service.ts` under campaign-authority; new `test/recovery-entry.test.mjs`, `test/transition-outcome.test.mjs` | focused build and tests |
| Related | Existing group register and archive receipt | normal serialized join, no native claim |

One coordinator, serial workers, separate Change worktree. No shared source writer or lockfile modification. Failure of an assigned proof or material contradiction stops affected scope. No successor outside its own readiness/commission. Archive and join only at demonstrated assigned source/offline scope; final D04 acceptance held.
