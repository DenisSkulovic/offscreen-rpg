# D04-E1-04 | Three permanent relation declarations

**Status: DONE at bounded source scope (2026-12-02); archived.** Source commit declares narrativeOperation/narrativeCampaign/narrativeScene (3 tables, named scoped FKs, checks); `tsc --noEmit` exit 0; P02 native catalog proof NOT RUN. Deviation notes: owner FK uses a type-only `as unknown as AnyPgColumn` cast (dual-package drizzle Column type hazard; runtime FK unchanged); created_at/updated_at have no DB default (writer supplies). One independently joinable source Change, 1 task cards. Owner-ratified isolated E1 `d393d956244753659401d019780fb7005a36d4c4`, planner baseline `63b593469dcb47fbbb4962308df94767f7e1c618`. Target `implementation/campaign-scene-authority`; branch `change/d04-e1-04-permanent-schema` only on later commission. [Group register](../../../../open/campaign-scene-authority/README.md) · [Construction](../../../../open/campaign-scene-authority/CONSTRUCTION.md) · [Source map](SOURCE-MAP.md) · [Task cards](TASKS.md) · [Proof](PROOF.md).

Outcome: Three permanent relation declarations. Predecessors: D04-E1-01; inspect their joined source postconditions and actual target HEAD before dispatch. One parent, serial task cards; do not redesign, commission successors or run native qualification. No shared file writer outside this Change except normal serialized target join; separate worktree/build outputs.

## Planned impact (planned-impact.v1)

| Plane | Selected delta | Verification |
| --- | --- | --- |
| Product | No new product promise; preserve [ratified narrative-only scope](../../../../../docs/product/experience/play-and-decisions.md#narrative-only-campaign-e1). | No changed player meaning or activation. |
| Technical | Realize existing [selected contract](../../../../../packages/domain/campaign-authority/README.md); no contract amendment. | Exact source postconditions and P02. |
| Code | `packages/domain/campaign-authority/src/persistence/columns.ts`; `packages/domain/campaign-authority/src/persistence/schema.ts`; `packages/domain/campaign-authority/src/persistence/index.ts` | Named cards; no outside write. |
| Related | Group register and Change receipt/archival under existing lifecycle on execution; no canonical policy rewrite. | Parent records exact commit/diff and downstream proof. |

Only assigned source and explicit cheap checks; no live DB, provider, public binding, global queue, broad test suite or real joint integration. On material source/contract drift, failed authority or unverified outcome stop affected Change and return evidence. Source-join does not imply P01–P07 acceptance. Archive through existing Change lifecycle after assigned source postconditions and proof disposition, preserving evidence; do not auto-select next.
