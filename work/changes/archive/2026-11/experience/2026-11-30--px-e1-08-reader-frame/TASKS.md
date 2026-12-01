# PX-E1-08 | ordered task cards

Read [CHANGE](../../../../open/player-experience-renewal/2026-11-30--px-e1-08-reader-frame/CHANGE.md) first. Shared contract paths are relative to the group; all source paths repository-relative. Only named writes; no broad audit or redesign. Predecessors must be joined before dispatch.

## T01 | Implement measured safe paint resolver

**After:** Change predecessors. **Writes:**
- `apps/web/src/features/play/ui/player-paint.ts`
- `apps/web/src/features/play/ui/player-paint.test.ts`

**Initial anchors:**
- `apps/web/src/features/play/presentation/types.ts::ResolvedPresentation`
- `apps/web/src/features/play/presentation/contrast.ts::contrastRatio,isHexColor,readableInk`
- `apps/web/src/features/play/model/live-presentation.ts::resolveLivePresentation`
- ../SURFACES.md §A

**Selected edit / algorithm:** Implement §A pure function using actual existing types. Keep safe text and focus contrast independently, choose opaque fallback if backdrop not verifiably solid or any boundary fails. Preserve resolved presentation identity and exact choice targets; only paint changes. Use safe pure black/white when existing readableInk misses midgray threshold; test actual ratios, not just string output. Cover null, gradient/media/overlay, muted/ink/focus, filled/quiet/luminous downgrade, no art, copy immutability and matched choice identity. Existing presentation resolver unchanged; no producer or schema changes.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/play/ui/player-paint.test.ts src/features/play/presentation/resolve.test.ts src/features/play/model/live-presentation.test.ts`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T02 | Extend reusable leaves without changing legacy defaults

**After:** T01. **Writes:**
- `apps/web/src/features/play/ui/narrative-flow.tsx`
- `apps/web/src/features/play/ui/narrative-passage.tsx`
- `apps/web/src/features/play/ui/motion-language.test.tsx`

**Initial anchors:**
- `apps/web/src/features/play/ui/narrative-flow.tsx::NarrativeFlow`
- `apps/web/src/features/play/ui/narrative-passage.tsx::NarrativePassage`
- `apps/web/src/features/play/ui/story-frame.tsx::StoryFrame`
- `apps/web/src/features/play/ui/motion-language.test.tsx`

**Selected edit / algorithm:** Add narrowly optional suppressArrival and heading focus props for new frame; defaults preserve legacy motion, content and markup behavior. Explicit new frame owns arrival and heading ref; no double animation. Render actual paragraphs and key existing SceneMedia usage by story/passage + asset id/src where identity changes, preserve media policy. Legacy tests unchanged unless adding focused default/opt-in discriminator. No edit to legacy StoryFrame, shared CSS, or unrelated components.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/play/ui/motion-language.test.tsx`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T03 | Construct player frame and actual fixture

**After:** T02. **Writes:**
- `apps/web/src/features/play/ui/player-story-frame.tsx`
- `apps/web/src/features/play/ui/player-story-frame.css`
- `apps/web/src/features/play/ui/player-story-frame.test.tsx`
- `apps/web/src/stories/player-story-frame.stories.tsx`

**Initial anchors:**
- `apps/web/src/features/play/ui/story-frame.tsx::StoryFrameProps`
- `apps/web/src/features/play/ui/player-paint.ts::resolvePlayerPaint`
- `apps/web/src/features/play/ui/narrative-flow.tsx::NarrativeFlow`
- `apps/web/src/features/play/ui/narrative-passage.tsx::NarrativePassage`
- ../SURFACES.md §B–C

**Selected edit / algorithm:** Implement §B/C, reusing existing semantic choice leaves and safe presentation matchers. Story-keyed hash modes, hidden/inert panels, current prose/choices, details and stage extras, neutral Journal, direct collection, explicit new-passage action. No query/command hooks in frame. Add actual component Storybook fixtures with title `PX/PlayerStoryFrame`, exports `NoDirection`, `PublishedSubset`, `RichV1`, `LongReader` for no directive, publication subset, rich V1 and long-reader cases separately; no synthetic producer as production claim. Tests same passage refresh no cue, distinct passage while Journal latest cue on return, keyboard heading explicit, back/forward no forced focus, hidden actions unavailable, focus fallback only on removed focused choice; long/characterless and preserved semantic choice IDs. Four files one isolated component/fixture unit. Actual composed contrast/browser P2/P5 in 10.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/play/ui/player-story-frame.test.tsx src/features/play/ui/appearance-roundtrip.test.tsx src/features/play/ui/story-frame-presentation.test.tsx`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.
