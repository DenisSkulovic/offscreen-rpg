# PX-E1-01 | source and write ownership

Inspected main `008f39122f0be8e8f1452cb9727ab26e1698cfd6`; defended source ancestor `202af89fe0efb0678ec48c106405ab8e10bf4ae1`. Frozen normative PHYSICAL §3.2; retained lexical census plus current direct source inspection, no executable affected-file delta between those revisions. New paths are construction targets, not existing exports. Recheck exact affected source at dispatch; no discretionary redesign.

| Task | Source/contract anchors | Exclusive writes |
| --- | --- | --- |
| T01 | `apps/game-authority/src/launch-put.ts::openingParagraphs,buildOpeningProposal,createLaunchPutService.putLaunch`<br>`packages/story-interface/src/stories.ts::passageContentSchema`<br>`packages/story-interface/src/story-launch.ts::storyLaunchRequestSchema` | `apps/game-authority/src/launch-put.ts` |
| T02 | `apps/game-authority/test/wr07b-launch-put.integration.test.mjs::withDisposable,insertUser,seedLaunchGrant,countStories`<br>`apps/game-authority/src/launch-put.ts::putLaunch`<br>`packages/story-engine/src/storyteller/launch-source.ts::stageLaunchPromptLibrary` | `apps/game-authority/test/wr07b-launch-put.integration.test.mjs` |
| T03 | `apps/api/test/game-authority-seam.test.mjs::startGameAuthorityServer,receiptSeam`<br>`apps/api/test/game-authority-client.test.mjs::withFetch`<br>`apps/api/src/modules/stories/game-authority-client.ts::callGameAuthority`<br>`apps/api/src/modules/stories/story-http-context.ts::runStoryLaunchRequest`<br>`apps/game-authority/src/server.ts::StoryError mapping` | `apps/api/test/game-authority-seam.test.mjs`<br>`apps/api/test/game-authority-client.test.mjs` |

Actual legacy service refuses unsupported one-paragraph content before any durable effect; unchanged public input and existing GET. Any shared-file drift or accepted seam change returns to planner. No native or provider execution.
