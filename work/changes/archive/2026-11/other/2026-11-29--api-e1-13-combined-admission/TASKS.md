# API-E1-13 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03 → T04; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Combined capacity and paired intent | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `tools/dev-environments/src/application/dev-agent-startup.mjs`, `tools/dev-environments/src/application/dev-api-foundation-startup.mjs` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/application/dev-agent-startup.mjs::assessHostCapacity,sumOtherReservedMiB,assessAgentCapacity,admitAgentWorker`; 10 paired CAS; 15 journal initialization; canonical environment contract.
Algorithm: Use one shared optional capacity calculation: host MemAvailable >=4GiB + all other pending role limits + proposed not-active Worker limit and API256Mi*replicas; active usage already observed, do not double count. Unknown/incomplete reservations conservatively retain exposure; refuse unreadable. Simulate placement on schedulable Ready nodes, subtract actual bound nonterminal requests incl init/overhead and pod slots; place Worker then API first-fit deterministic order; no aggregate-only shortcut. Under same slot lock use 15 `initializeFreshApiJournal` to establish exact header, attemptId and checkpoint per [JOURNAL-CUSTODY §1](../JOURNAL-CUSTODY.md); first paired CAS binds them and both prepare intents before build. On retained lane validate exact checkpoint before mutation. Use [CAPACITY §1](../CAPACITY.md) for both ordinary Worker-only and paired CAS predicates and pre/post-reservation checks; no async under registry lock. Preserve external Worker-only behavior, not its old predicate. Paired caller passes exact reserved Worker predecessor to admitAgentWorker rather than reserving again. Fresh owner-selected attached slot with no prior Worker binding/submission receipts and actual absent role inventory; retained API warm only same parked exact bindings. Unknown freshness refuses.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | API create/ack state machine | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `tools/dev-environments/src/application/dev-api-foundation-startup.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/application/dev-agent-startup.mjs::admitAgentWorker,freezeAgentManifest`; 09 receipt; 10 record; 11 graph.
Algorithm: After Worker admission has exact returned UID and immutable binding, CAS API prepare record workerBinding. Recheck host/node capacity before costly work, fresh namespace UUID registered and role inventory. Build/load exact API artifact under 09 owner, compare all retained bindings; no warm changed artifact. Persist create-pending before single create of zero replica API Deployment, read returned exact UID then independently observe same UID/namespace/labels at zero/no pods. Lost/malformed response/readback leaves create-pending; no retry/adopt/scale. Freeze active manifest hash, CAS activation-pending with exact UID, return role handoff. For retained verified zero skip create; same artifact only. Proven pre-effect rollback may clear first paired intent only with exact header-only bound checkpoint and no resource/mission/unknown create/dispatch per JOURNAL-CUSTODY; retain the file and attempt header. Otherwise retain pending/incomplete.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Slot integration and bulk-create fence | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: `tools/dev-environments/src/application/dev-slot-startup.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/application/dev-slot-startup.mjs::reconcileDevSlot,applyOwnedSlotWorkloads,reconcileOwnedDevSlot`; 10 CLI selection; 11 graph; `dev-api-foundation-startup.mjs`.
Algorithm: Validate API selection and retained/unowned inventories before mutation. Use existing owner-selected attached slot, strict tenant namespace; combined admission before optional builds, Worker zero/ack first, API second. Pass explicit API role deps and resulting handoff to lifecycle 14; on second role failure return workloadsTouched and actual durable pending role, never forget Worker or API. Unselected retained API verified zero, no implicit activation. Both optional roles excluded from bulk apply/create; reject unknown UID/name. Preserve DER04 timing and legacy phases.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T04 | Capacity/admission tests | PLANNER-PREPARED

DEPTH=PATCH

Requires: T03 accepted source receipt.
May write: `tools/dev-environments/test/dev-api-foundation-admission.test.mjs` (new), `tools/dev-environments/test/dev-agent-capacity.test.mjs`, `tools/dev-environments/test/dev-slot-startup.test.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/application/dev-api-foundation-startup.mjs`; `dev-agent-startup.mjs`; `dev-slot-startup.mjs`.
Algorithm: Injected mem/registry/cluster/build/create traces: competing slots exact pending sum, individually fit but combined refuses, nonterminal Pod/init/overhead, second role failure after Worker ack, pre-effect rollback vs lost create, wrong returned UID, unknown retained zero, incompatible Worker/artifact, no bulk create. Assert order and bytes, no foreign mutations. Extend existing dev-agent-capacity race fixture in both competing-slot orders per [CAPACITY §2](../CAPACITY.md); assert loser no build/create, exact unchanged registry bytes. Cover first header initialized then crash/failed CAS, next fresh process exact reuse vs conflict, retained valid-prefix loss refuses, no lane recreation; use 15 actual journal helper.
Test: Root: node --test tools/dev-environments/test/{dev-api-foundation-admission,dev-agent-capacity,dev-slot-startup}.test.mjs
Negative: No build when combined reservation fails, no second create on uncertainty, no lost retained record.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
