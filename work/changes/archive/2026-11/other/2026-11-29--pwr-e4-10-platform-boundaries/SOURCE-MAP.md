# PWR-E4-10 | article-specific source and conservation map

Frozen original `c7854dda213f5fd65fe2feb0378cabaa6a4e4a90`. Read only the section for the assigned article; the exact section ranges below refer to the original (not mutable line numbers after staging). See [shared conservation policy](../../../../../designs/archive/technical-knowledge-refoundation/implementation-record/SOURCE-MAP.md#conservation-policy-and-exact-destinations). Every direct section body keeps every material claim under its existing owner and same heading, with exact authority and scope. No discretionary transfer or deletion. Only explicitly named correction/label exceptions are authorized.

## data-and-persistence

Original `docs/technical/platform/data-and-persistence.md` blob `53696e47ad6524827c16a800294784cc04ca9dc0`, 86815 bytes. Destination same canonical path; draft `docs-next/technical/platform/data-and-persistence.md`. **Decided delta:** Narrow only: replace the universal current v2 refusal at **all three** frozen locations: `#story-snapshot-and-chronology` line 183 (final sentence), `#scene-checkpoint-v2-storage` line 205 (final sentence), and `#mutable-field-inventory` line 221 (final sentence). Keep the selected future completeness requirement, v1 table scoped v1, storage limits, publication fence and all original historic evidence (including the older local two-process proof, not v2). Source-observed at the frozen SHA: `forkFromSceneCheckpoint` dispatches v2 only with `preparedV2`; `forkFromSceneCheckpointV2` and `buildV2ForkRows` reconstruct representable historical state with source passage/hash, authenticated owner and distinct child identity, exact settings revision and `assertReconstructedV2Matches` inside the transaction. Missing preparation, mechanicsAbsent, unrepresentable action/obligation, incomplete settings, conflicting child or changed/mismatched selector refuse; never rebuild from later live state. All three sections must describe the same guarded v2 boundary, without implying arbitrary active-work, native or release qualification. Use current stories/campaign/storyteller schemas in packages/story-persistence and outbox schema in packages/outbox for current references at lines 181,223,303,414; historical old path only with provenance. Preserve DB/SQL/object-store/transaction guarantees and unrelated sections byte-identical.

**Source anchors:** `packages/story-persistence/src/stories.ts`, `packages/story-engine/src/stories/forks.ts`, `packages/story-engine/src/stories/fork-v2-reconstruct.ts`, `packages/documents/src/scene-checkpoint-schema.ts`. **Acceptance:** inspect all three named destination sections; no universal current v2 refusal survives. Retain actual refusal conditions and old proof scope. **Negative:** blanket current v2 refusal at any of the three locations, or v2 format alone authorizes cloning arbitrary active work, uses later parent state or fabricates a selector; DB source ownership is silently moved again.

| Original direct section span | Exact destination heading ID (same path) | Indexed authority (diagnostic) | Disposition |
| --- | --- | --- | --- |
| 1–8 | `data-and-consistency` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 9–14 | `postgresql-package-ownership` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 15–44 | `who-owns-the-durable-record` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 45–61 | `durable-records` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 62–67 | `implemented-private-draft` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 68–73 | `implemented-generation-records` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 74–79 | `implemented-execution-notices` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 80–87 | `implemented-launch-operation-ledger` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 88–95 | `implemented-story-initialization` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 96–101 | `implemented-passage-generation-provenance` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 102–115 | `implemented-continuation-commit-component` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 116–127 | `implemented-fixed-wait` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 128–135 | `implemented-decision-deadline` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 136–143 | `implemented-item-transfer` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 144–164 | `planned-story-records` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 165–178 | `interaction-contract-component` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 179–186 | `story-snapshot-and-chronology` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 187–202 | `scene-checkpoint-v1` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 203–206 | `scene-checkpoint-v2-storage` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 207–218 | `publication-fence` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 219–309 | `mutable-field-inventory` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 310–331 | `scene-payloads` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 332–339 | `flexible-without-becoming-untyped` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 340–355 | `selected-document-store` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 356–371 | `spatial-model-boundary` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 372–381 | `quantities-and-ownership` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 382–389 | `story-isolation-and-indexes` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 390–403 | `changes-retention-and-deletion` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 404–409 | `profiled-storyteller-storage` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 410–436 | `proposed-service-schemas-and-delivery-records` | proposal | preserve all material claims, scope and evidence; only the named corrections above |
| 437–445 | `contract-dependencies` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |

## http-api-and-client-contracts

Original `docs/technical/platform/http-api-and-client-contracts.md` blob `f863604ea54598d621f8349ff8d26a68d37b33c3`, 26602 bytes. Destination same canonical path; draft `docs-next/technical/platform/http-api-and-client-contracts.md`. **Decided delta:** Narrow only: clarify in lead that launch/fork selected contracts coexist with present source paths and dated b3113814 handler inspection; source observation does not establish new endpoint-wide proof. Preserve the five route rules and all status, recovery, private DTO and service boundaries byte-for-byte outside the lead. Do not promote the separate open API Foundation design. Accepted-current input at `7d29259beaa96fa1f927a1c012cfc0a912412eab`: `docs/technical/platform/http-api-and-client-contracts.md` blob `fc35539ddb5bdf045366ea49ba13a5c3f76d88df`. Verify the frozen original blob at `c7854dda213f5fd65fe2feb0378cabaa6a4e4a90` and this exact current input blob; the approved current article adds 2 paragraph(s) immediately after its H1 and blank line. Retain that entire added lead verbatim at that position in the staged article, including its links, selected/not-implemented proof status and more-specific precedence over older wording. All frozen section spans below/above refer only to the frozen original; preserve its remaining material guarantees. Do not implement Next E1, invent additional scope, or claim application/native/public qualification. Negative: missing or altered selected lead, stale incarnation admission, or false implementation claim.

**Source anchors:** `apps/api/src/modules/stories/controller.ts`, `apps/game-authority/src/launch-put.ts`, `apps/game-authority/src/launch-ledger.ts`, `apps/api/src/modules/stories/game-authority-client.ts`. **Negative:** 202/SSE is treated as committed truth, a transport retry creates a new operation, or an operator-only proposal becomes public API.

| Original direct section span | Exact destination heading ID (same path) | Indexed authority (diagnostic) | Disposition |
| --- | --- | --- | --- |
| 1–18 | `cross-route-http-identity-receipt-and-client-read-contract` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 19–36 | `authenticated-actor-scope` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 37–64 | `frozen-operation-identity` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 65–86 | `accepted-response-versus-committed-world` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 87–106 | `get-truth-and-sse-hints` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 107–129 | `error-and-uncertainty-recovery` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 130–149 | `private-dto-projection` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 150–166 | `review-a-new-route` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 167–178 | `service-calls-are-not-player-routes` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 179–189 | `contract-dependencies` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 190–202 | `unknowns` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 203–224 | `evidence-read` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |

## topology

Original `docs/technical/platform/topology.md` blob `d6afaf7433efc14bfa5e92272711889b030c6997`, 57307 bytes. Destination same canonical path; draft `docs-next/technical/platform/topology.md`. **Decided delta:** Narrow only: replace opening universal implementation-design label with four explicit roles (selected contract, dated source, proposed learning topology, scoped proof). Correct current source orientation: API currently composes Story Engine/auth/db/cache/docs, private GA distinct; maintained Temporal Runtime exists, generic Agent Core/Worker separately owned. Worker E1 bounded source foundation is integrated from `f81341694dc7412d42facf3df28073eb7bb3eafc`, native matrix not established (see current `agent-worker.md`); Next E1 is owner-ratified, not implemented/qualified (see current `client/architecture.md` and deployment/identity/HTTP owners). Retain all learning/service proposals as proposals, exact existing guarantees, limits and mixed foundation sections; no new service, release deployment or topology selection. Leave other sections unchanged except contradictory present-tense source/route sentences.

**Source anchors:** `apps/api/src/main.ts`, `apps/game-authority/src/application.ts`, `packages/story-engine/README.md`, `packages/platform/temporal-runtime/src/index.ts`. **Negative:** An unselected API proposal or selected-but-unqualified Next E1 appears as running source, or Worker source acceptance is treated as native/production qualification, or current K8s declarations prove distributed play/release readiness.

| Original direct section span | Exact destination heading ID (same path) | Indexed authority (diagnostic) | Disposition |
| --- | --- | --- | --- |
| 1–6 | `technical-architecture` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 7–22 | `who-owns-the-boundary` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 23–43 | `recommendation` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 44–69 | `runtime-shape` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 70–87 | `current-deployment-declarations` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 88–114 | `distributed-learning-target` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 115–127 | `component-proof-ledger-dated-observations` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 128–137 | `selected-lab-edge` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 138–178 | `proposed-service-ownership` | proposal | preserve all material claims, scope and evidence; only the named corrections above |
| 179–226 | `code-organization` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 227–234 | `storage-choices-and-alternatives` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 235–247 | `what-handles-events-and-background-work` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 248–255 | `gameplay-transitions-and-durable-follow-ups` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 256–270 | `user-flow-contracts` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 271–278 | `scale-targets-and-current-limits` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 279–290 | `where-to-go-deeper` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |
| 291–300 | `contract-dependencies` | selected-technical | preserve all material claims, scope and evidence; only the named corrections above |

## notifications | no-op

`docs/technical/platform/notifications.md` blob `1bd129e030699e3d73a90823c7f9f8fe5124c66e`. Narrow no-op: current opening already distinguishes offscreen_story_view/SSE invalidation from proposed external delivery and unratified Web Push. Preserve article byte-identical; no new delivery or evidence claim. Source anchors: `packages/story-engine/src/stories/view-notification.ts`, `apps/api/src/modules/stories/story-update-hub.ts`, `apps/web/src/features/play/use-story-live-updates.ts`. Negative: A PostgreSQL notification/SSE heartbeat counts as phone delivery, grants action or establishes story truth. No draft or write. Compare complete byte identity at final cutover.
