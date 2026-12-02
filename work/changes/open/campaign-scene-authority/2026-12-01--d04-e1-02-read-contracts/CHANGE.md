# D04-E1-02 | Exact receipt and reader DTO contracts

**Status: READY (dependency-gated) and commissioned — after verified 01 join.** One independently joinable source Change, 2 task cards. Owner-ratified isolated E1 `d393d956244753659401d019780fb7005a36d4c4`, planner baseline `63b593469dcb47fbbb4962308df94767f7e1c618`. Target `implementation/campaign-scene-authority`; branch `change/d04-e1-02-read-contracts` under the commissioned group register. [Group register](../README.md) · [Construction](../CONSTRUCTION.md) · [Source map](SOURCE-MAP.md) · [Task cards](TASKS.md) · [Proof](PROOF.md).

Outcome: Exact receipt and reader DTO contracts and portable public P01 proof at Change completion. Predecessors: D04-E1-01; inspect their joined source postconditions and actual target HEAD before dispatch. One parent, serial task cards; do not redesign, commission successors or run native qualification. No shared file writer outside this Change except normal serialized target join; separate worktree/build outputs.

## Planned impact (planned-impact.v1)

| Plane | Selected delta | Verification |
| --- | --- | --- |
| Product | No new product promise; preserve [ratified narrative-only scope](../../../../../docs/product/experience/play-and-decisions.md#narrative-only-campaign-e1). | No changed player meaning or activation. |
| Technical | Realize existing [selected contract](../../../../../packages/domain/campaign-authority/README.md) in the D04-owned story-interface subpath; no logical ABI amendment. | Exact source postconditions and P01/P03/P05. |
| Code | `packages/story-interface/src/narrative-campaign/receipts.ts`; `packages/story-interface/src/narrative-campaign/index.ts`; `packages/story-interface/src/narrative-campaign/scene.ts`; `packages/domain/campaign-authority/test/commands.test.mjs`; `packages/domain/campaign-authority/test/receipts.test.mjs`; `packages/domain/campaign-authority/test/scene.test.mjs`; `packages/domain/campaign-authority/test/isolation.test.mjs` | Named cards; no outside write. |
| Related | Group register and Change receipt/archival under existing lifecycle on execution; no canonical policy rewrite. | Parent records exact commit/diff and downstream proof. |

Only assigned source and explicit cheap checks; no live DB, provider, public binding, global queue, broad test suite or real joint integration. On material source/contract drift, failed authority or unverified outcome stop affected Change and return evidence. Source-join does not imply P01–P07 acceptance. Archive through existing Change lifecycle after assigned source postconditions and proof disposition, preserving evidence; do not auto-select next.
