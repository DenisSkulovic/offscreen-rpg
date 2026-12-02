# D04-E1-22 | Atomic opening admission and final permit consumption

**PROPOSED; independent readiness and explicit commission pending.** Target `implementation/campaign-scene-authority`. Baseline `9a0f01037e6adde2a480fe803b50a35b861498f8`; architecture `d393d956244753659401d019780fb7005a36d4c4`. [Independent source acceptance](../readiness/source-acceptance-pass-01.md). [Register](../README.md). [Selected contract](../../../../../packages/domain/campaign-authority/README.md).

Branch `change/d04-e1-22-atomic-opening-admission`. Release after 21 joins, solely to serialize critical-boundary work and verify compatible recovery entry changes. T01 then T02. Outcome: admission refusal after any write aborts the transaction; recovery permit validated before writes, consumed after all selected admission writes and before final clock fence, same tx; no blind retry on ambiguous COMMIT. C02 and opening-specific H02 behavior. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).

| Plane | Selected delta | Proof |
| --- | --- | --- |
| Product | No new behavior; original opening retained, no partial playability | exact rollback discriminator |
| Technical | Typed abort, same tx consume and fence, classified unknown | real admitCore flow with offline recording transaction |
| Code | `src/server/opening-driver.ts`, `src/server/recovery.ts` under campaign-authority; new `test/opening-atomicity.test.mjs` | filtered build and test |
| Related | Existing group register and archive receipt | serialized normal join |

No change to fixture storage, schema, public codec, phase graph, DB owner, preparation selection or real integration. H04/H01 still own full input/grant/eligible uncertainty and opening-driver scope fixes. No native run or final acceptance. One bounded worker per card, serial. Stop on material mismatch or failed indispensable proof.
