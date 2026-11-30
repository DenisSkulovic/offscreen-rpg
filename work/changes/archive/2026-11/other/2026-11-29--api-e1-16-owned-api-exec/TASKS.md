# API-E1-16 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03 → T04; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Fixed helper frame and HTTP transport | PLANNER-PREPARED

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: `apps/api/src/foundation/operator/http-client.ts` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/api/src/foundation/developer-missions/wire.ts`; `apps/api/src/foundation/config.ts`; canonical HTTP exact routes.
Algorithm: Read one bounded <=64KiB newline JSON frame, strict UTF-8, exact {v:1,items:[...]} 1 or 2 items, item {opId,verb,missionId,runId?,input?} with exact verb-dependent keys and canonical IDs/input; reject trailing frames/unknown keys. Two items only submit, distinct UUIDs. Fixed native node:http 127.0.0.1:3004, exact paths/method/body from wire, no redirect/proxy/credentials, absolute18s per item, cap response4KiB per item and total16KiB. Parse exact HTTP status/body/schema and ID agreement; no arbitrary response/raw errors/input printed. Output one bounded line per item with opId and validated reply or static uncertainty; close socket on deadline, no retries or remote cancellation. Helper launches up to two concurrent starts in proof frame, does not observe outcomes. Ordinary single item. Guard actual CLI entry; no import side effect.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Exact owner-side exec and settlement | PLANNER-PREPARED

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: `tools/dev-environments/src/application/dev-api-foundation-client.mjs` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/application/dev-agent-client.mjs::withOwnedAgentExec,verifyIdentity`; 14 API observation; 15 journal; helper frame from T01.
Algorithm: Acquire existing async slot lock before reading attached owner, verified current process incarnation (`observeV2SessionOwnership` active only, refuse pendingSpawn even with stale active flags), API active phase/record/session, exact compatible Worker/namespace/image/current ReplicaSet/Pod/container and fresh node identity. Select lexicographically first ready owned Pod ordinarily; verify exact immutable container ID/restart count and node-specific target at each observation; proof selects exact current owned Pod UIDs only. Re-read identity before spawn and after child close, compare original PID/ticks/generation/UID/image/Worker tuple. Fixed kubectl --context kind-offscreen-dev -n exact namespace exec -i pod -c api-foundation -- node /app/apps/api/dist/src/foundation/operator/http-client.js; shell:false, PATH/HOME/KUBECONFIG only, bounded stdout/stderr, 25s attempt and 5s TERM then KILL/close settlement; do not release if local child fails close; no sync lock around promises. Use 15 `openApiJournal` and `appendCommitted` per [JOURNAL-CUSTODY §2](../../../../../designs/archive/api-foundation/implementation-record/JOURNAL-CUSTODY.md); durable registry checkpoint CAS after fsync before dispatch/return, recheck checkpoint/file identity before spawn and after close. Thread new record checkpoint; immutable role identity comparison excludes only own valid watermark updates. Validate status/IDs and final identity before committed ack/refusal/unknown. Missing response, drift, spawn ambiguity or journal failure retains unknown. No raw logs, no automatic reissue, no remote cancel. Ordinary reconcile requires original durable input equality; any known Run must match response exactly, GET requires known exact Run; read-only while unknown. Only fixed mismatch proof below may send intentionally different input, never update intent/fold. Return result only after durable record. Reuse proven low-level child mechanics only, role identity remains explicit.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Operator verbs and bounded burst | PLANNER-PREPARED

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: `tools/dev-environments/src/application/dev-api-foundation-client.mjs`, `tools/dev-environments/src/domain/dev-environment-session.mjs`, `tools/dev-environments/src/cli/dev-tilt.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/cli/dev-tilt.mjs::runDevAgentCommandCli`; `domain/dev-environment-session.mjs::parseDevCliArgs`; T02 owner client; 15 journal.
Algorithm: Add explicit api-submit/api-reconcile/api-get verbs using same existing CLI instance and UUID/Run parsing conventions, no new generic route or flags for arbitrary Pod/URL. Submit/reconcile stdin max16KiB and exact input; GET no input. For proof-only exported owner function (not ordinary CLI), one outer lock for three exact current ready pods, prewrite+fsync five distinct intents, groups 2/2/1; dispatch at most one fixed helper per pod, no recursive lock, settle all already dispatched children and record each ack/unknown before any outcome GET; stop additional dispatch after uncertainty, mark truly undispatched intents as such, preserve journal freeze. Provide fixed proof-only functions used by 18 under explicit owner authorization: duplicate same UUID/input from prior acknowledged intent with durable duplicate-proof record, exact helper submit, require native already-started, reconcile exact original Run and physical count; withheld response records unknown after one real dispatch (do not consume successful ack; test must prove subsequent exact reconcile), ordinary CLI has neither path and helper has no hidden route. Only qualification driver may call proof functions after explicit run/slot/artifact validation; no new arbitrary mutation mode. No direct Worker mutation. Export `proveChangedInputReconcile({registryRoot,slotId,missionId,runId,qualificationRunId,candidateSha},deps)` only to 18, no CLI flag/verb. Under same verified slot lock open bound journal, require previously acknowledged terminal exact mission/run and no uncertainty, validate explicit authorized campaign/slot/artifact and exact current owned Pod; derive valid different input deterministically: original === "api-e1-mismatch-a" ? "api-e1-mismatch-b" : "api-e1-mismatch-a". Send one existing helper `reconcile` frame with that input (same mission ID, no arbitrary input/URL), require actual validated HTTP 409 body exactly {code:"execution-mismatch"} and final unchanged identity. Return only static status/code, original IDs, observed Pod UID and checkpoint. Do not append any operator intent/observation or change original input, ack, fold or watermark; no retry or submit. 18 records mismatch proof in its own campaign, observes exact original Run and physical Activity count before and after via separately locked Worker history-only reads and original-input GET; no nested lock. Fail any unexpected result, missing evidence or identity/checkpoint drift; no host-side ordinary refusal counts.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T04 | Owner and helper fixtures | PLANNER-PREPARED

