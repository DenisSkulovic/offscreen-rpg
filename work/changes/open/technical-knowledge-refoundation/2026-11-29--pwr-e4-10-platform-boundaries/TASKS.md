# PWR-E4-10 | task queue

Base `c7854dda213f5fd65fe2feb0378cabaa6a4e4a90`; recheck integration source before dispatch. Change PLANNER-BLOCKED pending focused H01 re-review; selected task none. One task at a time. Parent owns path lock and proof; each task may write its single draft only. [Group](../README.md) and [proof](PROOF.md).

## T01 | data-and-persistence | proposed task

DEPTH=PATCH · DOCUMENT. Requires: actual commission, accepted packet, exact original blob and branch preparation. No sibling task dependency.

May write: `docs-next/technical/platform/data-and-persistence.md` only. Must not write: canonical docs, other drafts, shared staging README, source/runtime/tests/config.

Read: [`docs/technical/platform/data-and-persistence.md` (frozen source)](../../../../../docs/technical/platform/data-and-persistence.md); [article-specific mapping and instructions](SOURCE-MAP.md#data-and-persistence); `packages/story-persistence/src/stories.ts`, `packages/story-engine/src/stories/forks.ts`, `packages/story-engine/src/stories/fork-v2-reconstruct.ts` (only named scope).

Algorithm: Narrow only: replace the universal current v2 refusal at **all three** frozen locations: `#story-snapshot-and-chronology` line 183 (final sentence), `#scene-checkpoint-v2-storage` line 205 (final sentence), and `#mutable-field-inventory` line 221 (final sentence). Keep the selected future completeness requirement, v1 table scoped v1, storage limits, publication fence and all original historic evidence (including the older local two-process proof, not v2). Source-observed at the frozen SHA: `forkFromSceneCheckpoint` dispatches v2 only with `preparedV2`; `forkFromSceneCheckpointV2` and `buildV2ForkRows` reconstruct representable historical state with source passage/hash, authenticated owner and distinct child identity, exact settings revision and `assertReconstructedV2Matches` inside the transaction. Missing preparation, mechanicsAbsent, unrepresentable action/obligation, incomplete settings, conflicting child or changed/mismatched selector refuse; never rebuild from later live state. All three sections must describe the same guarded v2 boundary, without implying arbitrary active-work, native or release qualification. Use current stories/campaign/storyteller schemas in packages/story-persistence and outbox schema in packages/outbox for current references at lines 181,223,303,414; historical old path only with provenance. Preserve DB/SQL/object-store/transaction guarantees and unrelated sections byte-identical. Use exact source headings from the article map. Compose the final staged article with paths intended for canonical placement; preserve every original direct section's substantive semantics and exact heading identity. Keep original selected/proposed/observed/proof distinctions. No unbounded research or new authority decision. For an older realization claim not explicitly refreshed, keep its original date/revision/scope as a historical observation, not a current assertion. Stop on an actual material contradiction not decided in the mapping.

Test: source-only gate; parent runs the assigned heading/ownership check in PROOF, joint semantic acceptance belongs to 11. Acceptance: parent inspects the three named final sentences in the draft; none asserts universal current v2 refusal, all refer to the same guarded boundary and retain dated proof limitations. Negative: a remaining blanket refusal, or a v2 format alone authorizes cloning arbitrary active work, uses later parent state or fabricates a selector; DB source ownership is silently moved again.

Receipt: exact changed path, original blob, all retained heading IDs, named corrections actually made, any factual contradiction, diff status; no runtime proof claimed.

## T02 | http-api-and-client-contracts | proposed task

DEPTH=PATCH · DOCUMENT. Requires: actual commission, accepted packet, exact original blob and branch preparation. No sibling task dependency.

May write: `docs-next/technical/platform/http-api-and-client-contracts.md` only. Must not write: canonical docs, other drafts, shared staging README, source/runtime/tests/config.

Read: [`docs/technical/platform/http-api-and-client-contracts.md` (frozen source)](../../../../../docs/technical/platform/http-api-and-client-contracts.md); [article-specific mapping and instructions](SOURCE-MAP.md#http-api-and-client-contracts); `apps/api/src/modules/stories/controller.ts`, `apps/game-authority/src/launch-put.ts`, `apps/game-authority/src/launch-ledger.ts` (only named scope).

Algorithm: Narrow only: clarify in lead that launch/fork selected contracts coexist with present source paths and dated b3113814 handler inspection; source observation does not establish new endpoint-wide proof. Preserve the five route rules and all status, recovery, private DTO and service boundaries byte-for-byte outside the lead. Do not promote the separate open API Foundation design. Use exact source headings from the article map. Compose the final staged article with paths intended for canonical placement; preserve every original direct section's substantive semantics and exact heading identity. Keep original selected/proposed/observed/proof distinctions. No unbounded research or new authority decision. For an older realization claim not explicitly refreshed, keep its original date/revision/scope as a historical observation, not a current assertion. Stop on an actual material contradiction not decided in the mapping.

Test: source-only gate; parent runs the assigned heading/ownership check in PROOF, joint semantic acceptance belongs to 11. Negative: 202/SSE is treated as committed truth, a transport retry creates a new operation, or an operator-only proposal becomes public API.

Receipt: exact changed path, original blob, all retained heading IDs, named corrections actually made, any factual contradiction, diff status; no runtime proof claimed.

## T03 | topology | proposed task

DEPTH=PATCH · DOCUMENT. Requires: actual commission, accepted packet, exact original blob and branch preparation. No sibling task dependency.

May write: `docs-next/technical/platform/topology.md` only. Must not write: canonical docs, other drafts, shared staging README, source/runtime/tests/config.

Read: [`docs/technical/platform/topology.md` (frozen source)](../../../../../docs/technical/platform/topology.md); [article-specific mapping and instructions](SOURCE-MAP.md#topology); `apps/api/src/main.ts`, `apps/game-authority/src/application.ts`, `packages/story-engine/README.md` (only named scope).

Algorithm: Narrow only: replace opening universal implementation-design label with four explicit roles (selected contract, dated source, proposed learning topology, scoped proof). Correct current source orientation: API currently composes Story Engine/auth/db/cache/docs, private GA distinct; maintained Temporal Runtime exists, generic Agent Core/Worker separately owned. Retain all learning/service proposals as proposals, exact existing guarantees, limits and mixed foundation sections; no new service, release deployment or topology selection. Leave other sections unchanged except contradictory present-tense source/route sentences. Use exact source headings from the article map. Compose the final staged article with paths intended for canonical placement; preserve every original direct section's substantive semantics and exact heading identity. Keep original selected/proposed/observed/proof distinctions. No unbounded research or new authority decision. For an older realization claim not explicitly refreshed, keep its original date/revision/scope as a historical observation, not a current assertion. Stop on an actual material contradiction not decided in the mapping.

Test: source-only gate; parent runs the assigned heading/ownership check in PROOF, joint semantic acceptance belongs to 11. Negative: An unselected API/Worker/Next.js proposal appears as running source, or current K8s declarations prove distributed play/release readiness.

Receipt: exact changed path, original blob, all retained heading IDs, named corrections actually made, any factual contradiction, diff status; no runtime proof claimed.
