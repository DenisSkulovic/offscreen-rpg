# API Foundation E1 | independent readiness review, pass 02

Owner-supplied independent reviewer transcript; reviewed and concluded at `a9949bbeba63ecea487695fdaa9cb7632697081c`. Retained complete text (presentation whitespace normalized); historical verdict, not planner correction or commission.

```text
API Foundation E1 | Focused implementation-readiness re-review
Repository: DenisSkulovic/offscreen-rpg · Integration branch: main · Independent readiness pass 02

Verified current HEAD: a9949bbeba63ecea487695fdaa9cb7632697081c
1. Candidate and drift verification
Changes18

Task cards56

Commits since pass 0150
Zero behind

The complete persisted readiness-01 verdict is present and correctly identifies its concluding revision as 59c1e2cb88f7e85c714250a37c3ea8239c496c78.

The comparison establishes:
- No intervening executable application or infrastructure source changes.
- Corrective API packet changes confined to the six previously blocked Changes and the three identified consumer Changes.
- No change to the eighteen-Change decomposition.
- The canonical developer-environment contract incorporates the corrected journal and capacity guarantees without removing the previously accepted API custody obligations.
- The intervening Git lifecycle adjustment concerns Undertaking coordination, not API Foundation implementation authority.
I reviewed the current AGENTS.md, CHATGPT.md, review policy and applicable independent packet-readiness procedure.

The twelve previous READY dispositions remain valid, subject to their existing predecessor gates and the narrow consumer checks in this review.
2. Independent corrective verdict
PARTIAL BATCH READINESS
High findings closed4 / 5

READY Changes17 / 18

Residual blockers1


Previous review
66.7%




Corrective re-review
94.4%






Preserved READY

Newly READY

Blocked



Finding	Corrective disposition
H01 · Durable journal continuity	CLOSED
H02 · Shared capacity predicate	CLOSED
H03 · Native RPC deadline	CLOSED
H04 · Native mismatch proof route	CLOSED
H05 · Qualification protocol	RESIDUAL HIGH

The application and deployment construction batch is now ready. The remaining defect is localized to the final native qualification packet's evidence contract.

It does not prevent commissioning API-E1-01, 02 or 05, or subsequent dependency-eligible construction through API-E1-17.
3. Findings verification
H01 · Durable journal continuity

CLOSED
 10, 13, 15, 16 and affected consumers
The new JOURNAL-CUSTODY.md resolves the original continuity defect rather than merely strengthening current-open file validation.
Selected durable publication protocol
Validate bound journal and registry
Exact admission, inode, device and committed prefix

Append intent and fsync journal
Physical durable write

Advance registry checkpoint by CAS
Fsync temporary file, rename, fsync directory

Verify committed checkpoint
Only now authorize HTTP dispatch

Dispatch and settle
Repeat durable append/CAS before acknowledgement credit

Any uncertain publication poisons the operation. A fresh invocation must verify the complete bound prefix before proceeding.

The actual registry implementation currently uses writeFileSync followed by renameSync, without the required durability steps.

The corrected packet explicitly assigns durable v2 publication to that existing shared writer. It does not create a competing registry authority.
Failure sequence	Selected behavior
Header written, prepare CAS not completed	Reuse only exact header under renewed freshness proof
Journal replaced after acknowledgement	Refuse
Journal replaced after uncertain dispatch	Refuse
Same-inode truncation to valid earlier prefix	Refuse
Append completed, checkpoint CAS failed	Refuse extra suffix
Committed intent, crash before spawn	Preserve unresolved intent
Known Run differs during reconciliation	Refuse, preserve original custody
Capacity exhausted	Reject new starts; retain settlement capacity
Invalid journal during emergency park	Permit verified owned physical park; retain frozen lane

The required checkpoint schema, immutable admission incarnation, explicit same-phase CAS advancement and all-v2-writer durability are sufficiently determined.

The settlement reservation is also concrete:
Journal record limit2,048

Journal byte limit8 MiB



New normal mission






4

Unsettled intent






3

Unknown acknowledgement






2

Acknowledged, nonterminal






1

Terminal or proven refusal






0

Worst-case additional record reservations by fold state, with corresponding byte reservations.
The 13 admission, 14 lifecycle, 16 exec and 17 joined-regression consumers consistently use this authority.

H01 is closed. No new persistence subsystem, recovery service or architectural decision is needed.

H02 · Shared cross-role capacity predicate

CLOSED
 13 T01/T04, 14 and 17 consumers
The new CAPACITY.md explicitly corrects both reservation entry paths.

I verified the actual existing source in dev-agent-startup.mjs, including the Worker-only reservation sum and the synchronous admission closure inside admitAgentWorker.
Worker-only admission
Existing public ABI

Paired admission
Worker + API


Shared cross-role predicate
Current locked v2 registry snapshotProtected host floor + pending reservations + proposed roles

Commit reservation
Capacity sufficient

Refuse without write
Insufficient or unknown



The selected fixture is discriminating in both reservation orders.
Competing-slot fixture
Illustrative fixture values above the protected 4 GiB host floorAvailable capacity

1,400 MiB




Paired reservation

1,280 MiB




Worker-only reservation

512 MiB




Combined demand

1,792 MiB





Combined demand exceeds headroom

392 MiB


Both competing-slot orders require the second reservation to refuse, preserve registry bytes and perform zero build/create operations.

The paired path also explicitly avoids a second Worker reservation and retains the combined budget through subsequent checks.

H02 is closed. The existing lock ordering and Worker-only external behavior are preserved.

H03 · Native RPC deadline

CLOSED
 05 T02/T03, 08 T01
The corrected 05 task cards select one effective RPC budget for both the native deadline and the local timer.
Corrected deadline calculation
Remaining operation budget
9.0 s

0s
5s
12s




Remaining operation

9000 ms




Native RPC deadline budget

5000 ms




Local abort timer budget

5000 ms




Native deadline and local timer use the same effective budget.

The corrected fixtures exercise:
Remaining	Native budget	Local timer
9,000 ms	5,000 ms	5,000 ms
1,800 ms	1,800 ms	1,800 ms
Zero or expired	No invocation	No timer

The actual-promise tracker, cancellation isolation, settlement grace, fatal-generation behavior and no-retry policy remain intact.

Dispatched submit response loss does not release the permit prematurely or issue remote Workflow cancellation.

The 08 correction additionally requires actual pinned gRPC deadline observation, cancellation settlement and native describe-response decoding.

H03 is closed. Installed SDK behavior remains correctly assigned to construction proof, not prematurely claimed as verified runtime behavior.

H04 · Native changed-input reconciliation

CLOSED
 16 T02–T04, 18 proof consumer
The corrected 16 task cards introduce the narrowly scoped proveChangedInputReconcile function.
Ordinary operator
Changed input

Host refuses

Zero HTTP calls. Original journal unchanged.

Authorized qualification
Fixed changed input

Actual HTTP reconcile

409 execution-mismatch

Original Run, journal and physical effect unchanged.


The function is restricted to an acknowledged terminal mission and exact Run, with verified campaign, slot, artifact and Pod custody. It derives the changed input deterministically rather than accepting arbitrary caller input.

The ordinary CLI remains protected by original-input equality. There is no new HTTP endpoint, generic transport facility, submission route or journal mutation.

16 T04 and 18 T03 distinguish actual HTTP rejection from host-side refusal and require original identity/effect conservation.

H04 is closed.

H05 · Executable qualification protocol

PARTIALLY CLOSED
 18 T01–T03
The rewritten 18 PROOF.md substantially resolves the original operational ambiguity.
Verified corrections
Frozen native qualification sequence
01



Preflight
Original Worker matrix and retained history

02



Prepare artifacts
Separate explicit build/load authorization

03



Compatibility
Exact identity comparison or actual replay

04



One
30 serial missions and recovery cases

05



Park-one
Observe zero replicas and quiescence

06



Restart-one
New incarnation, original Run unchanged

07



Park-restart
Second observed quiescence barrier

08



Three
2/2/1 burst and cross-replica observation

09



Restore
Both roles parked, durable custody retained

10


Finalize
Complete evidence and exact case oracle


Checkmarks indicate resolved planning contracts, not completed native stages.
The following portions are now sufficiently determined:
- Exact predecessor receipts and durable stage-begin markers.
- Repeated-stage, skipped-stage and incomplete-stage refusal.
- Separate campaign and watcher ownership.
- Explicit owner-operated park and restart handoffs.
- Durable cross-stage Pod, container, process and Deployment incarnation fencing.
- Fixed artifact preparation under separate authorization.
- No builds or workload activation during preflight or compatibility.
- Final disposition explicitly selected as both roles parked.
The replay correction is also source-grounded.

I inspected qualification.mjs::captureHistory, its actual case-run and receipt records, buildReplayCommand, and replay.ts::runReplay.

The corrected evidence binding no longer depends on a nonexistent Run ID in the replay result.
Original native evidence
Exact Workflow IDExact Run IDOriginal history bytesHistory SHA-256

Candidate replay result
Workflow IDCandidate bundle SHAHistory event countZero physical invocations


Bound compatibility receipt
Original exact Run/history ↔ actual immutable candidate artifact

These corrections close the principal stage-transition, artifact-preparation and replay-binding defects.
4. Residual blocking finding
API-E1-IR-H05-R01 · Native privacy and private-exposure evidence is not fully executable

HIGH
 API-E1-18 T02/T03 and PROOF
The new proof enumerates an exact 26-case oracle, including a mandatory privacy case. It also requires complete retained logs, watcher integrity, incarnation fencing and late invalidation.

However, it does not define the concrete privacy predicate that turns those retained streams into valid privacy evidence.

This matters because complete logs and privacy-safe logs are different properties.

The existing Worker qualification implementation already demonstrates the distinction:
- qualification.mjs::evaluatePrivacy, lines 295–301 requires actual retained log text and nonempty canaries.
- stageEvidence, lines 804–833 scans logs and records explicit privacy-scan evidence.
- Final privacy oracle, lines 1117–1127 verifies coverage of every serving Pod.
The corrected API proof names privacy repeatedly but does not freeze the corresponding canary selection, scanning, coverage and rejection rules.

There is also a related proof-conservation omission. The previous 18 PROOF explicitly required actual loopback-only operation, no Service/Ingress/forward and exact probe evidence. The replacement stage table does not expressly preserve that native observation predicate. The accepted DEPLOYMENT D5 contract requires it.

A successful loopback HTTP request does not independently establish that the listener is loopback-only.
Discriminating counterexample
Observation	Result
All retained streams complete	PASS
All incarnation fences valid	PASS
All expected native missions completed	PASS
One API Pod logs a synthetic input	Must FAIL privacy
Listener also accepts non-loopback connections	Must FAIL private-exposure proof

The current finite stage oracle does not explicitly define how the latter two observations invalidate qualification.

This is a proof-contract deficiency, not evidence that the unimplemented API leaks data or exposes its listener.
Required narrow correction
In 18 PROOF, T02/T03 and SOURCE-MAP:
1. Reuse the existing Worker privacy-scan algorithm with explicitly selected synthetic canaries for API mission inputs, including the maximum-sized input.
2. Bind scans to complete retained API and Worker streams for every serving container incarnation, including the restart-only generation. Require nonempty canary evidence across the campaign, zero hits and no missing/truncated/invalidated stream.
3. Record static scan results and identity/hash/count evidence without copying raw input or logs into summarized receipts.
4. Restore the explicit native private-exposure predicate: actual listener binding, owned health-probe behavior, absence of API Service/Ingress/hostPort/host-forward and preservation of default inventory. Assign the observed checks to the existing fixed read-only native adapter.
5. Assign negative offline fixtures for leaked canary, omitted incarnation, absent privacy evidence and unexpected exposure.
For shutdown, the selected termination timestamp distinction is sound: Kubernetes deletion-to-finished duration is not falsely described as application signal-to-close duration. Preserve the existing Worker draining/stopped evidence and the API's separately assigned offline internal 20-second shutdown proof.

Do not add another Change, task card, production endpoint, watcher subsystem or qualification stage. The correction belongs within the existing 18 T02/T03 scope.
5. Individual Change dispositions
All IDs below are prefixed API-E1-.
Change	Tasks	Pass 01	Pass 02
01 · Shared profile	2	READY	READY
02 · Client owner	3	READY	READY
03 · Mission primitives	3	Gated	Gated
04 · Exact HTTP mission	3	Gated	Gated
05 · Operation custody	3	Blocked	READY
06 · Nest transport	3	Gated	Gated
07 · Process lifecycle	3	Gated	Gated
08 · Offline HTTP proof	3	Gated	Gated
09 · Immutable image	3	Gated	Gated
10 · Role record	4	Blocked	READY · gated
11 · Role render	3	Gated	Gated
12 · Exclusive Worker lane	3	Gated	Gated
13 · Combined admission	4	Blocked	READY · gated
14 · Role lifecycle	4	Gated	Gated
15 · Operator journal	3	Blocked	READY · gated
16 · Owned API exec	4	Blocked	READY · gated
17 · Joint offline proof	2	Gated	Gated
18 · Native qualification	3	Blocked	PLANNER-BLOCKED
Total	56	12 READY	17 READY

Gated means READY subject to verified predecessor postconditions. It does not constitute commission or permission to bypass DER.
6. Construction and dependency implications
Simplified construction tracks. The full dependency register remains authoritative; the diagram does not replace individual predecessor gates.
Three independent construction entry points are now available for explicit commission: 01, 02 and 05.

Preserve actual manifest and lockfile serialization between 01, 02 and concurrent Next.js work.

The following external custody boundaries remain unchanged:
Dependency	Disposition
DER01–03	Required corrected joined postconditions
DER04	Reconcile actual image factory and startup overlap
DER05	Excluded
Original Worker 17-case matrix	Native acceptance dependency only
Candidate compatibility replay	Before candidate activation
Next.js Foundation	Preserve legacy API, chart, manifest and status ownership
Technical Knowledge E4	Corrected canonical API custody guarantees retained

No native qualification is required before independent offline construction.
7. Medium and Low dispositions
All previous nonblocking dispositions are preserved.
Finding	Current treatment
IR-M01	Transitive 06 predecessor and compiled/rendered parity established
IR-M02	Actual pinned describe-response decoding assigned to 08
IR-M03	Known-Run equality and settlement reservation incorporated
IR-L01	DER standing reconciled in corrective register; verify again at dispatch
IR-L02	Bundle assertion ordering corrected; historical README wording remains nonblocking

All existing architecture committee Medium/Low findings retain their previous severity and durable ownership. No additional correction cycle is warranted for them.
8. Readiness dimensions
Gate	Corrective verdict
G0 · Repository and authority	PASS
G1 · Source truth	PASS at inspected planning boundary
G2 · Decisions closed	PASS for 01–17
G3 · Child context	Residual 18 proof detail
G4 · Parent dispatch	PASS for eligible scope
G5 · Dependencies and concurrency	PASS
G6 · Assigned proof	Residual H05-R01
G7 · Execution economics and closure	PASS

Engineering knowledge receipt: consulted the current durable-operations concurrency-control and testing-and-quality-evidence fault-sequence sections. The decisive distinctions were durable identity versus current-open validation, locked global reservation predicates versus independent estimates, and complete evidence collection versus a discriminating acceptance oracle.

The selected mechanisms remain proportionate to E1. There is no justification for another architectural redesign or broad packet decomposition.
9. Corrective handoff
Planner handoff

 Copy
Persist the complete readiness-02 verdict at the reviewed SHA. Close only residual H05-R01 in API-E1-18. Preserve seventeen READY dispositions, the existing decomposition, all predecessor gates and all Medium/Low findings. Request a targeted re-review of the residual proof contract only.
10. Final standing and limitations
Architecture ratification

DEFENDED


Application construction (01–08)

READY


Deployment construction (09–16)

READY · gated


Joined offline proof (17)

READY · gated


Native driver construction (18)

BLOCKED


Native qualification

NOT RUN



HEAD was independently rechecked at the end of inspection and remained a9949bbeba63ecea487695fdaa9cb7632697081c.

This was a focused repository-source and contract review, not a repeated complete batch audit. The existing source inspections and persisted independent verdict were reused outside the affected boundary. Local dirty paths, installed dependencies and actual DER successor implementations were not independently exercised.

No repository writes, implementation, builds, deployments, native qualification or paid provider calls were performed. This verdict is delivered inline and has not been persisted.

Concluding verdict: 17 of 18 Changes READY. API-E1-18 retains one narrowly scoped High proof-contract finding. Proceed with separately commissioned, dependency-eligible construction without waiting for that final correction.
```
