# NEXT-E1-10 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. PLANNER-BLOCKED H02; selected task none. Corrected candidate pending focused independent re-review. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03 → T04. No concurrent child builds or tests in one checkout.

## T01 | Guard shared read leaves | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, 08/09.

May write: apps/web/src/shared/api/draft-query.ts; apps/web/src/shared/api/drafts-list-query.ts; apps/web/src/shared/api/opening-query.ts; apps/web/src/shared/api/resolution-receipt-client.ts; apps/web/src/shared/api/settings-query.ts; apps/web/src/shared/api/stories-list-query.ts; apps/web/src/shared/api/story-historical-query.ts; apps/web/src/shared/api/story-history-query.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../SOURCE-MAP.md read leaves; ../INTERFACES.md E/F; query-keys.ts.

Algorithm: Replace direct fetch with captured webFetch, preserve exact query params/pagination/DTO/schema and existing bounded GET policy. Pass owner closure into query options; assert before accepting parsed data. SSR uses keys directly.

Test: Source gate T04

Negative: Suspended owner cannot issue follow-up GET or accept old results

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Story transport and leaf consumers | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/web/src/lib/story-transport.ts; apps/web/src/shared/api/story-snapshot-query.ts; apps/web/src/features/play/view.tsx; apps/web/src/features/play/history.tsx; apps/web/src/features/play/campaign-settings.tsx; apps/web/src/features/play/ui/campaign-play.tsx; apps/web/src/features/stories/drafts/storyteller-select.tsx; apps/web/src/features/stories/drafts/draft-editor.tsx; apps/web/src/features/stories/opening/opening-preview.tsx; apps/web/src/features/stories/library/draft-list.tsx; apps/web/src/features/stories/library/live-story-list.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../SOURCE-MAP.md read consumer and snapshot callback rows; story-transport.ts readStorySnapshot/submitStoryJson; story-snapshot-query.ts; view.tsx acceptSnapshot; ../INTERFACES.md F/F1.

Algorithm: Convert story-transport to exact F1 readStorySnapshot(capture,storyId,signal?) and submitStoryJson(capture,{url,body,signal?}); carry initiating capture and allocate epoch before actual snapshot GET. In story-snapshot-query use guarded writer and same capture/epoch; in view.tsx change playFrameDetails/stage-extras and PlayScene.acceptSnapshot to SnapshotCompletion, pass through unchanged. Change campaign-settings and ui/campaign-play props to identical callback type, no epoch allocation in receiver. Convert listed read consumer closures; 11 T01/T03 owns callback producers. Keep existing keys/schema/reconciliation and no temporary compatibility overload.

Test: Source gate T04 (joined source may temporarily not compile until remaining call sites)

Negative: Late read or owner change cannot populate Query or accept new resource data

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Native stream binding | Proposed task

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T02 source postcondition.

May write: apps/web/src/shared/api/story-update-stream.ts; apps/web/src/features/play/use-story-live-updates.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: story-update-stream.ts EventSource and hint validation; use-story-live-updates.ts; ../INTERFACES.md F.

Algorithm: Create EventSource only from active capture with exactly one encoded ownerTag on v1 updates path. Register close on retirement/suspend. onerror closes, revalidate same tag no-store, reopen only when same active capture/new activation after authoritative success, preserve visibility/dedupe/GET-only invalidation. No tag logging.

Test: Source gate T04

Negative: Old stream hint cannot invalidate new owner; malformed hints/dedup unchanged; no arbitrary JSON timeout

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T04 | Test guarded read and stream | Proposed task

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T03 source postcondition.

May write: apps/web/src/lib/story-transport.test.ts; apps/web/src/shared/api/story-snapshot-query.test.ts; apps/web/src/shared/api/story-update-stream.test.ts; apps/web/src/features/play/use-story-live-updates.test.tsx; apps/web/src/features/play/history.test.tsx; apps/web/src/features/stories/library/draft-list.test.tsx; apps/web/src/features/stories/library/live-story-list.test.tsx. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01–T03; ../INTERFACES.md F.

Algorithm: Explicit synthetic captures, mock marker/tag, body/status semantics and exact encoded query. Test late completion and stream closure/revalidation; preserve existing query keys and hint dedup. For these named existing suites, adapt explicit owner input or mount owner fixture from 08 T04, use v1 request assertions/marked responses, preserve all original business/negative assertions and canonical frozen endpoint strings. Check actual outgoing expected tag before matching response; never blanket-wrap fetch to manufacture successful markers. Source-only command-intent tests keep canonical endpoint identity and are edited only if types require it.

Test: pnpm --filter @offscreen/web exec vitest run src/lib/story-transport.test.ts src/shared/api/story-snapshot-query.test.ts src/shared/api/story-update-stream.test.ts src/features/play/use-story-live-updates.test.tsx (focused when all imported predecessors landed; otherwise 15 joined proof)

Negative: No unversioned request/cross-owner invalidation; same-tag old activation and wrong-client writer refuse; equal-version newer request wins regardless of arrival; valid higher domain version still wins; no callback-time epoch.

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
