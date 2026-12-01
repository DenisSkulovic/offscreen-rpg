# PX-E1-05 | ordered task cards

Read [CHANGE](../../../../open/player-experience-renewal/2026-11-30--px-e1-05-collection/CHANGE.md) first. Shared contract paths are relative to the group; all source paths repository-relative. Only named writes; no broad audit or redesign. Predecessors must be joined before dispatch.

## T01 | Extract existing list query owners

**After:** Change predecessors. **Writes:**
- `apps/web/src/features/stories/library/live-story-list.tsx`
- `apps/web/src/features/stories/library/draft-list.tsx`
- `apps/web/src/features/stories/library/live-story-list.test.tsx`
- `apps/web/src/features/stories/library/draft-list.test.tsx`

**Initial anchors:**
- `apps/web/src/features/stories/library/live-story-list.tsx::LiveStoryList`
- `apps/web/src/features/stories/library/draft-list.tsx::DraftList`
- `apps/web/src/features/stories/library/live-story-list.test.tsx`
- `apps/web/src/features/stories/library/draft-list.test.tsx`

**Selected edit / algorithm:** Extract useLiveStoryList/useDraftList named hooks using existing useInfiniteQuery options and flattenUniqueById. Return query result, flattened items, guarded loadNext; synchronous per-hook flight ref before fetchNextPage, release on settlement. Existing exported views remain compatibility wrappers calling their own hook only when independently mounted. Preserve UUID before cursor for stories and actual draft cursor; no new data or detail observer. Tests assert deduped rows and rapid explicit pagination one fetch, partial and transient states unchanged. Do not alter shared query contract.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/stories/library/live-story-list.test.tsx src/features/stories/library/draft-list.test.tsx`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T02 | Build Home/My Stories actual-data shell

**After:** T01. **Writes:**
- `apps/web/src/features/stories/library/player-story-library.tsx`
- `apps/web/src/features/stories/library/player-story-library.css`
- `apps/web/src/features/stories/library/player-story-library.test.tsx`

**Initial anchors:**
- `apps/web/src/features/stories/library/live-story-list.tsx::useLiveStoryList`
- `apps/web/src/features/stories/library/draft-list.tsx::useDraftList`
- `apps/web/src/features/stories/library/stories-home-actions.tsx::StoriesHomeActions`
- `apps/web/src/shared/ui/action.tsx::Action`

**Selected edit / algorithm:** Call both hooks once; no wrapper views mounted. Home default, #my-stories collection; native anchor hashchange/popstate subscription via useSyncExternalStore with server Home snapshot, no router pushes for modes. Explicit mode switch focuses heading; back/forward does not force focus. Home complete success + no next page: exactly one story named Continue; >1 or more pages Choose; no stories and complete sole draft resume/create; other drafts choose; both verified empty Begin; pending/error/partial never assert empty. Keep known cached rows with honest recovery. Collection compact actual titles, optional actual Storyteller, no invented status/recency/premise/preview. One Open per row with real id and prefetch=false; distinct drafts. Explicit load next only, focus first new row only after explicit request. New story, account/signout, demo use existing controls. Scoped root CSS narrow/touch, no global changes. Component test actual 0/1/many/partial/failed, hashes, keyboard, one observer each; no detail request.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/stories/library/player-story-library.test.tsx`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T03 | Wire private route and preserve entry contracts

**After:** T02. **Writes:**
- `apps/web/app/(authenticated)/stories/page.tsx`
- `apps/web/src/features/stories/canonical-story-creation.test.ts`
- `apps/web/src/features/platform-entry/platform-entry-journey.test.tsx`

**Initial anchors:**
- `apps/web/app/(authenticated)/stories/page.tsx::page,requireViewer,readNestJson,HydrationBoundary`
- `apps/web/src/features/stories/library/player-story-library.tsx::PlayerStoryLibrary`
- `apps/web/src/features/stories/canonical-story-creation.test.ts`
- `apps/web/src/features/platform-entry/platform-entry-journey.test.tsx`

**Selected edit / algorithm:** Retain requireViewer/authorized parallel SSR list reads, exact hydration keys and OwnerPageBoundary. Replace old composition with new parent once; retain SessionRefresh and supported signout; do not seed unverified detail. Update canonical source-scan to follow actual New story link from new component (preserve draft/preview/redirect and other negatives); adjust entry tests to actual Home and explicit collection, no auto entry. Initial SSR proof distinct from mounted recovery. Do not modify creation route owned by 04.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/stories/canonical-story-creation.test.ts src/features/platform-entry/platform-entry-journey.test.tsx`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.
