# PX-E1-08 | source and write ownership

Inspected main `008f39122f0be8e8f1452cb9727ab26e1698cfd6`; defended source ancestor `202af89fe0efb0678ec48c106405ab8e10bf4ae1`. Frozen normative PHYSICAL §3.1 + 3.3; retained lexical census plus current direct source inspection, no executable affected-file delta between those revisions. New paths are construction targets, not existing exports. Recheck exact affected source at dispatch; no discretionary redesign.

| Task | Source/contract anchors | Exclusive writes |
| --- | --- | --- |
| T01 | `apps/web/src/features/play/presentation/types.ts::ResolvedPresentation`<br>`apps/web/src/features/play/presentation/contrast.ts::contrastRatio,isHexColor,readableInk`<br>`apps/web/src/features/play/model/live-presentation.ts::resolveLivePresentation` | `apps/web/src/features/play/ui/player-paint.ts`<br>`apps/web/src/features/play/ui/player-paint.test.ts` |
| T02 | `apps/web/src/features/play/ui/narrative-flow.tsx::NarrativeFlow`<br>`apps/web/src/features/play/ui/narrative-passage.tsx::NarrativePassage`<br>`apps/web/src/features/play/ui/story-frame.tsx::StoryFrame`<br>`apps/web/src/features/play/ui/motion-language.test.tsx` | `apps/web/src/features/play/ui/narrative-flow.tsx`<br>`apps/web/src/features/play/ui/narrative-passage.tsx`<br>`apps/web/src/features/play/ui/motion-language.test.tsx` |
| T03 | `apps/web/src/features/play/ui/story-frame.tsx::StoryFrameProps`<br>`apps/web/src/features/play/ui/player-paint.ts::resolvePlayerPaint`<br>`apps/web/src/features/play/ui/narrative-flow.tsx::NarrativeFlow`<br>`apps/web/src/features/play/ui/narrative-passage.tsx::NarrativePassage` | `apps/web/src/features/play/ui/player-story-frame.tsx`<br>`apps/web/src/features/play/ui/player-story-frame.css`<br>`apps/web/src/features/play/ui/player-story-frame.test.tsx`<br>`apps/web/src/stories/player-story-frame.stories.tsx` |

Isolated player frame, shared safe paint copy and compatible leaves, fixture-tested without live ownership. Any shared-file drift or accepted seam change returns to planner. No native or provider execution.
