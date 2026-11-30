# DER E1 | independent focused readiness review, pass 02

Owner-supplied independent reviewer transcript; reviewed main `579aa750333be3df2b7ca23b5c1328962d74a27a`. Retained in content, presentation whitespace normalized; subsequent planner correction is separate.

````text
DER E1 | Focused corrective readiness review
Repository: DenisSkulovic/offscreen-rpg
Integration and planning branch: main
Verified candidate: 579aa750333be3df2b7ca23b5c1328962d74a27a
Prior High findings4

Prior Critical findings0

Changes under re-review3



 Current AGENTS.md and CHATGPT.md inspected

 Independent pass 01 retrieved from its persisted receipt

 Corrective patch verified as committed on main


The persisted readiness pass 01 matches the requested review scope.

The current revision contains the twelve corrected packet files, updated group register and historical review receipt. No implementation source was modified by this corrective commit. DER-E1-02 remains unaffected.

The review uses the repository's impact-based readiness procedure: reassess changed contracts and their consequences, reuse unaffected evidence, and block only unresolved Critical or High findings.
1. Readiness verdict
CORRECTION STILL REQUIRED
Three of the four original High findings are fully resolved. H03 is substantially corrected, but one consequential gap remains in how final watcher failure reaches the existing qualification oracle.
Critical open0

High open1

High resolved3/4

Medium retained2


Change	Verdict	Condition
DER-E1-01	READY	H01 resolved
DER-E1-02	READY	Dependency-gated on 01
DER-E1-03	PLANNER-BLOCKED	Narrow residual H03
DER-E1-04	READY	H04 resolved

Release 01 and 04 for owner commission now. There is no reason to delay either independent execution lane while the remaining qualification-driver correction is prepared.
2. Findings resolution
H01 · Durable spawn custody

RESOLVED

H02 · Cross-stage incarnation authority

RESOLVED

H03 · Complete qualification evidence

PARTIAL

H04 · Canonical artifact locking

RESOLVED


H01: Durable pre-spawn intent
CLOSED
Reviewed: 01 EXECUTION §§1–5, T01–T03, SOURCE-MAP and PROOF.

The corrected packet establishes a sufficiently precise transaction using the existing private v2 session file.

Required correction	Result
Durable intent before both spawn paths	PASS
Exact attempt and owner identity	PASS
Atomic publication and readback	PASS
Positive settlement before intent removal	PASS
Fresh-process refusal before reconciliation	PASS
Stop, adoption, status and exec cannot bypass intent	PASS
Explicit stranded-intent recovery boundary	PASS
Shared observation ABI preserved	PASS

Source verification: I inspected the actual Tilt and forwarder publication paths, rollbackFailedOwnedStartup, the session reader/writer, the atomic JSON writer and allocator attachment guard.

Relevant source: dev-lifecycle.mjs, dev-environment-session.mjs, dev-session-json.mjs.

The selected use of pendingSpawn fits the actual ownership model. No additional registry or lease authority is necessary.

The fresh-process discriminator is now genuinely cross-process: it uses the same persisted file rather than preserving the first launcher's memory.

The deliberate refusal to automate stranded-intent recovery is acceptable. Fail-closed manual recovery is preferable to unsafe automatic recovery.

DER-E1-01 is READY.
H02: Persistent container-incarnation authority
CLOSED
Reviewed: 03 EXECUTION §2, T02, SOURCE-MAP and PROOF.

The existing qualification journal is now explicitly selected as the persistent authority.
Stage APod P / Container C1
Verified six-field tuple
Run journal
Persistent fence


Fresh adapter in Stage BP / C1

Continuity preserved

P / C2

Refuse incarnation drift



The complete tuple includes UID, name, node, container ID, restart count and application generation.

I verified that the actual known map in qualification-native.mjs is adapter-local, that runStage already persists beginning and ending fences, and that readRunJournal provides the existing strict journal-reading mechanism.

