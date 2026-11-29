# API-E1-18 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../README.md). Sequential T01 → T02 → T03; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Finite qualification oracle and receipt | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: New `apps/api/test/foundation-qualification.mjs`, `apps/api/test/foundation-qualification.test.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/agent-worker/test/qualification.mjs` stage/receipt oracle; 15 journal; 16 owner proof burst; canonical HTTP/Worker/environment sections.
Algorithm: Define explicit staged command parser --authorize-live api-foundation-e1 --instance dev-N --candidate-sha full --run-id UUID --stage preflight|one|three|restore|finalize; refuse absent permission, dirty/mismatched SHA, nonowned/foreign slot, stale artifact, changed generation or unverified predecessor. Durable private per-run evidence directory, immutable old records, bounded static per-case PASS/FAIL/NOT RUN and exact IDs, no auto retry or live command in default/test. Oracle stages and numeric thresholds in PROOF; final PASS requires every required predicate and cleanup, no missing cgroup/history/physical count. Unit fixture rejects incomplete/wrong evidence, duplicate false pass, mismatched Pod incarnation, absent replay/Worker matrix. No operation on importing module.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Native adapters, no new mutation lane | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: New `apps/api/test/foundation-qualification-native.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/agent-worker/test/qualification-native.mjs` actual admitted artifact, history, log/metrics and shutdown consumers after DER03; `apps/agent-worker/src/client/replay.ts`; 16 owner exec.
Algorithm: Use existing corrected owner read APIs for slot/session/current actual Docker and all-node/Pod/container identity, exact original successful history receipt and pin/plugin snapshot. Offline isolated candidate replay via immutable verified Docker ID, --network none, fixed node replay.js --expect-bundle-sha256, history stdin; compare same Workflow ID/Run, bundle, zero physical invocations; if relevant bytes/pins identical record exact comparison, otherwise require replay PASS. Do not build/restart or submit from preflight. One/three stage only supported 16 API operator helpers, exact read-only Worker history and physical log evidence, no arbitrary kubectl mutations. Use DER03 persisted campaign fence tuple {Pod UID,name,node,container ID,restart count,application generation} across fresh driver invocations; reject changed incarnation for already journaled UID before crediting log/metric/history, allow new UID only authorized replacement stage. Complete logs omit server-side --limit-bytes, bounded runner overflow fails; exclusive watcher per campaign/run, stream interruption or discontinuity invalidates affected proof, not cured by hash. Capture cgroup/process samples bound to same container incarnation; loss/restart invalidates sample. Preserve complete/pending/invalid evidence distinction. Owner separately activates/parks via documented commands; driver only observes owned lifecycle. On any unknown stop new work, retain journal and report failed/incomplete; owner decides verified park. No provider calls.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Proof orchestration and offline checks | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: No source outside T01/T02; new `apps/api/test/foundation-qualification-native.test.mjs` (new) ; no manifest edit, direct node command is the maintained entry..
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/api/test/foundation-qualification.mjs`; `foundation-qualification-native.mjs`; PROOF; 17 receipt.
Algorithm: Inject native adapters to discriminate replay identity, original matrix completeness, actual image/Pod drift, wrong effect count, unknown ack and exact reconcile, cross-replica GET same Run, resource peak/p95/trend, shutdown and cleanup; assert zero live calls without exact authorization. Execute offline oracle tests only. Acceptance lead then operates actual native sequence only on separate explicit owner commission; no implementation agent runs live operations. If original matrix/replay/capacity unavailable, record NOT RUN and retain stage, no forced build or fallback.
Test: Root: node --test apps/api/test/foundation-qualification{,-native}.test.mjs (offline fake adapters).
Negative: No PASS with missing original matrix/history/cgroup/cleanup, no cross-pod claim without distinct verified Pod UID, no automatic native start.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
