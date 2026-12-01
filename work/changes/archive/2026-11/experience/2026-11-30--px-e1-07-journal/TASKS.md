# PX-E1-07 | ordered task cards

Read [CHANGE](../../../../open/player-experience-renewal/2026-11-30--px-e1-07-journal/CHANGE.md) first. Shared contract paths are relative to the group; all source paths repository-relative. Only named writes; no broad audit or redesign. Predecessors must be joined before dispatch.

## T01 | Separate history mode, query eligibility and selection

**After:** Change predecessors. **Writes:**
- `apps/web/src/features/play/history.tsx`

**Initial anchors:**
- `apps/web/src/features/play/history.tsx::StoryHistoryView`
- `apps/web/src/shared/api/story-history-query.ts::storyHistoryInfiniteOptions`
- `apps/web/src/shared/api/story-historical-query.ts::storyHistoricalSceneOptions`
- ../READ-AUTHORITY.md §C–D

**Selected edit / algorithm:** Extract `useStoryHistoryCustody(viewerId,storyId)` into history.tsx with opened/selected {id,sequence}/generation/droppedSelection refs and state, explicit setSelection synchronously increments generation on actual change, current predicate checks story/mount and selection generation; no prose/DTO retained. Export StoryHistoryContent with supplied custody and active Journal admission, retain StoryHistoryView wrapper for standalone (calls custody unconditionally); actual parent 09 calls custody once before neutral return and renders content only when root authorized. Existing standalone opened gate preserved. Inactive/root-refused mode invalidates in-flight selection recovery predicate; selection identity remains. On root recovery same-story custody persists; A→B resets. See SURFACES B and READ-AUTHORITY B–D. Enable queries only when active and necessary ancestor eligible; closed Journal issues no hidden reads. Root refusal dominates; history refusal hides all historical reader/fork and offers exact Check; checkpoint refusal hides only checkpoint-derived information/actions, retains authorized selected prose. Use existing observer recoverResource; checkpoint passes exact current CheckpointSelection capture from authorized chronology (id/sequence/generation and current active predicate) to storyHistoricalSceneOptions and recoverResource before GET and at commit, no cache reset as authority. Only definitive complete authorized result excluding selected passage clears selection; partial/error/refusal cannot. Validate checkpoint story id, sequence, selected passage id, schema hash and canRespond:false before deriving any checkpoint content or actions. Neutral Journal paint, no live command/appearance leakage. No history lookup on collection. Existing standalone read/open behavior maintained.

**Focused proof:** Source gate, 07/T03 tests exact actual query and Chamber compatibility.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T02 | Fence fork and preserve standalone handoff

**After:** T01. **Writes:**
- `apps/web/src/features/play/fork-historical-scene.tsx`
- `apps/web/src/features/play/use-fork-historical-scene.ts`

**Initial anchors:**
- `apps/web/src/features/play/fork-historical-scene.tsx::ForkHistoricalScene`
- `apps/web/src/features/play/use-fork-historical-scene.ts::useForkHistoricalScene,historicalForkStoryId`
- `apps/web/src/features/play/history.tsx::StoryHistoryView`
- ../READ-AUTHORITY.md §D

**Selected edit / algorithm:** Use optional handoff explicit/legacy default legacy; actual Journal selects explicit. Mount key exact story/sequence/passage/hash. Synchronous in-flight guard, capture original root/history/checkpoint gate and selected identity, active mode/generation at admission; verify before deterministic UUID computation/transport, after await and before explicit Open. Completion may settle while hidden same still-authorized selection, no navigation except current authorized legacy handoff. Selection generation and mount token prevent A→B→A stale result. Validate returned snapshot.id matches requested forkId. No old selection, unmounted, owner-changed, refused or stale gate result navigates. Renewed success renders explicit Open link prefetch=false; hidden same mount may settle but no forced navigation. Legacy Chamber automatic navigation only on exact current success. Preserve request format and existing operation ID; no new historical mutation or independent hash verification claim. No automatic retry.

**Focused proof:** Source gate, T03 actual deferred ACK tests.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T03 | Exercise real history and fork Query lifetimes

**After:** T02. **Writes:**
- `apps/web/src/features/play/history.test.tsx`
- `apps/web/src/features/play/fork-historical-scene.test.tsx`

**Initial anchors:**
- `apps/web/src/features/play/history.test.tsx::renderHistory`
- `apps/web/src/features/play/fork-historical-scene.test.tsx::scene 37/80 and owner race fixtures`
- `apps/web/src/features/play/history.tsx::StoryHistoryView`
- `apps/web/src/features/play/use-fork-historical-scene.ts::useForkHistoricalScene`

**Selected edit / algorithm:** Extend actual Query/marked response fixtures: unopened and hidden no GET, active paginates exact existing cursors; same story selection persists, partial/error not clear, complete authorized missing clears. History 404 hides selection/fork; checkpoint 404 hides checkpoint-only data; fresh Check only after exact committed GET; wrong sequence/passage/hash invalid, canRespond true rejected; wrong passage same sequence leaves actual gate refused, no fork; A→B→A or mode close while Check in flight cannot restore, then exact current passage Check restores. Root refusal unmounts content but retained custody selection survives; 09 tests actual parent. Ancestor refusal and independent descendant recovery. Delayed ACK after selection A→B, unmount, owner switch or refusal no nav; same active success explicit link, hidden same mount may settle, wrong returned UUID not accepted; same-tick double click one transport. Standalone legacy Chamber path keeps matched automatic navigation. No provider calls.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/play/history.test.tsx src/features/play/fork-historical-scene.test.tsx`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.
