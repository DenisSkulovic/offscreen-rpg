# PX-E1-09 | source and write ownership

Inspected main `008f39122f0be8e8f1452cb9727ab26e1698cfd6`; defended source ancestor `202af89fe0efb0678ec48c106405ab8e10bf4ae1`. Frozen normative PHYSICAL §3.1 + 3.3 + 3.4; retained lexical census plus current direct source inspection, no executable affected-file delta between those revisions. New paths are construction targets, not existing exports. Recheck exact affected source at dispatch; no discretionary redesign.

| Task | Source/contract anchors | Exclusive writes |
| --- | --- | --- |
| T01 | `apps/web/src/features/play/view.tsx::PlayScene,playStageExtras,playFrameDetails`<br>`apps/web/src/features/play/api/use-campaign-command.ts::useCampaignCommand`<br>`apps/web/src/features/play/ui/campaign-play.tsx::CampaignPlayContent,CampaignCommandFeedback`<br>`apps/web/src/features/play/ui/player-story-frame.tsx::PlayerStoryFrame` | `apps/web/src/features/play/view.tsx` |
| T02 | `apps/web/app/(authenticated)/play/[id]/page.tsx::page,PlayQueryBoundary,OwnerPageBoundary`<br>`apps/web/src/features/play/view.tsx::PlayScene`<br>`apps/web/app/(authenticated)/play/[id]/error.tsx::RouteErrorRecovery` | `apps/web/app/(authenticated)/play/[id]/page.tsx` |
| T03 | `apps/web/src/features/play/view.tsx::PlayScene`<br>`apps/web/src/features/play/view.test.tsx::existing actual parent fixtures`<br>`apps/web/src/features/play/play-initial-recovery.test.tsx`<br>`apps/web/src/features/play/use-story-live-updates.test.tsx`<br>`apps/web/src/features/play/resolution-double-submit.test.tsx::actual PlayScene render and composer mocks` | `apps/web/src/features/play/view.test.tsx`<br>`apps/web/src/features/play/play-initial-recovery.test.tsx`<br>`apps/web/src/features/play/use-story-live-updates.test.tsx`<br>`apps/web/src/features/play/resolution-double-submit.test.tsx` |

Actual authenticated PlayScene integrates all resource and command fences, reader and journal; story identity owns lifetimes. Any shared-file drift or accepted seam change returns to planner. No native or provider execution.
