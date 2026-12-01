# PX-E1-03 | ordered task cards

Read [CHANGE](../../../../open/player-experience-renewal/2026-11-30--px-e1-03-launch-slot/CHANGE.md) first. Shared contract paths are relative to the group; all source paths repository-relative. Only named writes; no broad audit or redesign. Predecessors must be joined before dispatch.

## T01 | Implement explicit read/reserve/compare-remove

**After:** Change predecessors. **Writes:**
- `apps/web/src/shared/api/story-launch-intent-store.ts`

**Initial anchors:**
- `apps/web/src/shared/api/story-launch-intent-store.ts::launchPointerSchema,readRaw,loadLaunchPointer,saveLaunchPointer,clearLaunchPointer`
- `packages/story-interface/src/story-launch.ts::canonicalStoryLaunchRequestJson`
- ../LAUNCH.md §A

**Selected edit / algorithm:** Implement §A: discriminated read, raw/decoded exact compare-remove, synchronous conditional reservation, verified readback, storage access failures distinct from absence, optional legacy hash. Never clear because request digest differs. Keep original TTL and key, no prompt or new persistence. Preserve parse/hash API; old controller-facing load/save may remain temporarily only as compatibility wrappers until 04 migration, do not use unsafe unconditional write in renewed controller. Existing wrapper compatibility cannot grant authority to a new launch in production; 03 remains on implementation branch. No browser cross-tab claim.

**Focused proof:** Source-only gate until T02; inspect storage transitions and no format change.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T02 | Prove storage outcomes and refusal paths

**After:** T01. **Writes:**
- `apps/web/src/shared/api/story-launch-intent-store.test.ts`

**Initial anchors:**
- `apps/web/src/shared/api/story-launch-intent-store.ts::readLaunchSlot,reserveLaunchPointer,clearLaunchPointer`
- `apps/web/src/shared/api/story-launch-intent-store.test.ts::existing storage roundtrip/hash/expiry cases`
- ../LAUNCH.md §A

**Selected edit / algorithm:** Use existing sessionStorage/owner fixtures and fake time. Distinguish absent, valid, expired, malformed JSON, schema invalid, viewer mismatch, read/set/remove/readback exception. Assert occupied valid slot cannot be replaced even with differing digest; same identity clears only exact pointer, replaced slot preserved, failed readback cannot authorize send; expired/invalid compare-remove requires reread absence. Hashless legacy retained, 24000 characters hash unchanged. No prompt stored; stale capture cannot reserve or clear. Update old digest-mismatch-clears expectation to retained pointer. No local time or browser mock claims beyond test.

**Focused proof:** From repository root: `pnpm --filter @offscreen/web exec vitest run src/shared/api/story-launch-intent-store.test.ts`.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.
