# PX-E1-09 | ordered task cards

Read [CHANGE](../../../../open/player-experience-renewal/2026-11-30--px-e1-09-play-composition/CHANGE.md) first. Shared contract paths are relative to the group; all source paths repository-relative. Only named writes; no broad audit or redesign. Predecessors must be joined before dispatch.

## T01 | Hoist actual command owners and root gate

**After:** Change predecessors. **Writes:**
- `apps/web/src/features/play/view.tsx`

**Initial anchors:**
- `apps/web/src/features/play/view.tsx::PlayScene,playStageExtras,playFrameDetails`
- `apps/web/src/features/play/api/use-campaign-command.ts::useCampaignCommand`
- `apps/web/src/features/play/ui/campaign-play.tsx::CampaignPlayContent,CampaignCommandFeedback`
- `apps/web/src/features/play/ui/player-story-frame.tsx::PlayerStoryFrame`
- ../READ-AUTHORITY.md §D

**Selected edit / algorithm:** Keep real PlayScene sole orchestration owner. Call campaign hook once per verified story unconditionally with existing owner and root gate; remove offer-id key from command owner, key offer-only content via 06. Implement SURFACES B exact lifetime: parent calls useResolutionCommand, useControlCommand, activity useCampaignCommand, useCampaignSettingsCustody, useResolutionRecovery and useStoryHistoryCustody unconditionally before neutral return; actual parent renders CampaignSettingsContent, ResolutionRecoveryContent and StoryHistoryContent with supplied custody, never duplicate wrappers. Use story-local mode generation and captured admission predicates per SURFACES B and READ-AUTHORITY D. Root refusal returns only neutral Check with exact recoverResource/refetch (no story data, no hidden settings/Journal DOM or queries); keep all controllers and selection metadata mounted. Remove blind clearAfterSettlement; call checkReceiptAfterSnapshot for distinct authorized observation and one after committed Check as D2, explicit read-only receipt Check and same-ID retry affordance even if legacy offer disappears. Preserve original completion source through W03; no late refused write/clear. Restore authorized view only after commit; descendant Check separate. Actual frame takes safe paint resolved once, same copy to campaign and legacy matchers; feedback independent of offer presence. Existing story title actual source or neutral story label, not inferred Storyteller/character. Journal render callback active prop + parent-supplied custody, exact selection capture; no new query family. Keep already admitted work settling without navigation. No new command or identity contract.

**Focused proof:** Source gate until T03 actual parent tests; T02 route integration.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T02 | Wire exact story-keyed route lifetime

**After:** T01. **Writes:**
- `apps/web/app/(authenticated)/play/[id]/page.tsx`

**Initial anchors:**
- `apps/web/app/(authenticated)/play/[id]/page.tsx::page,PlayQueryBoundary,OwnerPageBoundary`
- `apps/web/src/features/play/view.tsx::PlayScene`
- `apps/web/app/(authenticated)/play/[id]/error.tsx::RouteErrorRecovery`

**Selected edit / algorithm:** Keep verified UUID, requireViewer, authorized SSR snapshot read, owner boundary, hydration and PlayQueryBoundary. Key PlayScene by actual story id, not offer/passage/mode. Same story refetch preserves command and Journal identity; A→B must not inherit state. No changes to route-level error boundary unless actual A error→B discriminator fails; return exact failure to planner rather than guessing Next lifetime. Do not touch public demo, Chamber, admin or auth routes. Existing no-store/owner fences unchanged.

**Focused proof:** Source gate; actual route A-error→B proof 10, parent T03.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T03 | Prove actual parent command and reader integration

**After:** T02. **Writes:**
- `apps/web/src/features/play/view.test.tsx`
- `apps/web/src/features/play/play-initial-recovery.test.tsx`
- `apps/web/src/features/play/use-story-live-updates.test.tsx`
- `apps/web/src/features/play/resolution-double-submit.test.tsx`

**Initial anchors:**
- `apps/web/src/features/play/view.tsx::PlayScene`
- `apps/web/src/features/play/view.test.tsx::existing actual parent fixtures`
- `apps/web/src/features/play/play-initial-recovery.test.tsx`
- `apps/web/src/features/play/use-story-live-updates.test.tsx`
- `apps/web/src/features/play/resolution-double-submit.test.tsx::actual PlayScene render and composer mocks`

**Selected edit / algorithm:** Exercise actual parent and real Query/owner/transport seams (do not mock away gates). Adapt old StoryFrame/CampaignPlay/history/settings/recovery mocks in named parent tests to new exports (including resolution-double-submit; only 09 writes it), preserve original hook/real parent double-submit assertions; at least actual parent lifetime regression uses real campaign/setting/preset/history hooks and content, not fake composer. Snapshot cached→404 hides all current/historical content and controls including settings; stale captured callback no PUT; late higher-viewVersion cannot restore; Check exact new GET commits then shows; old token still refused. Verify same-story offer A→B preserves unresolved command and exact retry, no offer retains feedback, same-tick retry one transport. Freeze separate settings and preset requests and selected historical passage in actual parent, root 404 unmounts private panels (no refused DOM/GET/admission), release late response (no stale clear/write), exact committed root Check then independent history/checkpoint Checks preserve selection and same-ID retry custody. Terminal matching receipt concurrent with refused snapshot settles only pointer; wrong receipt and cached absent resolution cannot clear. Actual mode hidden no action/GET; stale captured Now click after mode away/back refused; same story selection survives, new passage cue latest only, story A→B resets, old completion cannot navigate or affect B. Preserve existing initial recovery, owner denial/changed, SSE hint no fictional state, ordinary transient semantics. No broad test rewrites or lowered assertions.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/play/view.test.tsx src/features/play/play-initial-recovery.test.tsx src/features/play/use-story-live-updates.test.tsx src/features/play/resolution-double-submit.test.tsx`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.
