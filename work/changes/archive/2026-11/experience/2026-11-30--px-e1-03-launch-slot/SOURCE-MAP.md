# PX-E1-03 | source and write ownership

Inspected main `008f39122f0be8e8f1452cb9727ab26e1698cfd6`; defended source ancestor `202af89fe0efb0678ec48c106405ab8e10bf4ae1`. Frozen normative PHYSICAL §3.2; retained lexical census plus current direct source inspection, no executable affected-file delta between those revisions. New paths are construction targets, not existing exports. Recheck exact affected source at dispatch; no discretionary redesign.

| Task | Source/contract anchors | Exclusive writes |
| --- | --- | --- |
| T01 | `apps/web/src/shared/api/story-launch-intent-store.ts::launchPointerSchema,readRaw,loadLaunchPointer,saveLaunchPointer,clearLaunchPointer`<br>`packages/story-interface/src/story-launch.ts::canonicalStoryLaunchRequestJson` | `apps/web/src/shared/api/story-launch-intent-store.ts` |
| T02 | `apps/web/src/shared/api/story-launch-intent-store.ts::readLaunchSlot,reserveLaunchPointer,clearLaunchPointer`<br>`apps/web/src/shared/api/story-launch-intent-store.test.ts::existing storage roundtrip/hash/expiry cases` | `apps/web/src/shared/api/story-launch-intent-store.test.ts` |

Fail-closed sessionStorage custody with exact reservation and removal, preserving canonical hash and retention. Any shared-file drift or accepted seam change returns to planner. No native or provider execution.
