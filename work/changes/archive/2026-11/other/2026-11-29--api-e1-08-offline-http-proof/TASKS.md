# API-E1-08 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Actual installed SDK RPC fixture | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `packages/platform/temporal-runtime/test/client-native.test.mjs` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `packages/platform/temporal-runtime/src/client.ts`; `work/designs/open/api-foundation/PIN-PROBE.md#targeted-follow-up`; `packages/domain/storyteller-developer/src/http-mission.ts`.
Algorithm: Resolve installed @grpc/grpc-js and @temporalio/proto from actual pinned client package using createRequire anchored at its resolved package, not version guessed/new production dependency. Bind disposable grpc-js Server 127.0.0.1 port 0; use pinned protobuf WorkflowService RPC method paths and encode/decode native request/response (getSystemInfo, describeNamespace, startWorkflowExecution, describeWorkflowExecution, getWorkflowExecutionHistory). Start handler count and inject UNAVAILABLE once: exactly one StartWorkflowExecution with dedicated no-retry options, uncertain. History response 1MiB+1 encoded -> rejects with cap; smaller valid succeeds. Held RPC cancelled on scoped AbortSignal/deadline with server cancellation/settled client, parallel scope unaffected. No Temporal connection to real service; close server/client with bounded finally and record resolved transitive version/options. If pinned service definition differs or cannot reproduce actual cap/retries, stop planner evidence, do not choose another protocol/upgrade. Use the compiled 05 RPC scope through a real pinned connection, capture grpc server call.getDeadline() and native client scope deadline with real wall clock tolerance (0..250ms scheduling allowance, never allow a 9s native cap for 9s remaining); test 9000/1800 remaining and expired zero-call with deterministic 05 fixture, actual server cancellation and isolated other scope. Encode native DescribeWorkflowExecutionResponse with workflowExecutionInfo.execution/workflowId/runId, type, taskQueue and enum status; exercise SDK describe projection for running and terminal and mismatch; not merely mocked description. Use actual 04 adapter and scope, API test owns compiled import parity.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Real Nest loopback fixtures | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `apps/api/test/foundation-http.test.mjs` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/api/src/foundation/app.module.ts`; `apps/api/src/foundation/http/transport.ts`; `apps/api/src/foundation/developer-missions/controller.ts`; `apps/api/src/foundation/lifecycle.ts`.
Algorithm: Use actual compiled Nest app, injected no-network mission adapter and ephemeral loopback test port only through test composition (production literal port). Test exact 202/200/error body/no-store, all route/media/query/credential/Unicode/size/encoded path/method/GET body negatives before effect; raw slow socket absolute receive expiry, max socket cap, 2/6 active chains and no queue, lost submit response vs read abort, active drain, app.close actual listener refused, readiness transitions. Assert start count, actual permit and no legacy routes/headers. Static logs contain no supplied secret marker, raw input/SDK details. No production fixture endpoints.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Offline join receipt | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: No source writes beyond bounded local fixes in 01–08 owned paths by respective custodian; new `apps/api/test/foundation-closure.test.mjs`, `apps/agent-worker/src/build-bundle.ts`, `apps/agent-worker/test/bundle.test.mjs` only for pure-profile resource assertion.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/api/package.json`; `packages/domain/storyteller-developer/package.json`; `apps/agent-worker/src/build-bundle.ts::assertBundleResources`; `scripts/repo-tools/module-graph.mjs`.
Algorithm: Before the single consolidated build in PROOF, extend assertBundleResources and fixture to require actual resolved @offscreen/storyteller-developer/profile resource (exact leaf compiled profile), reject any resource under its Node-only client/client-primitives/http-mission paths; preserve all original composition assertions. Check import closure using Node loader resolution trace on actual foundation module graph and pure profile bundle resource list; forbid loaded legacy root/DB/Auth/cache/S3/provider/SDK Worker/Workflow transport in wrong graph. Installed broad manifest closure is measured separately. Compare legacy four-app closure and module-graph errors to same source baseline; no new forbidden runtime edge. Assert actual compiled entry paths. Preserve existing tests (baseline matching failures separately recorded, no blanket waiver). Coordinator records full exact SHA/pin/fixture receipts; fixes only local defects, material discrepancy returns to planner. After all source/bundle assertion edits, run the single consolidated PROOF build and checks, not a build before the edits.
Test: Run exact PROOF commands; required offline checks PASS before image/role integration acceptance.
Negative: Fail on actual import of legacy root, Worker/provider, retry count >1, oversize received, permit leak, failed test or changed existing guarantee.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
