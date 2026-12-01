# PX-E1-01 | ordered task cards

Read [CHANGE](../../../../open/player-experience-renewal/2026-11-30--px-e1-01-legacy-guard/CHANGE.md) first. Shared contract paths are relative to the group; all source paths repository-relative. Only named writes; no broad audit or redesign. Predecessors must be joined before dispatch.

## T01 | Share actual opening content and preflight it

**After:** Change predecessors. **Writes:**
- `apps/game-authority/src/launch-put.ts`

**Initial anchors:**
- `apps/game-authority/src/launch-put.ts::openingParagraphs,buildOpeningProposal,createLaunchPutService.putLaunch`
- `packages/story-interface/src/stories.ts::passageContentSchema`
- `packages/story-interface/src/story-launch.ts::storyLaunchRequestSchema`

**Selected edit / algorithm:** Extract openingContent(request) from the exact existing proposal content (version 1, title Opening, paragraphs openingParagraphs(request)); proposal uses it unchanged. Import passageContentSchema from @offscreen/story-interface/stories. After request parse, exact URL/body operation ID validation and assertLaunchOperationOwnerScope, before admitLaunchOperation, safeParse that exact content. On failure throw StoryError('invalid','legacy_opening_prompt_unsupported'). Do not touch admission, GET, document staging, mission, schema, or public parser. Both customized preset and prompt use the same helper; uncustomized preset fallback remains. Preserve all earlier error precedence and existing operation lookup. No new durable state.

**Focused proof:** Source gate: inspect ordering and exact shared schema; 01/T02 actual service proof, 01/T03 transport proof.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T02 | Discriminate durable side effects

**After:** T01. **Writes:**
- `apps/game-authority/test/wr07b-launch-put.integration.test.mjs`

**Initial anchors:**
- `apps/game-authority/test/wr07b-launch-put.integration.test.mjs::withDisposable,insertUser,seedLaunchGrant,countStories`
- `apps/game-authority/src/launch-put.ts::putLaunch`
- `packages/story-engine/src/storyteller/launch-source.ts::stageLaunchPromptLibrary`

**Selected edit / algorithm:** Extend actual service fixture, not a mock of the guard. Use new IDs/owned disposable account and isolated LocalDocumentStore. Test 6000 prompt accepted with valid grant; 6001, 15000, 24000 prompt and customized preset rejected with exact code/reason. For rejected attempts snapshot owned story/launch/mission/reservation/publication row counts and local store objects before/after, assert equality; prior admitted operation status via GET remains unchanged, fresh rejected ID absent. Existing owner/conflict/URL precedence and uncustomized preset fallback retained. 24001 fails input parsing before guard. Existing provisioning skip/NOT-RUN cannot count as PASS. Do not add schema or grant behavior.

**Focused proof:** Author test only unless disposable execution separately authorized; owner 10 runs `pnpm --filter @offscreen/game-authority build`, then `node --test apps/game-authority/test/wr07b-launch-put.integration.test.mjs` with existing fixture prerequisites. Record actual NOT RUN if no DB.

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.

## T03 | Verify exact error crosses real route boundary

**After:** T02. **Writes:**
- `apps/api/test/game-authority-seam.test.mjs`
- `apps/api/test/game-authority-client.test.mjs`

**Initial anchors:**
- `apps/api/test/game-authority-seam.test.mjs::startGameAuthorityServer,receiptSeam`
- `apps/api/test/game-authority-client.test.mjs::withFetch`
- `apps/api/src/modules/stories/game-authority-client.ts::callGameAuthority`
- `apps/api/src/modules/stories/story-http-context.ts::runStoryLaunchRequest`
- `apps/game-authority/src/server.ts::StoryError mapping`

**Selected edit / algorithm:** Extend existing controller/remote/internal server fixture to throw the actual fixed StoryError from the owned launch seam; assert internal HTTP 400 and controller HttpException status/body code invalid/reason legacy_opening_prompt_unsupported and no remapping to not-admitted 403. Do not assert a public marker in this direct controller/private-server seam. Actual marked public HTTP proof is explicitly owned by 10/T01 JOINT-PROOF A (including same-owner marker, valid 24000, parser 24001, owner/URL precedence and unchanged GET); 01 source join requires these direct seam checks and authored service proof, actual disposable/public execution remains the final joint gate. 04 may construct after 01/03 source joins; no main promotion before actual proof. Exercise valid public 24000 body reaches seam, 24001 rejected before seam (existing conflict mapping may be 409), mismatched URL identity unchanged. Assert old GET/other errors untouched; service SQL proof is T02, do not claim seam mock establishes durability. No application edits outside T01.

**Focused proof:** Build existing game-authority and api packages, then `node --test apps/api/test/game-authority-seam.test.mjs apps/api/test/game-authority-client.test.mjs` (provider-free loopback fixture).

**Stop:** Any material source/contract drift, failed discriminator or new authority requirement: stop and return exact evidence to planner. **Receipt:** exact changed paths, invariant/result, test command and actual outcome or NOT RUN, remaining blocker; no additional research or broad review.