DEPTH=PATCH

Requires: T03 accepted source receipt.
May write: `tools/dev-environments/test/dev-api-foundation-client.test.mjs` (new), `apps/api/test/foundation-operator-http.test.mjs` (new).
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `tools/dev-environments/src/application/dev-api-foundation-client.mjs`; `apps/api/src/foundation/operator/http-client.ts`; 15 journal fixture; 12 lane tests.
Algorithm: Fake spawn/close, actual disposable loopback fixture for helper with injected test port only; prove exact argv/frame, no input argv/stderr, intent fsync before spawn, final identity loss unknown, all five intents before dispatch, exactly 2/2/1 children and ack before GET, read-only reconciliation on lost response, freeze/no duplicate UUID, no recursive lock, failed child settle lock retained, wrong response IDs and overlarge output. No cluster. Use actual bound journal with replacement/truncation and CAS failure: zero spawn/return on invalid checkpoint; all five committed checkpoints before burst, each settlement advances current watermark. Mismatch helper fixture sends deterministic changed input to actual fixed loopback reconcile path, observes actual 409 execution-mismatch, unchanged original prefix/Run and zero submit calls; ordinary CLI different-input refusal has zero HTTP calls; wrong response code/status, unexpected 200, foreign/changed Pod, nonterminal/unknown/missing ack and noncommissioned proof refuse. T04 fixture exercises exact known-Run equality and recovery reservation.
Test: Root: node --test tools/dev-environments/test/dev-api-foundation-client.test.mjs; compiled helper fixture run at 17 after build.
Negative: No spawn on foreign/unknown identity, no result before fsynced ack, no retries/automatic cancellation.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
