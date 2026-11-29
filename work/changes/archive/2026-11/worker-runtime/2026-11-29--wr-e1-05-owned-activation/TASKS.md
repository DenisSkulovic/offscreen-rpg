# WR-E1-05 | task queue

Base SHA: `38b4a2da9d0a47f8569a687c596c25f5e05bb1d1`; recheck target before dispatch. Change state: READY (dependency-gated), not commissioned; selected task: none. Contract: [application](../../../../../../docs/technical/platform/agent-worker.md), [group](../../../../../designs/archive/worker-runtime/implementation-record/README.md). Shared path lock: parent; serial T01–T06; separate worktrees for parallel Changes.

## T01 | Durable optional ownership record | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: 03/04 joined

May write: `tools/dev-environments/src/domain/dev-worktree-registry.mjs`, `src/domain/dev-agent-worker.mjs` (new), `test/dev-worktree-registry-v2.test.mjs`, `test/dev-agent-worker.test.mjs`

Must not write: legacy registry migration/port allocation/foreign records

Read: registry validateRegistryV2/assertCommonOwnerFields/assertUnattachedReservation/withRegistryLock/readExistingRegistryV2/writeRegistry; [EXECUTION §1](EXECUTION.md#1-durable-ownership)

Algorithm: Implement strict optional record and frozen binding per §1, absent allowed only never opted-in after inventory check. V2 attached slots only. Under caller-held slot lock, registry compare-and-write with current complete record and expected predecessor, update selected slot only; write persisted pending before possible create, exact acknowledgment after. Never write stale full snapshot or clear unknown pending. Tests pure transitions + temp registry, reject malformed/foreign or unbound records.

Test: focused registry/optional test

Negative: v1 opt-in, unattached, stale UID/attempt, pending ambiguity, equal configId but differing targetDigest in bound receipt, cross-slot update preservation

Stop: owner registry source changes semantics

Receipt: schema/transition fixture receipt

## T02 | Opt-in CLI and admitted selection | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T01

May write: `tools/dev-environments/src/domain/dev-environment-session.mjs` parser/read/write validation only, `src/cli/dev-tilt.mjs`, `test/dev-v2-cli-startup.test.mjs`

Must not write: park implementation until T05; v1 behavior except refuse optional

Read: parseDevCliArgs/resolveDevEnvironmentSelection/readEnvironmentSession; CLI dispatch; [EXECUTION §2](EXECUTION.md#2-selection-and-capacity)

Algorithm: Accept `--agent-worker` only up/new in v2, optional `--agent-worker-replicas 2` and `--agent-worker-memory fallback` only with opt-in and explicit qualification/operator admission (no default elevated values). Reject duplicates, wrong commands/options, absent/v1, no migration. Forward selection to runDevTiltLaunch; status/stop consume retained selection not flag. Add `agent-submit`, `agent-reconcile`, `agent-get` subcommands with exact args and existing --instance selection, implement actual execution dispatch T06; never pass user text on argv. Validate optional session selected binding matches durable record; never infer from env. No public up path calls optional before T03–06 joined.

Test: parser/session fixtures

Negative: v1/non-up opt-in, invalid count/profile, no optional flags on status/stop, duplicate or cross-slot selection

Stop: CLI existing command semantics changed

Receipt: parser and propagation tests

## T03 | Admission, create and startup custody | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T01/T02

May write: `tools/dev-environments/src/application/dev-slot-startup.mjs`, `src/rendering/dev-slot-project.mjs`, `src/rendering/dev-slot-app-graph.mjs` inventory validation/ownership, `test/{dev-slot-startup,dev-slot-project,dev-slot-app-graph}.test.mjs`; `infra/platform/temporal/namespaces.mjs` (additive read-only strict observer only), `infra/platform/temporal/tests/namespaces.test.mjs`

Must not write: generic tenant provisioning or chart/agent artifact source; no foreign adoption

Read: reconcileDevSlot temporal/project/images/apply order; projectDevSlot, applyOwnedSlotWorkloads; `infra/platform/temporal/namespaces.mjs::namespaceCommand/parseTemporalDescribe`; [EXECUTION §2–3](EXECUTION.md#2-selection-and-capacity)

Algorithm: Implement additive `observeRegisteredDevNamespace` in the existing platform namespace owner exactly per EXECUTION §3. Propagate actual ensureDevTemporalTenant namespace/id; invoke strict observer on optional path after ordinary ensure and refresh before optional create and active Tilt handoff. Require verified namespace UID and exact registered name/ID/retention; refuse before optional mutations/handoff on missing or nonregistered state. No changes to ordinary ensure/parse semantics or DE strict qualification creation. Existing graph projection initially original six, optional only after image receipt and exact intent. Capacity preflight before build/activation. Persist prepare-pending reservation before image build and create-pending before create, per §1–3; create optional zero separately with kubectl create -o json, validate returned UID, reread exact same UID then persist ack before handing active binding to Tilt. Verify exact prior retained UID/identity and zero before reuse, no adoption/retry on ambiguous create; preserve known legacy behavior and classify optional separately. Apply legacy docs as before; never include optional in bulk create or mutate active Pod template. Default after retained optional validates zero/UID, does not apply it.

Test: focused graph/startup/project tests

Negative: foreign same-name, missing/replaced UID, create timeout/malformed result, namespace ID drift, matching ID/name/retention with missing/nonregistered state, refreshed admission failure, pending journal on failure; no optional create or later activation after failed strict observation

Stop: unverified namespace or pending result, source contradiction

Receipt: ordered mutation log and retained receipt

## T04 | Freeze image selection and observe actual pod identity | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T03

May write: `tools/dev-environments/src/application/dev-lifecycle.mjs` runDevTiltLaunch/startup read path, `src/application/dev-status.mjs`, `Tiltfile`, `src/rendering/dev-slot-app-graph.mjs` renderTiltDeploymentDocuments, tests `dev-tiltfile-split`, `dev-tilt`, `dev-web-readiness`, `dev-agent-worker`

Must not write: park/rollback until T05; default/release live update

Read: runDevTiltLaunch slot lock, fingerprint/tiltEnv/sessionRecord; collectSelectedSlotReadiness/collectOwnedWorkloadReadiness; Tiltfile rendered path; [EXECUTION §4](EXECUTION.md#4-tilt-and-observation)

Algorithm: Re-read under slot lock and validate active/pending custody; immediately before activation handoff call T03 `observeRegisteredDevNamespace` with the persisted exact name/ID and refuse on failure (no Tilt spawn, known/pending rollback retained); freeze optional ref/hash/identity in persisted activation record before spawn, then session PID/start-ticks. Pass internal exact optional binding and frozen owner-private manifest path+SHA only from owner; verify bytes on every render, renderer refuses malformed/foreign or mismatched slot, include only selected active agent; no custom_build/live_update/automatic ref change or ambient opt-in. Tilt k8s_resource for agent only selected, direct immutable ref (already loaded), no extra port-forward. Source/image drift marks stale, do not roll; changed artifact re-admission refuses per §5. Add separate observation for exact expected Deployment UID/generation, ReplicaSet ownership/Pod UIDs, desired/ready count, pod template/actual env+digest verified with existing loader identity resolver; both required replicas current, Ready and matching artifact; retired/parked at zero explicitly classified, not part of active readiness. Existing six compile/web checks unchanged.

Test: fake Tilt config/status/readiness tests

Negative: strict namespace refresh failure prevents Tilt spawn; stale hash/wrong image/uid/generation, extra replica, missing/foreign pods, parked resource never required ready; source edit not update agent

Stop: no verified digest mapping or unowned deployment

Receipt: exact readiness classifications and default regression

## T05 | Complete rollback, stop and durable park | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T03/T04

May write: `tools/dev-environments/src/domain/dev-environment-session.mjs` parkSelectedEnvironment/desiredAreZero/stop paths, `src/application/dev-lifecycle.mjs` rollback/scale/read/cleanup/runDevEnvironmentStop, `test/dev-environment-session.test.mjs`, `test/dev-fu03-startup.test.mjs`, `test/dev-agent-worker.test.mjs`

Must not write: no deletion/tenant change, global scale, other slots or old client activation

Read: PARKED_APPLICATION_ROLES, rollbackFailedOwnedStartup, cleanup helper 889–1007, scaleDevSlotWorkloads/readDevSlotDesiredReplicas/runDevEnvironmentStop; [EXECUTION §5](EXECUTION.md#5-park-replacement-and-recovery)

Algorithm: All expected-role checks derive known original six plus optional durable known/pending classification; active selected vs retained parked distinct. Stop Tilt/forward using existing PID identity before mutation. For optional, only verified UID and namespace, guarded JSON patch tests UID/resourceVersion and replicas set 0 after writer stopped; readback verifies desired 0 and old Pods quiesced before releasing/reconfiguring. Pending without exact UID refuses optional mutation, keep incomplete fence and no release; preserve original error. Retain record and image through park. Legacy path refuses unexpected optional resource, no new v1 opt-in. Status/read/rollback on selected current record not stale session/ambient flag. No direct manual kubectl scale for qualification; owner transitions same frozen ref via park/restart; never default activate retained optional.

Test: PROOF park/rollback fixtures

Negative: foreign UID replacement, scale failure, stale process, unknown create, nonzero/live pod, repeated park, missing session, default-after-park; no successful release

Stop: cannot verify owned generation or quiescence

Receipt: all caller migration and zero-readback fixtures

## T06 | Operator exec route and join | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T01–05

May write: `tools/dev-environments/src/cli/dev-tilt.mjs`, `src/application/dev-agent-client.mjs` (new), `test/dev-agent-worker.test.mjs`, `docs/runbooks/dev-worktree-stacks.md`

Must not write: provider/production route, new service, raw transcript, other packets

Read: 03 CLI, 05 registry/session/observation, [EXECUTION §5–6](EXECUTION.md#5-park-replacement-and-recovery)

Algorithm: Wire existing CLI subcommands through `withOwnedAgentExec` in `dev-agent-client.mjs`: acquire explicit `acquireSlotOperationLock` handle (not synchronous wrapper), verify owned active session/Deployment/pod, await bounded invocation/child close and final identity check, release once in finally per EXECUTION §7. Expose fixed proof-only asynchronous invocation seam for 06; no public proof command or framing implementation in 05. `pnpm dev:...` not new scripts: `node tools/dev-environments/src/cli/dev-tilt.mjs agent-submit|agent-reconcile|agent-get --instance dev-N UUID [RUN_UUID]`. Explicit args parse, stdin bounded; under lock read exact owner, refuse pending/unready or incompatible generation, select lexicographically first verified current pod, exec explicit context/ns/pod/container, verify UID before exec and after result; lost pod/exec is uncertainty. Operator maintains private bounded UUID/payload receipts; submit identity recorded before exec, no raw payload log. Exec timeout 50s, no new UUID, no retry/cancel. Get/reconcile same scope. Document owner-operated commands and zero replica/reconfigure/fallback, no actual live availability claim until 06. Run focused offline suite once.

Test: PROOF suite

Negative: wrong pod/UID/lease, unknown output, busy operation lock, source stale/incompatible, hidden credential; no exec foreign. Deferred fake child remains pending across await: attempted park/reconfiguration refuses, including on transport/persistence callback failure until child settled and final identity check; release once after settlement, not at Promise return.

Stop: cannot prove exact process/namespace identity

Receipt: runbook, joined tests and source-gate receipt
