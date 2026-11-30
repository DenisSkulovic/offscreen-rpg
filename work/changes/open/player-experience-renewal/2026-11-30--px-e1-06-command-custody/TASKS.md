# PX-E1-06 | ordered task cards

Read [CHANGE](CHANGE.md) first. Shared contract paths are relative to the group; all source paths repository-relative. Only named writes; no broad audit or redesign. Predecessors must be joined before dispatch.

## T01 | Fence resolution submit, retry and settlement

**After:** Change predecessors. **Writes:**
- `apps/web/src/features/play/use-resolution-command.ts`
- `apps/web/src/features/play/use-resolution-resource-gate.test.tsx`

**Initial anchors:**
- `apps/web/src/features/play/use-resolution-command.ts::useResolutionCommand,Attempt,submitChoice,retryFrozen,clearAfterSettlement`
- `apps/web/src/shared/api/story-snapshot-query.ts::readPlayStorySnapshot`
- `apps/web/src/shared/api/story-snapshot-write.ts::writeStorySnapshot`
- `apps/web/src/features/play/resolution-double-submit.test.tsx`
- ../READ-AUTHORITY.md §D

**Selected edit / algorithm:** Carry exact original render root gate token with Attempt, check at invocation, after digest before durable intent store/PUT, immediately before actual guarded transport and after await before any effect. Replace conflict/recovery raw snapshot GET with readPlayStorySnapshot preserving source marker and epoch. Never clear from refused/stale snapshot; retain immutable operation/body/digest on ambiguity. Independent valid terminal receipt may settle, but stale higher-version PUT or stale receipt callback cannot write narrative or navigate. Fresh explicit retry captures current gate only when recovered; no reusing old closure, no automatic retry. Keep existing synchronous pre-digest lock, status mapping, owner checks. Tests using actual hook/deferred transport: captured click before 404, refusal during digest, no store or PUT, late success after refusal, recovery then old retry, current explicit retry same body/ID, genuine independent receipt. Do not weaken existing double-submit tests.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/play/use-resolution-resource-gate.test.tsx src/features/play/resolution-double-submit.test.tsx`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T02 | Fence control commands and embedded preset admission

**After:** T01. **Writes:**
- `apps/web/src/features/play/use-control-command.ts`
- `apps/web/src/features/play/use-preset-save.ts`
- `apps/web/src/features/play/campaign-settings.tsx`
- `apps/web/src/features/play/campaign-settings.test.tsx`

**Initial anchors:**
- `apps/web/src/features/play/use-control-command.ts::useControlCommand,retryFrozen`
- `apps/web/src/features/play/use-preset-save.ts::usePresetSave`
- `apps/web/src/features/play/campaign-settings.tsx::CampaignSettingsEditor`
- `apps/web/src/features/play/campaign-settings.test.tsx`
- ../READ-AUTHORITY.md §D

**Selected edit / algorithm:** Apply root token to control submit/retry and response/settlement; raw conflict GET replaced by exact guarded read with source marker. Preserve frozen id/body and known receipt, reject late or stale closure before actual transport. Embedded settings passes verified viewer/story to campaign command and optional root token to usePresetSave; check captured token at save/retry and mutationFn, before completion side effects. Standalone account preset remains owner scoped and unchanged. Settings owner remains independent, no global lock; no pending save invented. Tests actual hook/settings with marked response and deferred completion, refusal during click/await, no duplicate attempt, independent account behavior. Four files for one settings/control boundary; split test-only if needed without widening scope.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/play/campaign-settings.test.tsx`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T03 | Keep one campaign attempt across offer changes

**After:** T02. **Writes:**
- `apps/web/src/features/play/api/use-campaign-command.ts`
- `apps/web/src/features/play/api/use-campaign-command.test.tsx`

**Initial anchors:**
- `apps/web/src/features/play/api/use-campaign-command.ts::useCampaignCommand,FrozenCampaignEnvelope`
- `apps/web/src/shared/api/story-snapshot-query.ts::readPlayStorySnapshot`
- `apps/web/src/features/play/campaign-settings.tsx::CampaignSettingsEditor`
- ../READ-AUTHORITY.md §D

**Selected edit / algorithm:** Add verified viewer/root token input for real Play and settings; optional compatibility only for inert fixture consumers, never omit gate at real route. Keep route whitelist and original URL/body/operation identity. Acquire synchronous per-attempt ref before actual mutation dispatch, retain through async success/error/settled processing, release only matching attempt. Same-tick retry cannot double dispatch. Capture current gate for deliberate retry only after recovery; stale closure refused. Raw conflict GET via exact guarded reader; check owner/token/attempt after awaits; preserve response source, no stale write/clear. Test real hook with deferred transport and double retry before render, refusal/owner change while in flight, newer attempt not cleared by old finally, successful explicit retry frozen identity. Do not change server commands or settings semantics.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/play/api/use-campaign-command.test.tsx`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T04 | Extract offer-only presentation and persistent feedback

**After:** T03. **Writes:**
- `apps/web/src/features/play/ui/campaign-play.tsx`
- `apps/web/src/features/play/ui/campaign-offer.tsx`
- `apps/web/src/features/play/model/use-offer-path.ts`
- `apps/web/src/features/play/ui/campaign-play.test.tsx`

**Initial anchors:**
- `apps/web/src/features/play/ui/campaign-play.tsx::CampaignPlay`
- `apps/web/src/features/play/ui/campaign-offer.tsx::CampaignOfferPanel`
- `apps/web/src/features/play/model/use-offer-path.ts::useOfferPath`
- `apps/web/src/features/play/ui/campaign-play.test.tsx`

**Selected edit / algorithm:** Extract named CampaignPlayContent({story,campaign,command,presentation}) and CampaignCommandFeedback({command}) so real parent supplies persistent command owner; keep existing exported wrapper for inert fixtures with its own owner. Feedback remains visible if campaign/offer absent; actual parent wiring 09. Key only offer panel by actual offer id; reset selected path synchronously via remount when offer changes, not command hook; no mandatory character copy. Pass safe presentation from parent, exact matched choice identity. Tests assert offer-local reset, persistent feedback and frozen retry; preserve old standalone fixture behavior. Do not edit actual PlayScene or its parent tests (09 owns them).

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/features/play/ui/campaign-play.test.tsx src/features/play/model/use-offer-path.test.tsx src/features/play/ui/campaign-offer-presentation.test.tsx`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.
