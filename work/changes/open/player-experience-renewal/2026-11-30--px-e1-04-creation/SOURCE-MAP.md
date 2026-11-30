# PX-E1-04 | source and write ownership

Inspected main `008f39122f0be8e8f1452cb9727ab26e1698cfd6`; defended source ancestor `202af89fe0efb0678ec48c106405ab8e10bf4ae1`. Frozen normative PHYSICAL §3.2; retained lexical census plus current direct source inspection, no executable affected-file delta between those revisions. New paths are construction targets, not existing exports. Recheck exact affected source at dispatch; no discretionary redesign.

| Task | Source/contract anchors | Exclusive writes |
| --- | --- | --- |
| T01 | `apps/web/src/features/stories/launch/use-story-launch.ts::useStoryLaunch,beginLaunch,putLaunch,getLaunchStatus`<br>`apps/web/src/shared/api/story-launch-intent-store.ts::readLaunchSlot,reserveLaunchPointer,clearLaunchPointer`<br>`packages/story-interface/src/story-launch.ts::storyLaunchStatusSchema,canonicalStoryLaunchRequestJson` | `apps/web/src/features/stories/launch/use-story-launch.ts` |
| T02 | `apps/web/src/features/stories/launch/story-launch-form.tsx::StoryLaunchForm`<br>`apps/web/src/features/stories/launch/story-launch-status.tsx::StoryLaunchStatus,AttentionNotice`<br>`apps/web/app/(authenticated)/stories/new/page.tsx::page`<br>`apps/web/src/features/stories/launch/use-story-launch.ts::useStoryLaunch` | `apps/web/src/features/stories/launch/story-launch-form.tsx`<br>`apps/web/src/features/stories/launch/story-launch-status.tsx`<br>`apps/web/src/features/stories/story-launch.css`<br>`apps/web/app/(authenticated)/stories/new/page.tsx` |
| T03 | `apps/web/src/features/stories/launch/use-story-launch.test.tsx::existing hook/owner fixture`<br>`apps/web/src/features/stories/launch/story-launch-form.test.tsx::StoryLaunchForm`<br>`apps/web/src/features/stories/launch/use-story-launch.ts::beginLaunch,acknowledgeReady,createAnother` | `apps/web/src/features/stories/launch/use-story-launch.test.tsx`<br>`apps/web/src/features/stories/launch/story-launch-form.test.tsx` |

Creation sends one frozen intent, checks exact receipts, retains ambiguous pointer and navigates only on deliberate ready handoff. Any shared-file drift or accepted seam change returns to planner. No native or provider execution.
