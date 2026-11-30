# API-E1-18 | task queue

Base `579aa750333be3df2b7ca23b5c1328962d74a27a`; latest must recheck. Change Proposed, no selected task. [CHANGE](CHANGE.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Contract owners in [group](../../../../../designs/archive/api-foundation/implementation-record/README.md). Sequential T01 → T02 → T03; shared path lock: this Change coordinator, actual overlaps per group. No child parallelism; one writer, no shared generated output race.

## T01 | Finite qualification oracle and receipt | DONE (offline gate PASS)

DEPTH=PATCH

Requires: verified branch/HEAD and Change prerequisites.
May write: New `apps/api/test/foundation-qualification.mjs`, `apps/api/test/foundation-qualification.test.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/agent-worker/test/qualification.mjs` stage/receipt oracle; 15 journal; 16 owner proof burst; canonical HTTP/Worker/environment sections.
Algorithm: Implement strict CLI and durable stage/case oracle exactly as [PROOF §§1–4](PROOF.md): explicit original Worker root/run, exact candidate slot/SHA/run, ordered stages preflight → prepare-artifacts → compatibility → one → park-one → restart-one → park-restart → three → restore → finalize, separate watch operation. Exclusive per-run campaign lock, private full-write/fsync journal and exclusive fsynced per-stage begin markers, separate watcher lock, strict prior prefix and stage predecessor, begin before effects, durable end with observed fence and case results, no repeats/skips/uncertain resume. Only owner-operated preparation stage can dispatch the fixed factory commands; no build in preflight. Final completeness requires exact fixed case set, all PASS, valid streams and verified both-role parked custody; existing oracle consumes §5 per-incarnation final privacy-scan and private-exposure receipts, invalidates missing/failed evidence. No new task or case. Unit fixtures validate parser, stage prefix and late invalidation; no effects on import.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T02 | Native adapters, no new mutation lane | DONE (offline gate PASS)

DEPTH=PATCH

Requires: T01 accepted source receipt.
May write: New `apps/api/test/foundation-qualification-native.mjs`.
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/agent-worker/test/qualification-native.mjs` actual admitted artifact, history, log/metrics and shutdown consumers after DER03; `apps/agent-worker/src/client/replay.ts`; 16 owner exec.
Algorithm: Implement native adapters and read-only watcher mode in `foundation-qualification-native.mjs` per [PROOF §§1–4](PROOF.md). Read actual original corrected Worker campaign files and recompute maintained completenessOracle; bind matching latest accepted normal history-capture and case-run to exact original Run, history bytes/hash. Stage prepare-artifacts alone executes fixed two existing artifact shell argv under held async slot lock, preflight/compatibility never build; compatibility uses actual immutable candidate image and Worker buildReplayCommand/replay adapter, exact replay output fields only (no Run ID), require historyEvents equality and zero physical invocations. Use actual DER02 identities/DER03 complete cross-stage watcher and retained stream invalidation, exact owned process/namespace/Deployment/ReplicaSet/Pod/container fence; replacement allowed only after explicit observed park stages and new generation. Owner activation/park commands external to driver. One/three stages only 16 fixed owner exec and 12 child-enforced history-only reads; mismatch fixed read-only proof with original exact Run/history/effect conservation. Use campaign-private exclusive watcher files; complete/pending/invalid distinct, late invalidation propagates. Verify cgroup/log/physical/native evidence at exact stage and bounded timing. Implement PROOF §5: generate deterministic-shape per-input private canaries (including exact 4096-unit input and fixed mismatch), durable pre-dispatch records, final per-incarnation scan with Worker evaluatePrivacy and exact coverage/hash/count, including restart-only generation. Add fixed read-only socket table/PID1 inode, owned health probes, actual inventory/EndpointSlice/Ingress/hostPort, v2 forward argv and Tilt port-forward observations before/after active stages and no-survivor fences. Fold explicit static failure into existing case/stage evidence; no new endpoint or watcher. T02 owns native adapter implementation; T01 consumes exact evidence receipts in existing final oracle. Do not credit a successful loopback request as exclusive binding. No provider, arbitrary exec, driver scale/delete, retry or ownership bypass.
Test: None at this source gate; downstream PROOF names the behavioral owner.
Negative: Downstream proof owns the negative oracle; no live calls.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.


## T03 | Proof orchestration and offline checks | DONE (offline gate PASS)

DEPTH=PATCH

Requires: T02 accepted source receipt.
May write: No source outside T01/T02; new `apps/api/test/foundation-qualification-native.test.mjs` (new) ; no manifest edit, direct node command is the maintained entry..
Must not write: other tasks' owners, legacy API routes, unrelated manifests/lockfiles, live resources or shared catalogs.
Read: `apps/api/test/foundation-qualification.mjs`; `foundation-qualification-native.mjs`; PROOF; 17 receipt.
Algorithm: Construct offline fixtures against PROOF stage table and exact case oracle: replay original 17-case receipt/hash and matching latest accepted normal history-capture/case-run, wrong original Run or history hash, actual replay output without Run ID accepted only with correct exact count/bundle/Workflow/zero invocations, candidate artifact drift; preflight/compatibility zero build/activation/start; preparation fixed argv only after explicit stage/permission and no repeat; one → park-one → restart-one → park-restart → three → restore → finalize exact fences. Missing park, same old Pod/restarted container, different artifact, wrong prior Run, repeated stage/incomplete begin or valid earlier prefix with later marker, watcher duplicate/interrupted/late invalidation and wrong physical count refuse before credit. Native mismatch actual helper route 409 vs ordinary host-side refusal, unchanged journal/history/effect/Run; lost response and exact reconcile; 2/2/1 and cross-replica distinct actual UID; per-Pod peak/p95/trend and final park; absent capacity/permissions/no native calls. Add §5 negative offline fixtures: complete stream with canary hit (normal/max/fixed mismatch), missing restart-only incarnation, empty/missing canary evidence, duplicate/wrong scan identity/hash, late invalidation, wildcard/IPv6/second/wrong PID1 listener or unreadable table, failed probe and changed spec, extra Service/Ingress/EndpointSlice/hostPort/forward, changed default inventory, missing read. Require per-fence explicit PASS and eight serving container scans in positive fixture, actual literal inputs/hash/count preserved, no raw canary/log in summary, no native calls. Offline tests only, live stages separately commissioned owner/acceptance lead, no auto fallback.
Test: Root: node --test apps/api/test/foundation-qualification{,-native}.test.mjs (offline fake adapters).
Negative: No PASS with missing original matrix/history/cgroup/cleanup, no cross-pod claim without distinct verified Pod UID, no automatic native start.
Stop: Material source/contract/authority drift or a required check fails; return precise evidence to planner, do not widen scope.
Receipt: exact changed paths/contract, assigned command and actual result or source-only gate, unexpected drift, no unassigned live action; parent inspects diff and records joined proof.
