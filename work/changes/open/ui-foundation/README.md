# UI-D01 | E1 construction group

Architecture owner-ratified at `299c5d8e4a9f07a8b16514b6153794a524f3494f`; [owner acceptance](../../../designs/open/ui-foundation/OWNER-ACCEPTANCE.md), [independent review](../../../designs/open/ui-foundation/committee/pass-01.md). Planning observation `main` `0116f8810f07abf1edf560cf96386d4db86a6cf0`. One atomic source outcome; no independent work waves. Proposed target `implementation/ui-foundation`, Change branch `change/ui-d01-01-native-ui`, created only on explicit commission from verified main including accepted design/packet. No direct-main exception or branch creation now. Shared lint/manifest/lock and package inventory custody serialized with MONO/other writers at dispatch and join; no other design's source edits. Local worktree/branch occupancy unknown, verify with existing guard before dispatch.

| Change | Status | Dependencies / proof |
| --- | --- | --- |
| [UI-D01-01](ui-d01-01-native-ui/CHANGE.md) | READY; owner commission pending ([review](ui-d01-01-native-ui/READINESS-REVIEW.md)) | A2/B1 source accepted; G02 refresh B2 standing (currently planner-held), actual custody and dependency graph. G03 source tests, G04 full/pruned build and JIT invalidation/HMR, G05 owned browser qualification; G06 held. |

One coordinator/executor, four serial tasks (shared source graph, manifest and generated outputs; no parallel children). G02 predispatch checks do not authorize a MONO rewrite; if source task-cache compatibility cannot be established at G04, hold integration and return exact evidence to planner/MONO. Separate G05 proof and predecessor native qualifications remain mandatory at their existing acceptance boundaries. Source acceptance is not operational acceptance. No queue selection, construction commission or live operation.
