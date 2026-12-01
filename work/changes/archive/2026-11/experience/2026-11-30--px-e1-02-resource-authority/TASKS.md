# PX-E1-02 | ordered task cards

Read [CHANGE](../../../../open/player-experience-renewal/2026-11-30--px-e1-02-resource-authority/CHANGE.md) first. Shared contract paths are relative to the group; all source paths repository-relative. Only named writes; no broad audit or redesign. Predecessors must be joined before dispatch.

## T01 | Single counter and exact refusal ledger

**After:** Change predecessors. **Writes:**
- `apps/web/src/shared/api/resource-read-authority.ts`
- `apps/web/src/shared/api/story-snapshot-write.ts`
- `apps/web/src/shared/api/story-snapshot-write.test.ts`

**Initial anchors:**
- `apps/web/src/shared/api/story-snapshot-write.ts::ClientEpochState,allocateStorySnapshotEpoch,writeStorySnapshot,clearStorySnapshotEpochs`
- `apps/web/src/shared/api/story-snapshot-reconcile.ts::reconcileStorySnapshot`
- `apps/web/src/shared/api/web-owner.ts::assertClientCapture,OwnerCapture`
- ../READ-AUTHORITY.md §A

**Selected edit / algorithm:** Implement §A using one WeakMap and move existing applied-epoch/counter custody without resetting it on ordinary cache clear. Keep original epoch exports. Add stable external-store notification, exact ancestor barrier and owner validation; add snapshot write source marker and acceptance result per §B, without raw alternative writer. Negative tests: earlier ticket vs high-water refusal, post-recovery stale closure, ancestor recovery not descendant, independent story and client, same-owner suspend/cache clear preserve refusal, new owner retires it, higher-version old mutation refused, existing W03 monotonic behavior unchanged. No production render consumers in this task.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/shared/api/story-snapshot-write.test.ts`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T02 | Guard actual snapshot GET and Query return

**After:** T01. **Writes:**
- `apps/web/src/lib/story-transport.ts`
- `apps/web/src/shared/api/story-snapshot-query.ts`
- `apps/web/src/shared/api/story-snapshot-query.test.ts`

**Initial anchors:**
- `apps/web/src/lib/story-transport.ts::readStorySnapshot`
- `apps/web/src/shared/api/story-snapshot-query.ts::storySnapshotQueryOptions,playStorySnapshotQueryOptions`
- `apps/web/src/shared/api/story-snapshot-write.ts::writeStorySnapshot`
- `apps/web/src/shared/api/web-transport.ts::webFetch`
- ../READ-AUTHORITY.md §B

**Selected edit / algorithm:** Add optional trusted response refusal observation to readStorySnapshot (returned domain 404 only); preserve all other callers/default transport. Implement readPlayStorySnapshot using shared read ticket and exact identity, abort/owner checks; both browser snapshot query options use guarded read and sole W03 write. Record accepted ticket only after successful W03 acceptance; normal stale fallback retained outside refusal, not for recovery. Reject stale 404, delayed GET and foreign id; 503/abort/401/protocol error must not create resource refusal. Add existing actual Query harness tests for fresh hydration and old higher-viewVersion completion. Do not wire command consumers yet.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/shared/api/story-snapshot-query.test.ts`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T03 | Guard exact chronology and checkpoint GETs

**After:** T02. **Writes:**
- `apps/web/src/shared/api/story-history-query.ts`
- `apps/web/src/shared/api/story-historical-query.ts`
- `apps/web/src/shared/api/resource-history-query.test.ts`

**Initial anchors:**
- `apps/web/src/shared/api/story-history-query.ts::readStoryHistoryPage,storyHistoryInfiniteOptions`
- `apps/web/src/shared/api/story-historical-query.ts::readHistoricalScene,storyHistoricalSceneOptions`
- `apps/web/src/test/web-owner-fixture.tsx`
- ../READ-AUTHORITY.md §B

**Selected edit / algorithm:** Wrap real queryFns with issue-before-GET and record-after-parse metadata, passing actual Query client and signal; 404 callback after webFetch returns, before existing error; preserve existing numeric history cursor and default key. Exact historical sequence/story/hash schema/canRespond and selection capture passageId/generation checks before read evidence/return (READ-AUTHORITY B); missing selection cannot record eligible checkpoint recovery. No new query family. Test actual InfiniteQueryObserver and QueryObserver via markedResponse: chronology refusal affects selected checkpoint, checkpoint refusal does not hide chronology, no stale-page admission after ancestor refusal, wrong sequence, correct sequence/wrong passage, obsolete selection and non-404 do not clear; exact selected result required. Existing standalone consumer query options remain compatible. Do not alter history UI here.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/shared/api/resource-history-query.test.ts`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T04 | Prove explicit committed observer recovery

**After:** T03. **Writes:**
- `apps/web/src/shared/api/resource-read-authority.ts`
- `apps/web/src/shared/api/resource-read-authority.test.ts`

**Initial anchors:**
- `apps/web/src/shared/api/story-snapshot-query.ts::playStorySnapshotQueryOptions`
- `apps/web/src/shared/api/story-history-query.ts::storyHistoryInfiniteOptions`
- `apps/web/src/shared/api/story-historical-query.ts::storyHistoricalSceneOptions`
- `apps/web/src/test/web-owner-fixture.tsx`
- ../READ-AUTHORITY.md §C

**Selected edit / algorithm:** Implement exact recovery flight per §C using actual observer refetch result, not mocked Query or flags. Test same-owner 404 with previously cached value, cancel and await prebarrier request, delayed old higher snapshot/old 404, two Check clicks, successful after-barrier exact commit, no success on error reset/hydration/SSE/mutation, fresh 404 during recovery, owner change, abort/revert. History: two loaded pages, refetch both from latest with actual numeric cursor; refuse partial result or second-page failure; preserve selected sequence/passage identity; descendant needs distinct recovery. Checkpoint: same sequence wrong passage leaves latch closed even if schema valid; no evidence or restore, A→B→A generation invalidates flight, then correct current selected result commits and opens only exact key. Assert actual gate notification as well as observer state. Follow §C selection predicates throughout cancellation, refetch and commit. Subscribe through state transitions and assert latch remains closed until commit. Prove late completion cannot overwrite recovered data. If locked version cannot demonstrate the commit/flight algorithm, stop PX-02 and dependent cutover; do not lower proof.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/shared/api/resource-read-authority.test.ts src/shared/api/story-snapshot-write.test.ts src/shared/api/story-snapshot-query.test.ts src/shared/api/resource-history-query.test.ts`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.
