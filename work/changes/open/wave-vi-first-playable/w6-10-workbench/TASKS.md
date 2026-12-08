# W6-10 | Task queue

- **Base:** latest main; T01 consumes committed W6-10b T03 deployment schema; each later portion consumes actual admission, step/effect, subscriber, preview, DTO and viewer contracts. Full joined predecessors apply to final integration/proof, not independent source. Record SHA at dispatch.
- **State:** commissioned under the Wave VI group; releases are in the [group register](../README.md#construction-state-and-dispatch-2026-12-07). T01 source is committed at unit scope; it imports `../deployment.js`, which is only on `change/w6-10b-library`, so this branch does not typecheck until that file joins the target. **Selected task:** none.
- **Contract owners:** [DWB](../../../../designs/open/story-workbench/E2-CANDIDATE.md) and [CHANGE](CHANGE.md).
- **Shared locks:**
  - the migration stream (T07);
  - `apps/api/src/{app.module.ts,config/env.schema.ts}`;
  - `apps/worker/src/**` (W6-07);
  - package exports and the lockfile (custodian).
- **DAG (source):** T01 → (T02 ∥ T03 ∥ T04), subject to their exact external source edges. T05 consumes T03/T04 and actual provider/module contracts. T06 UI authorship consumes inspection DTOs and shared viewer without waiting for T05 route execution; final activation consumes T05. T07 native/migration after T01–T05 and joined W6-07; test authorship may overlap. RH-04 holds only affected exact served-evidence reads and their acceptance.
- **Every dev read:**
  1. Re-check the deployment, `DEV_INSPECTORS` membership, the live designation and current `can_read`, in one read transaction.
  2. Write the audit row.
  3. Disclose.

  Any failure gives a concealed 404, or a close if the stream is open.

## T01 | Inspection configuration, designation and audit | PLANNER-READY

- **Release:** once W6-10b T03 deployment schema is committed. Independent config/designation/audit source; serialize `tables.ts` ownership and later migration generation. No W6-06/07/08 whole-Change wait.
- **Depth:** high (the authority boundary).
- **May write:**
  - `packages/domain/story-play/src/inspection/{config,designation,audit}.ts`;
  - `src/db/tables.ts` (the two tables);
  - `test/unit/inspection-*`.
- **Read:**
  - [DWB §4–§4.1](../../../../designs/open/story-workbench/E2-CANDIDATE.md#4-authority-owner-direction-od-w6-3);
  - [PLIB §2.2](../../../../designs/open/product-library/E2-CANDIDATE.md#22-story-archive-secondary-to-play) "Enforcement" (the same allowlist shape).
- **Algorithm:**
  - `inspectionConfigSchema`: extends W6-10b's `offscreenDeploymentSchema` (`packages/domain/story-play/src/deployment.ts`, closed `OFFSCREEN_DEPLOYMENT` enum, unset allowed; distinct from the free-text telemetry label `DEPLOYMENT_ENVIRONMENT`) with `DEV_INSPECTORS` (comma-separated AuthN user ids: opaque text of 1–256 characters, compared exactly). It does not redeclare the enum.
    - A `superRefine` refuses `DEV_INSPECTORS` unless the deployment is `development-poc`.
    - It is exported for both the API and the Worker composition roots, so both validate identically.
  - `designateInTransaction(tx, cfg, actor, storyId)` (the real provider for W6-06's `designate` dependency):
    - refuses `inspection_not_permitted` unless the deployment is `development-poc` and the actor is in `DEV_INSPECTORS`;
    - otherwise inserts the designation for the creator, with `granted_by = user_id`.
  - `holdPermitted(cfg, actor)` = `development-poc` ∧ actor ∈ `DEV_INSPECTORS`.
  - `requireInspector(tx, cfg, actor, storyId)` locks the member row `FOR SHARE` through `requireCurrentParticipant(read)`, then reads the live designation (not revoked, not expired).
  - `recordAccess(tx, row)`: an insert. A failure throws `audit_unavailable`.
  - `devCapabilities(cfg, actor)` returns `{inspect, hold}`.
- **Test:**
  - The boot refusal matrix.
  - The designation CHECKs.
  - A revoked or expired designation, or a non-member, is refused.
- **Stop:** the creator identity is not available inside T0 without another read.

- **Done:** `src/inspection/{config,designation,audit}.ts` and the two tables; not yet exported from the package. "`user_id` is the story creator" cannot be a CHECK, because `story` has no creator column: it rests on `designateInTransaction` being called only in T0 with the launching actor. T03 and T05 must commit denial audits outside the refused transaction, and `requireInspector` takes `FOR SHARE`, so that transaction is not read-only. The T07 migration makes `story_diagnostic_access` append-only for `game_runtime`.

## T02 | Designation and hold providers | PLANNER-READY

- **Depth:** PATCH (no lock order change; no W6-06 file edit).
- **Requires:** T01, actual W6-06 T04 launch provider contract and W6-08 story-play module source; final provider registration follows that source on main.
- **May write:**
  - `apps/api/src/modules/story-play/story-play.module.ts` (the `holdPermitted` and `designate` providers, bound to T01 with the parsed inspection config);
  - `apps/api/test/story-play-providers.test.mjs`.
- **Read:**
  - W6-06 [T04](../../../archive/2026-12/other/2026-12-07--w6-06-launch-admission/TASKS.md#t04--launch-transaction-t0--released);
  - [shared contracts §2.2](../../../../designs/committee/first-playable/CONVERGENCE.md#22-launch-transaction-t0).
- **Algorithm:**
  - Provide `designate = (tx, actor, storyId) => designateInTransaction(tx, cfg, actor, storyId)` and `holdPermitted = (tx, actor) => holdPermitted(cfg, actor)` to the W6-06 composers. W6-06 T04 already calls `deps.designate` after Stories creates the story (step 5) when `inspect` is true, and `inspect` is already in its selection digest.
  - Outside `development-poc` the refusing defaults stay bound.
- **Test:**
  - An inspect launch outside `development-poc` is refused, with no rows.
  - Inside, there is one designation.
  - Replaying the launch creates no second designation.
  - `hold` is refused for a non-inspector.
- **Stop:** W6-06 lacks the `designate` dependency at dispatch.

- **Trap:** `designate` runs inside `financeTransaction`, which reports any thrown error with a string `code` as `transaction_failed`. The provider must catch `InspectionRefused` and return `inspection_not_permitted`.

- **T02 built (unit scope):** `inspectionLaunchDeps(cfg)` supplies `designate` and `holdPermitted` only under `development-poc`; the API reads `DEV_INSPECTORS` through `readInspectionConfig` (T05 reuses it). Native launch with `inspect`, replay and refused-launch rows are NOT RUN; the Worker reads `DEV_INSPECTORS` for preview disclosure.

## T03 | Inspection reads and diff | PLANNER-READY

- **Release:** after T01 and exact record sources, author independent manifest/event projections and owning DTOs. Hold served-revision/step-detail/diff portions whose exact identities depend on RH-04/H02; never infer or substitute latest content.
- **Depth:** high.
- **Requires:** T01.
- **May write:**
  - `packages/domain/story-play/src/inspection/{manifest,events,step-detail,revision,diff}.ts`;
  - `src/schemas/inspection.ts`;
  - `test/{unit,integration}/inspection-*`;
  - `package.json` dependency on `diff` (custodian).
- **Read:**
  - [DWB §3, §5](../../../../designs/open/story-workbench/E2-CANDIDATE.md#3-reads);
  - [shared contracts §4.1](../../../../designs/committee/first-playable/CONVERGENCE.md#41-records-story-play);
  - the WVW-07 decoder.
- **Algorithm:**
  - Reads:
    - `readWorkbench(attemptId?)`: the manifest of phase, visible revision, cursor, coverage and sections;
    - `listAttemptEvents(after)`: steps and effects ordered by commit ordinal, at most 100 rows or 256 KiB, with an opaque scope-bound cursor;
    - `readStepDetail`: input and output content through the decoder;
    - `readRevision(documentId, revision, area)`: validates the document and attempt association server-side, and refuses any hash or key input;
    - `readDiff(from, to)`: decodes both sides with 1 MiB and 200 ms bounds and diffs them with `diff` (`diffLines`). If either side is `erased`, `corrupt` or `busy`, the result is `diff unavailable: <class>`, and the readable side stays viewable.
  - Coverage labels: `not recorded | truncated | erased | corrupt | busy | not applicable`. An authored publication shows no trace.
  - Audit: one row per sensitive detail read, one per manifest request and one per metadata listing.
- **Test:**
  - Working revisions A, B and C with discard, move and remove, each read exactly.
  - An erased side gives a labelled unavailable diff.
  - A 2 MiB revision gives an unavailable diff, but both sides stay readable.
  - Probing a foreign story's document id returns 404.
- **Stop:** `served_observations` cannot identify the exact served revision.

- **Done (unit scope):** `inspection/{manifest,events}.ts`, `schemas/inspection.ts` (metadata only; `inspectedRead` is the shared authorize, read and audit seam). Step detail, revisions and diff held on RH-04/H02. Usage and expense are not projected. T05 maps `AuditUnavailable` to the concealed 404.

## T04 | Dev stream and preview publisher | PLANNER-READY

- **Depth:** high.
- **Requires:** T01 and actual W6-08 subscriber/W6-05 preview contract for stream mechanics; final Worker wiring consumes W6-07 host and activity exports. No whole-Change wait for independent stream source.
- **May write:**
  - `packages/domain/story-play/src/progress/{dev-stream,preview-publisher}.ts`;
  - `apps/worker/src/**` (preview wiring only);
  - `test/{unit,integration}/dev-stream*`.
- **Read:**
  - [LWP §2–§7](../../../../designs/open/agent-streaming/E2-CANDIDATE.md#2-truth-and-the-three-streams);
  - W6-05 [T03](../../../archive/2026-12/other/2026-12-06--w6-05-models-agents-execution/TASKS.md#t03--preview-handoff-and-the-emit-amendment--planner-ready).
- **Algorithm:**
  - **`createPreviewPublisher(redis, canDisclose)`** publishes to `story:{id}:dev`. `canDisclose(storyId)` checks the designation, cached for at most 2 s. When the check is absent or fails, nothing is published and the handoff turns off.
    - The Worker installs it only when the configuration is `development-poc` **and** the preview transport is enabled after ACL proof. Otherwise no preview sink is installed.
  - **`openDevStream(deps, actor, storyId, lastEventId)`** uses the same connection order as the player stream: subscribe, then an authorized snapshot, then a replay after the cursor (id `<attemptId>:<ordinal>`), then a drain.
    - Preview events carry no `id` and never advance the cursor.
    - It re-authorizes every 15 s and before each preview batch.
    - **Audit:** the API audits each delivered preview batch.
    - **Bad cursor:** a malformed, foreign or expired `Last-Event-ID` resets to a snapshot.
    - **Caps:** at most 5 batches/s of 4 KiB; a queue of 64 events or 256 KiB.
- **Test:**
  - Revocation during a queued preview closes the stream.
  - An audit failure suppresses the batch while the step completes.
  - A replay after reconnect.
  - Preview never advances the cursor.
  - In production configuration no publish call occurs (spy).
- **Stop:** the ACL-isolated Redis user cannot be configured locally.

- **Done (unit scope):** `progress/{dev-stream,preview-publisher}.ts`, `schemas/dev-stream.ts`. The cursor is `<attemptId>:<stepOrdinal>.<effectOrdinal>` because steps and effects are numbered separately. The Worker installs the publisher only under `development-poc` with `PREVIEW_REDIS_URL` set (off by default); The API subscribes to the preview channel only with `PREVIEW_SUBSCRIBER_REDIS_URL` (its own user, `development-poc` only), otherwise the stream reports `preview-unavailable`. Open streams re-verify the opening session. The ACL rules are proven on a disposable Redis by `packages/foundation/cache/test/integration/acl.test.ts`; provisioning those users in a deployed Redis is open.
- **For T05:** export a transaction-level event reader with the `ReadDevEvents` shape from `inspection/events.ts` and pass it to `openDevStream`.

## T05 | Dev API module | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T03, T04.
- **May write:** `apps/api/src/modules/dev-stories/{dev-stories.module.ts,workbench.controller.ts,dev-events.controller.ts,capabilities.controller.ts}`, `apps/api/src/{app.module.ts,config/env.schema.ts}`, `apps/api/src/http/refusal-codes.ts` (adds `inspection_not_permitted`, `hold_not_permitted` and `audit_unavailable` to the typed table), `apps/api/test/dev-stories.test.mjs`.
- **Read:** [DWB §3](../../../../designs/open/story-workbench/E2-CANDIDATE.md#3-reads) route table.
- **Algorithm:**
  - `env.schema.ts` composes `inspectionConfigSchema`.
  - `buildAppModule` imports `DevStoriesModule` only when the deployment is `development-poc`.
  - The six DWB routes run under `AuthGuard` and `OwnerTagGuard`. The dev SSE is an `@Sse()` route over `openDevStream`.
  - `GET /api/dev/capabilities` returns `devCapabilities(cfg, actor)` = `{inspect, hold}`. It exists only when the module is registered; elsewhere the client receives 404 and treats it as no capabilities.
  - Responses carry `Cache-Control: private, no-store`.
- **Test:**
  - Routes, including `/api/dev/capabilities`, are 404 when unregistered.
  - The three inspection refusal codes map to their statuses, not 500.
  - The boot refusal.
  - The concealed 404 is identical for a non-designated owner and a missing story.
- **Stop:** none.

## T06 | Workbench web package and route | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** W6-10b T02 viewer and canonical T03/T04 inspection DTO/event contract for component source; T05 real API for final route activation and qualification.
- **May write:**
  - `packages/web/story-workbench/**` (`screens/workbench-screen.tsx`, `components/{attempt-selector,file-tree,artifact-pane,diff-view,timeline,context-view,usage-view,coverage-label,preview-pane}.tsx`, `queries.ts`, `live/use-dev-events.ts`, `server/**`, `test/**`);
  - `apps/web/app/(authenticated)/dev/stories/[storyId]/page.tsx`;
  - `apps/web/next.config.ts`.
- **Read:**
  - [DWB §2](../../../../designs/open/story-workbench/E2-CANDIDATE.md#2-experience);
  - [PLIB §2.3](../../../../designs/open/product-library/E2-CANDIDATE.md#23-shared-document-viewer).
- **Algorithm:**
  - **Layout:** a three-pane layout, with tabs under a narrow width. The selection lives in the URL.
  - **Artifact pane:** shows bodies through `@offscreen/document-viewer` in escaped-text mode.
  - **Diff:** rendered from the server result.
  - **Preview pane:** labelled provisional and cleared on a gap.
  - **Query keys:** separate from the player keys (tier `dev`). The cache is cleared on a change of identity, designation or attempt.
  - **Owner tag:** the page receives `ownerTag` as a prop; `queries.ts` sets `X-Offscreen-Owner` itself and uses `useQueryClient()`; no import of `OwnerScope` or another capability `-web` package.
  - A 404 from the API makes the page call `notFound()`.
  - **Read-only:** no controls. A link to Now covers a held opening.
- **Test:**
  - Coverage labels.
  - A diff-unavailable state.
  - A designation-revoked 404 clears the panes.
  - Changing tabs sends no mutation request (MSW spy).
- **Stop:** none.

- **T05 and T06 built (unit scope; web build passes):** `/api/dev/capabilities`, workbench, attempt events and developer stream, registered only under `development-poc`; `@offscreen/story-workbench-web` at `/dev/stories/[storyId]`. Web and API shapes were matched by source reading only.
- **Remaining:** held file tree, artifact and diff views (RH-04/H02); no context, usage or publication-change views (no DTO); two tabs instead of three panes; `readDevEvents` untested. Author and run independent T07 metadata/authority/audit/launch witnesses using current source and existing disposable fixture before body-read completion; keep native full G02 acceptance pending. E3 owns embedded shell and release packaging; serialize shared web component edits, do not duplicate them.
- **Remaining T04/T05 correction (2026-12-08, within existing commission; refresh actual assigned branch before edits):** `inspection/live/stream.ts` `replay` reads a bounded metadata page but later replays lack an audit row; `pull` yields queued rows without a fresh authority check. Keep existing cursor/protocol and caps. Each replay page (initial and subsequent, including cursor reset) must authorize and append one metadata-page audit row in the same transaction before any page frames become available; record actual attempt ID when present and safe cursor range, no bodies. Prepare page/cursor/backlog locally and publish to stream state only after commit; discard on close/failure. Before yielding each queued private timeline/snapshot frame, verify session and fresh `requireInspector`; failure closes and clears backlog. The opening audit stays per connection; no extra per-row audit for already audited metadata. Preview remains separately audited per batch and disabled pending its existing holds. Do not claim network atomicity or recall bytes already emitted. Preserve bounded replay page and backpressure. In `apps/api/src/modules/dev-stories/dev-events.controller.ts` `messages`, emit existing typed `heartbeat` event with data and the same last timeline ID (not the SSE comment invisible to EventSource); no cursor advance or new event schema. E3 watchdog depends on this exact native frame. Focused `test/unit/dev-stream.test.ts`, existing API dev-stories HTTP tests and native W6-10 proof: initial/later page audit commit before frame, audit failure no page, revocation/session loss between queued rows closes, no cursor advancement on heartbeat, healthy idle connection reaches browser listener, no preview activation. Coordinate API fixture writes with E3 T04 and domain paths with DOM-D01; tests use synthetic sessions and owned resources. This does not release RH-04/H02 body or exact served-revision holds.

## T07 | Migration and native suite | PLANNER-READY

- **Registry before generation:** add `storyDiagnosticDesignation` and `storyDiagnosticAccess` to `tools/db-migrations/src/registry/story-play.ts`, which lists tables explicitly.
- **Depth:** high.
- **Requires:** T01–T05 and the W6-07 migration on main for migration and native execution; test authorship can overlap settled source. All assigned Change proof and T06 completion remain required before join.
- **May write:** one generated migration and its journal; `packages/domain/story-play/test/integration/inspection/**`.
- **Algorithm:** generate the migration last on the stream. Run [PROOF G02](PROOF.md#g02-cases) on a disposable PostgreSQL 18, a disposable Redis and the W6-05 scripted transport.
- **Stop:** any case needs a live provider or shared Redis.

- **Migration built:** `0013_opposite_santa_claus.sql`, with `REVOKE UPDATE, DELETE` on the audit table; on PostgreSQL 18.7 all 14 migrations apply and the runtime role may only insert and read audit rows. The designation table still permits update and delete (decide). The rest of the native suite is NOT RUN.
- **Preview review and ACL proof (2026-12-07):** independent review found no Critical and two High, both fixed: open streams now re-verify the session (developer stream before each replay and preview batch and on heartbeat; player stream on heartbeat), and `DEV_INSPECTORS` accepts real opaque user ids. A refused `:dev` subscribe keeps the timeline; `PREVIEW_SUBSCRIBER_REDIS_URL` is a separate user. ACL proof 3 of 3 on Redis 8 (`packages/foundation/cache/test/integration/acl.test.ts`). **Before enabling previews:** provision those users in compose and the chart and the variable in the environment generator; rows already queued for a slow consumer can still leave until the next heartbeat. **Open:** preview loss is not always marked interrupted (LWP §8); creator identity is not a database constraint; nothing sets `revokedAt`.
