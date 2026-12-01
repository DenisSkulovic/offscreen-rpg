# PX-E1-04 | ordered task cards

Read [CHANGE](../../../../open/player-experience-renewal/2026-11-30--px-e1-04-creation/CHANGE.md) first. Shared contract paths are relative to the group; all source paths repository-relative. Only named writes; no broad audit or redesign. Predecessors must be joined before dispatch.

## T01 | Synchronous admission and status flight

**After:** Change predecessors. **Writes:**
- `apps/web/src/features/stories/launch/use-story-launch.ts`

**Initial anchors:**
- `apps/web/src/features/stories/launch/use-story-launch.ts::useStoryLaunch,beginLaunch,putLaunch,getLaunchStatus`
- `apps/web/src/shared/api/story-launch-intent-store.ts::readLaunchSlot,reserveLaunchPointer,clearLaunchPointer`
- `packages/story-interface/src/story-launch.ts::storyLaunchStatusSchema,canonicalStoryLaunchRequestJson`
- ../LAUNCH.md §B

**Selected edit / algorithm:** Implement §B state/ref and generation custody, shared custom/preset synchronous admission before digest, one frozen operation/body/hash and exact reservation before sole PUT. Migrate old unsafe storage callers. Exact status ID/hash with legacy hashless exception; one follow-up GET, 404 unresolved; direct legacy 400 fixed explanation, no auto resend/clear. Poll only actual pending/preparing/composing at existing visible 2s; Check for all held/failed/uncertain/unconfirmed; no parallel polls. No auto nav. Export canSubmit, acknowledgeReady, createAnother; only exact ready and current owner/generation/slot permit compare-remove. Avoid stale finally clearing newer flight. Preserve actual supported customization and empty catalogue.

**Focused proof:** Source gate: 04/T03 hook tests, T02 UI consumes exported controller contract.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T02 | Wire actual form, status and scoped creation shell

**After:** T01. **Writes:**
- `apps/web/src/features/stories/launch/story-launch-form.tsx`
- `apps/web/src/features/stories/launch/story-launch-status.tsx`
- `apps/web/src/features/stories/story-launch.css`
- `apps/web/app/(authenticated)/stories/new/page.tsx`

**Initial anchors:**
- `apps/web/src/features/stories/launch/story-launch-form.tsx::StoryLaunchForm`
- `apps/web/src/features/stories/launch/story-launch-status.tsx::StoryLaunchStatus,AttentionNotice`
- `apps/web/app/(authenticated)/stories/new/page.tsx::page`
- `apps/web/src/features/stories/launch/use-story-launch.ts::useStoryLaunch`
- ../LAUNCH.md §B

**Selected edit / algorithm:** Both submit paths use canSubmit, not status inference. Preserve 24000 maxLength and literal prompt, presets only actually supplied, optional worldInvention values. Show checking/locked/unconfirmed accurately, fixed known rejection and explicit Check. Ready uses real Next Link prefetched false and onNavigate synchronous acknowledgement; preventDefault on failed compare-remove. Modifier/new-tab click cannot consume pointer; Create another clears form only after exact acknowledgement. Remove mandatory-character copy in affected creation only. Add .player-creation root with scoped layout, no global CSS/legacy draft changes. Keep OwnerPageBoundary, SessionRefresh, existing route/redirect. Four files atomic UI/route wiring.

**Focused proof:** Source gate until T03; actual browser link behavior 10.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T03 | Exercise real controller and form negatives

**After:** T02. **Writes:**
- `apps/web/src/features/stories/launch/use-story-launch.test.tsx`
- `apps/web/src/features/stories/launch/story-launch-form.test.tsx`

**Initial anchors:**
- `apps/web/src/features/stories/launch/use-story-launch.test.tsx::existing hook/owner fixture`
- `apps/web/src/features/stories/launch/story-launch-form.test.tsx::StoryLaunchForm`
- `apps/web/src/features/stories/launch/use-story-launch.ts::beginLaunch,acknowledgeReady,createAnother`
- ../LAUNCH.md §B

**Selected edit / algorithm:** Update old auto-ready-navigation and 404-clears expectations. Drive actual hook with deferred digest/status, fake clock, StrictMode and exact stored hash from actual request. Check initial unresolved lock, rapid custom/preset click one PUT, failed reserve none, invalid 24001 none, 15000 and 24000 unchanged body, direct 400 then missing GET still locked and retains input, wrong ID/hash ignored, 202/transport ambiguous one GET, no duplicate poll, stale owner/generation, pointer replacement, expiry, ready explicit action only. Assert exact method/body/ID and storage, not merely button state. Form tests verify input length, optional controls, no fake preset, explicit links and Create another. Browser modifier/onNavigate joint proof separate.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/stories/launch/use-story-launch.test.tsx src/features/stories/launch/story-launch-form.test.tsx src/shared/api/story-launch-intent-store.test.ts`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.