Sources: qualification-native.mjs, identity cache, qualification.mjs, stage runner, readRunJournal.

The corrected contract preserves the distinction between a permitted new Pod UID and an impermissibly rebound existing UID. The new discriminator explicitly destroys and reconstructs the adapter.

No additional decision or persistence mechanism is required.
H03: Complete evidence and watcher custody
PARTIALLY RESOLVED
The corrected 03 packet closes nearly all of the original finding.
Evidence obligation	Result
Remove server-side log limiting	PASS
Client-side bounded overflow refusal	PASS
Complete UTF-8 validation	PASS
Exclusive watcher claim	PASS
Dead or interrupted watcher refusal	PASS
Explicit pending/complete/invalid stream states	PASS
Exact terminal container evidence	PASS
Full terminal privacy scan	PASS
Ordered Activity event count and digest conservation	PASS
Final watcher failure reaches overall oracle	FAIL

The first nine corrections are sufficiently determined for implementation. The remaining issue is not with watcher architecture, log retention or identity selection. It is a narrow integration defect in the existing result propagation.
3. Residual blocking finding

HIGH
 DER-E1-IR-H03 · Final-stage evidence failure can escape the oracle
Affected Change: DER-E1-03, T02–T03.

The corrected EXECUTION §4 states that a watcher fault before final acceptance must fail the final stage's live-state check.

However, the actual driver distinguishes event-dependent cases from other cases.

In qualification.mjs::completenessOracle, lines 549–552, the stage-evidence failure propagation is conditional:
if (
  outcome === 'PASS' &&
  end?.evidence &&
  end.evidence.ok !== true &&
  rec.usesEvents !== false
) {
  outcome = 'FAIL';
  // ...
}


All three existing finalization cases, shutdown, privacy and cleanup, return results with usesEvents:false.

Consequently, recording unsuccessful final observation and stageEnd.halt:true does not by itself guarantee that the overall oracle fails.

Counterexample
Shutdown evidence accepted

Terminal privacy scan accepted

Cleanup case accepted

Watcher fails before final observation

Final stage evidence marked unsuccessful


Existing overall oracle

Can still PASS


The existing stage runner records failed final observation in stageEnd.evidence. The completeness oracle does not independently reject every halted finalization stage. Its existing invalidation route would work, but the corrected packet does not explicitly require that route for this failure.

This is consequential because the receipt can otherwise claim successful qualification despite the exact continuity failure the corrective contract was designed to detect.
Required narrow correction
Do not redesign the oracle. Reuse its existing invalidate record mechanism.
Packet location	Required adjustment
EXECUTION §4	A failed final watcher/continuity observation must append a durable invalidate record for the current finalize stage and attempt before receipt construction.
TASKS T03	Explicitly authorize the localized runStage final-observation/invalidation edit.
SOURCE-MAP	Add completenessOracle's usesEvents filter and final case result classifications as read-only consumer anchors.
PROOF	Require a driver-level test asserting overall receipt FAIL, not merely an adapter refusal or stageEnd.evidence.ok:false.

The intended algorithm can be expressed as:
// In runStage, after final observation and
// before final receipt construction.
if (stage === 'finalize' && !evidence.ok) {
  appendRecords(path, fsx, [{
    type: 'invalidate',
    stage,
    attempt,
    reason: 'final-evidence-invalid',
  }]);
}


Retain the existing detailed failure reasons in stage evidence. Preserve the original invalidation semantics, all 17 case IDs, and fallback handling.

Required discriminator: all preceding cases and all three finalization case functions return PASS; the watcher becomes invalid before final observation. The generated overall receipt must be FAIL. A valid uninterrupted watcher must still permit the positive receipt.

This is a small packet correction, not another architecture cycle.
4. H04: Canonical union-tag lock identity
CLOSED
Reviewed: 04 EXECUTION §1, T01, SOURCE-MAP and PROOF.

