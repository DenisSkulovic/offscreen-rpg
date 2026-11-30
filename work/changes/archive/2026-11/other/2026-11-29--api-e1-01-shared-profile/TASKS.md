# API-E1-01 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Create canonical pure leaf | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `packages/domain/storyteller-developer/package.json`, `tsconfig.json`, `src/profile.ts`, `README.md` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/agent-worker/src/workloads/storyteller/profile.ts` entire; `packages/platform/temporal-runtime/tsconfig.json`; `packages/ai/agent-core/package.json` root export.
Algorithm: Copy profile source verbatim, including type-only Agent Core import and existing Unicode behavior (HTTP layer adds Unicode rejection; do not tighten Workflow profile). New private ESM @offscreen/storyteller-developer 0.0.0, build tsc, typecheck tsc --noEmit, test node --test test/*.test.mjs, config extends @offscreen/config/typescript/base, NodeNext, src -> dist declarations; ./profile and ./client explicit types/default subpaths, no root export. Dependencies @offscreen/agent-core workspace:*, @temporalio/client/common/proto exactly 1.24.0 (client export delivered 03–04); dev config workspace:*, Node types 22.20.3, TS 5.9.3. README records selected scope and NOT RUN.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Rewire consumers and one lockfile transaction | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `apps/agent-worker/src/workloads/storyteller/profile.ts`, `apps/agent-worker/package.json`, `apps/api/package.json`, `pnpm-lock.yaml`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/agent-worker/package.json`; `apps/api/package.json`; `pnpm-workspace.yaml`; `apps/agent-worker/src/build-bundle.ts::assertLockfileComposition`.
Algorithm: Replace Worker profile with export * from @offscreen/storyteller-developer/profile; add leaf dependency to Worker and API, @offscreen/temporal-runtime workspace:* and direct express 5.2.1 to API; keep all existing entries/exports/scripts, no direct SDK Worker/provider deps in API. Only coordinator updates lock once using `pnpm install --lockfile-only --offline --ignore-scripts` in isolated worktree (no network; if store unavailable stop and give exact missing pin). Inspect lock diff: importer/link and already pinned package resolution only; no transitive upgrade, no override or peer-instance drift. Shared lockfile writer exclusive with NEXT and any other dependency task. Linking/build deferred to 08; do not install native extras or run package builds per child.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Diff must show no old pin/override/export/entrypoint changes; profile remains one source and no Node import. 08 proves actual bundle and dependency closure.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
