# D6-E1-13 | source and dependency map

Inspected main `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Actual source observations and pinned dependencies: [shared source map](../../../../open/durable-story-execution/SOURCE-MAP.md). Ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. New files named below are planned, not asserted present at baseline. Dependencies: D6-E1-11, D6-E1-12, D6-E1-05; verify joined source before dispatch. No direct source dependency on real D04/D02/D05/D03.

| Role | Path / selected ownership |
|---|---|
| New/changed source | `apps/agent-worker/src/workloads/narrative/workflow.ts`; `apps/agent-worker/src/workloads/narrative/activity-contract.ts`; `apps/agent-worker/src/workloads/narrative/activities.ts`; `apps/agent-worker/src/workloads/narrative/profile.ts`; `apps/agent-worker/src/workloads/narrative/build-bundle.ts`; `apps/agent-worker/package.json`; `apps/agent-worker/test/story-execution-bundle.test.mjs` |
| Applicable actual or predecessor anchors | CONTRACT §4 Workflow sequence; RECOVERY §2 gate retry; CONSTRUCTION §3 activities ABI; apps/agent-worker/src/workloads/storyteller/workflow.ts (structural precedent); CONSTRUCTION §3 NativeOrigin and activity ABI; CONTRACT §3–4 actual provenance; apps/agent-worker/src/workloads/storyteller/profile.ts (structural precedent); packages/platform/temporal-runtime/src/host.ts::TemporalHost; apps/agent-worker/src/build-bundle.ts::locatePackage,assertBundleResources,assertLockfileComposition; apps/agent-worker/package.json; CONSTRUCTION §5 artifact paragraph; QUALIFICATION §1 compiled artifact; SDK common/failure.ts v1.24.0 blob 96111990; worker/workflow/bundler.ts b82f3db4; CONSTRUCTION §7.2 fixed artifacts. |
| Shared writer/compatibility | Narrative workload and separate artifact, app manifest script only; default build and synthetic profile untouched. |
| Outcome | Fixed native Workflow and actual Activity adapters with distinct local bundle. |

Source and downstream proof are distinct: Compiled actual package/bundle and focused offline tests; native context, artifact identity and replacement A6/A7 at 16; no default activation. Preserve exact accepted contract and existing legacy/synthetic paths. No arbitrary search, migration reset or native mutation in source construction. Refer to TASKS for bounded edit and negative.