I verified the actual reference construction in build.sh::ensureDevArtifact, and both existing union lock branches and the separate agent branch in load-dev-slot-image.sh.

The correction precisely aligns lock identity with publication identity.
Illustrative collisionFingerprint A

a1b2c3d4e5f67890…1111


Fingerprint B

a1b2c3d4e5f67890…2222



Same canonical union lock

union-a1b2c3d4e5f67890.lock

First publisher succeeds
Full fingerprint retained
Conflicting publisher refuses
No overwrite or distribution


Contract	Result
Hint and no-hint use identical canonical lock key	PASS
Full fingerprint validation retained	PASS
Collision refuses before publication or distribution	PASS
Lock held through alias and distribution completion	PASS
Agent full-fingerprint lock unchanged	PASS
No global build serialization	PASS
Mixed old/new factory transition addressed	PASS

The collision fixture is appropriately discriminating. It requires concurrent cooperating processes, actual flock contention, a shared fake Docker inventory and deliberately colliding prefixes.

DER-E1-04 is READY.
5. Execution schedule
The accepted dependency graph remains unchanged.
04 and the excluded 05 are not prerequisites for Worker Runtime native recovery.
Change	First dispatch	Authorization standing
01	T01	Eligible for commission
04	T01	Eligible for commission
02	T01 after verified 01 join	Ready, dependency-gated
03	T01 after verified 01/02 joins and H03 closure	Planner-blocked

01 and 04 retain separate worktrees and independent source execution. Shared integration joins remain serialized.
6. Task-level dispositions
DER-E1-01

T01
Authority

T02
Lifecycle

T03
Consumers

T04
Proof


DER-E1-02

T01
Image proof

T02
Exec identity

T03
Journal


DER-E1-03

T01
Park evidence

T02
Live evidence

T03
Watcher


DER-E1-04

T01
Publication

T02
Timing

T03
Proof




Ready contract

Predecessor-gated

Correction required


All unaffected task simulations from pass 01 are retained. The remaining correction belongs to 03 T03, with its localized dependency on the final-observation work in T02.
7. Formal G0–G7 receipt
Gate	Result	Diagnostic
G0 Repository and authority	PASS	Current HEAD and governing instructions verified
G1 Source truth	PASS	Changed high-impact source anchors inspected
G2 Decisions closed	FAIL · 03 only	Final watcher failure propagation
G3 Child context	FAIL · 03 only	Localized driver correction not explicitly assigned
G4 Parent dispatch	PASS / PARTIAL	01 and 04 eligible; 03 blocked
G5 Dependencies and concurrency	PASS	Unchanged graph and ownership boundaries
G6 Assigned proof	FAIL · 03 only	Missing overall-receipt discriminator for final observation failure
G7 Cost and closure	PASS	Existing bounded tasks and staged acceptance retained

Preserved nonblocking findings
Finding	Standing	Durable destination
M01	Medium, deferred	Developer-environment technical owner and process ownership documentation
M02	Medium, deferred	Developer-environment technical owner and measured startup evidence

Neither finding blocks implementation. No pidfd migration, physical context optimization or additional performance investigation is demanded by this review.
8. Final standing
3 of 4 Changes ready

75%



The source-readiness batch should now advance through two parallel lanes. Correct the residual H03 issue while 01 and 04 proceed under explicit commission. Release 02 when 01 joins.

The latest main HEAD was checked again at the end of this review and remains 579aa750333be3df2b7ca23b5c1328962d74a27a.

Evidence limitations: This was a static, read-only corrective review. No repository files were modified, no tests or native operations were executed, and no local uncommitted worktrees were inspected. This verdict is delivered inline and awaits repository persistence.

The original Worker Runtime source acceptance, deferred native matrix, historical evidence and all existing permission and resource gates remain intact.

No further comprehensive review is warranted. Close the final oracle propagation gap with one targeted correction. Do not hold 01 or 04.
````
