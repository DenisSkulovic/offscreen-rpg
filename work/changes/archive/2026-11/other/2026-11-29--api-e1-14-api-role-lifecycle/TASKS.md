# API-E1-14 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03 → T04; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | API observation and frozen handoff | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `tools/dev-environments/src/application/dev-api-foundation-observation.mjs` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/application/dev-agent-observation.mjs::prepareAgentHandoff,completeAgentActivation,classifyAgentWorker`; 10 record/session; 11 frozen manifest; DER02 identity API.
Algorithm: Under same slot lock verify exact activation-pending record, manifest hash, compatible admitted Worker, actual same namespace UID/registered Temporal UUID, fresh required-node target and host ID, exact zero API Deployment/no pods, combined capacity. Write owner-private frozen manifest (no symlink/partial) and return API env/session baseline generation. Classify API independently: exact UID/labels/current generation/observedGeneration, current ReplicaSet owner and revision/template, all desired updated ready available, no extra/terminating/foreign pods; exact Pod/container UID, image target on admitted node and approved template (including loopback exec probes/no exposure). No Worker bundle field for API. Active readiness only after session generation persisted then active CAS. Parked is verified UID/zero/no Pods; unknown never absent. Same-incarnation process observation from DER01. Require `verifyApiJournal` exact bound checkpoint from 15 before warm handoff/ready; valid unresolved fold permits same-artifact read-only reconciliation only. Use shared CAPACITY predicate for whole selected set. Status reports continuity separately from runtime identity, no ready on invalid journal.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Owned park and rollback | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `tools/dev-environments/src/application/dev-api-foundation-park.mjs` (new), `tools/dev-environments/src/domain/dev-environment-session.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/application/dev-agent-park.mjs::parkOptionalAgentWorker`; `domain/dev-environment-session.mjs::parkSelectedEnvironment,desiredLeftoverRoles`; 10 transitions; DER01 park contract.
Algorithm: Before any signal/scale/write or idempotent return, refuse pendingSpawn/unknown/conflicting session via DER01 observeV2SessionOwnership; never clear durable pending. After verified own Tilt and forwarder stop under corrected lock, park API first: re-read role and exact namespace/UID, scale only exact owned Deployment to zero, independently observe zero/no surviving owned pods and actual child settlement within existing 60s quiescence budget; uncertain create or foreign/unknown retains park-incomplete and never adopt. Then Worker via existing owner, preserve both outcomes. Emergency verified owned park allowed with unresolved Temporal intent; retain journal/lane/bindings and forbid incompatible replacement/reassignment. Release only quiescent active session; never tenant or durable role. No signal of bare/reused PID. Retained unselected API at zero still verified; no implicit removal. Use [JOURNAL-CUSTODY §3](../JOURNAL-CUSTODY.md): invalid journal is a lane freeze, not permission to skip safe emergency owned park. Retain checkpoint and report invalid/frozen, no reassignment/release of durable role; process authority remains DER.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Lifecycle handoff and selected status | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: `tools/dev-environments/src/application/dev-lifecycle.mjs`, `tools/dev-environments/src/application/dev-status.mjs`, `tools/dev-environments/src/cli/dev-tilt.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/application/dev-lifecycle.mjs::runScopedDevTiltLaunch,rollbackFailedOwnedStartup,runOwnedEnvironmentParkOperation,readDevSlotDesiredReplicas,runDevEnvironmentStop`; `dev-status.mjs::collectSelectedSlotReadiness,applySelectedSlotHostReadiness,printDevStatus`; `cli/dev-tilt.mjs::buildTiltLaunchInput,runDevSelectedStatusCli`.
Algorithm: Propagate explicit API selection and retained status; call prepare handoff after both zero admissions, add frozen env to Tilt and session under existing corrected lock and DER01 pre-spawn pendingSpawn publication transaction; preserve pendingSpawn and both optional bindings across forwarder merge, active only exact observed ready generation and persisted same-incarnation session before CAS. Re-read latest session on stop/rollback, forward publication cannot erase sibling role. On partial startup stop own writers and park API then Worker; include both in desired/zero/no-pod checks, unknown blocks clean stop. Status required selected API + Worker, retained parked verified but not required; unowned API actual inventory refusal. Preserve default readiness and Next web profile; no active lane without 12 fence. Call 15 `verifyApiJournal` in selected API readiness/status; use actual already-held slot handle when invoked by launch/park, otherwise try-only acquire the existing slot handle for that read and release in finally. Busy/unreadable is not-ready/unknown, not journal corruption; no recursive lock. invalid continuity makes required API not-ready even if runtime identity is healthy. No repair or recreation; preserve emergency owned park distinction.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T04 | Lifecycle discrimination fixtures | PLANNER-PREPARED

DEPTH=PATCH

Requires: T03 accepted source receipt.
May write: `tools/dev-environments/test/dev-api-foundation-lifecycle.test.mjs` (new), `tools/dev-environments/test/dev-tilt.test.mjs`, `tools/dev-environments/test/dev-agent-status-wiring.test.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/application/dev-api-foundation-observation.mjs`; `dev-api-foundation-park.mjs`; `dev-lifecycle.mjs`; 10 session contract.
Algorithm: Injected race tests: wrong process ticks/null legacy lease valid active, session stale publication, failed second handoff, missing/wrong image/node/Pod/UID, extra/terminating Pods, partial create, API park before Worker and exact zero, failed signal/child close, unresolved execution park retains lane, same immutable warm valid, incompatible refusal, default graph no change. Preserve DER and Next tests. Fresh-process same-inode valid-prefix truncation or replacement must refuse activation/status-ready; verified emergency park still succeeds at physical quiescence and retains exact bound checkpoint/freeze, never returns clean lane release.
Test: Root: node --test tools/dev-environments/test/{dev-api-foundation-lifecycle,dev-tilt,dev-agent-status-wiring,dev-environment-session,dev-v2-cli-startup}.test.mjs
Negative: No clean release after ambiguous process/role, no park of foreign resource, no implicit lane restoration.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
