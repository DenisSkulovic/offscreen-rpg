# NEXT-E1-20 | assigned proof

**Standing: source PASS for injected/pure checks (2026-11-30); every native gate NOT RUN.** Construction receipt and proof boundary; no source integration to main from isolated incomplete batch.

Construction only: fixture and proof command compile. ChatGPT/owner perform heavy native gates separately, record exact revisions, receipts and failed/NOT RUN results. No implementation agent independently resets DB, runs Docker/cluster or incurs spend.

Joint acceptance owner: [NEXT-E1-20](../2026-11-29--next-e1-20-joint-qualification/CHANGE.md), ChatGPT/owner. No live resource permission from this packet. Preserve actual output and limitations; stop if assigned check cannot discriminate.

[QUALIFICATION-FIXTURES Q1–Q5](../../../../../designs/archive/nextjs-foundation/implementation-record/QUALIFICATION-FIXTURES.md) is exact procedure: T01/T02 compile only; T03/T04 injected tests only; T05 receipt. Actual G02/G03 require full `pnpm test:focus web-e1` after explicit DB and old artifact permission; G04 artifact build/boot; G05 bound slot; G06/G07 approved native release. All NOT RUN.

## Source receipt (2026-11-30)

Branch `change/next-e1-20-joint-qualification`, base target `b2a47ff60` (15 joined). Commits: T06 gateway cleanup, T07 native probe, T08 admission/restoration, T01 fixture hosts, T02 Q2 fixture, T03 Q3 fixture, T04 Q4 route, plus the long-stream cleanup assertion fix.

Actual checks (APP_RELEASE_SKIP_DOCKER=1, injected fakes only): edge-probe 13/13, edge-transition 55/55, web-e1-qualification 14/14, web-e1-artifact-qualification 10/10, release/test rollout 19/19, binding 2, content 5, credentials 12, install-operation 8, migration 21 (all pass), gateway setup.test 15/15, long-stream.test 9/9. `pnpm --filter @offscreen/api-integration build`: **NOT PASS** — exactly 5 TypeScript errors, identical on the target without 20 (library-batch-read.test.ts:233; stories-core.integration.ts:18,390,394x2: unbuilt `@offscreen/cache/core` and an exactOptionalPropertyTypes error). None in 20's files.

Corrective defects recorded and closed in source: gateway cleanup no longer deletes via manifest/Namespace (T06; long-stream.test.mjs assertion corrected as a scope extension); native loopback probe transport and corrected probe paths (T07); pre-effect route admission, pinned controller/class/listener, bounded convergence, loader-receipt and rollout-evidence API/web proof, cold verified absence, restoration with the original routeDocument (T08); B4 compatibility-receipt consumption (T08 seam + T04 gate). No API compatibility receipt exists or is certified: changed API-only replacement under a serving release-edge web stays unavailable.

| Gate | Status |
| --- | --- |
| G01 joined source | Source-join record only (not a PASS of the native gate): 01–20 joined on the target; receipts archived; this receipt; native-untested |
| G02 native guarded API | NOT RUN (fixture constructed, compile-only; old-root + DB confirmation owed) |
| G03 native browser isolation | NOT RUN (selectors/schema names unverified) |
| G04 artifact and host | NOT RUN (injected tests only; no Docker) |
| G05 dev slot | NOT RUN (operator procedure; blocked by DER-E1-04 fixture failures outside 20) |
| G06 release route-first barrier | NOT RUN (injected tests only) |
| G07 transition and restore | NOT RUN (injected tests only) |

External: the two `dev-slot-startup.test.mjs` failures stem from the `installSlotImageFakes` fixture (fake kind exits zero with no node inventory vs verify-warm-aliases.mjs exact profile nodes); owned by DER-E1-04, production node checks unweakened and the shared fixture not edited. The 16 Docker incident stays recorded; no Docker residue was inspected, pruned or deleted.
