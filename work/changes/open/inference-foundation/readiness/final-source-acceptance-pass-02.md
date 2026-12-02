D03 E1 | Final corrective source acceptance Pass 02
1. Candidate identity and review boundary
Exact revision verified
Property	Verified result
Repository	DenisSkulovic/offscreen-rpg
Target	implementation/inference-foundation
Frozen candidate	47770eddcba737f6734f754f50bfbb9393f5c30d
Actual remote HEAD	Exact candidate match
Original acceptance baseline	71dd72206117f5e2bc02784994660e946798f7ad
Ancestry	16 commits ahead, 0 behind
Changed files	31
Latest integration	IF-E1-22 merge
Review authority	Independent, read-only
Local worktree state	Unobserved

Candidate commit · Complete corrective comparison

The actual target includes both corrective Changes. The comparison identifies 11 modified or added source/test files, with the remaining changes belonging to planning, archived execution evidence and lifecycle records.

The review preserves IF-E1-01–20 dispositions and the previously ratified architecture. It examines the five original High findings and consequential corrective interfaces, rather than restarting the original acceptance process.
2. Material corrective findings
High
Deterministic failure in the joined qualification port adapter

The IF22 deadline adapter wraps the actual production custody ports in a JavaScript Proxy. Both production factories return frozen objects. The adapter's get trap substitutes different functions for their nonconfigurable, nonwritable properties, violating JavaScript Proxy invariants.

This is a concrete compatibility defect, not an optional test improvement.

The actual source establishes the incompatible interfaces:
Source	Behavior
runtime-factory.ts:43–50	Returns a frozen runtime port
operator.ts:338–379	Returns a frozen operator port
fixture-db.mjs:997–1009	Proxy substitutes wrapped methods
fixture-db.mjs:1035–1038	Applies adapter to both real factories

Reachable failure pathActual custody factory

Frozen port object

guardFixturePort Proxy


Read inspectOperation or another method


TypeError before protected transaction admission


The failure occurs on property access, before the deadline check or underlying custody method executes. A perfectly valid role, available database and generous time budget cannot avoid it.

The reported functional test uses a mutable fake port, so it does not discriminate this production-interface incompatibility. Consequently, the existing green offline receipt does not establish that the real qualification harness can reach its protected-session crossing.

This finding belongs to H05's corrective realization, specifically the newly introduced deadline adapter. It does not reopen the financial architecture or invalidate the independent IF21 validator implementation.
IF-SA-P02-H02 | Native cleanup can initiate new effects after the absolute custody fence
High · H05 residual
The runner correctly prevents composed cleanup when an unresolved native operation crosses G. However, the native implementation contains direct cleanup calls that bypass this authority.

Counterexample A: late endpoint-verification failure
1. Native setup creates and registers the worker host.
2. verifyEndpointNamespace() awaits a Temporal RPC.
3. The RPC remains pending beyond G. The runner fences the phase and retains unresolved custody.
4. The RPC subsequently rejects.
5. The native setup error handler calls host.close() directly, without obtaining valid cleanup authority.
This path is reachable independently of the frozen-port defect.

Counterexample B: late cancellation continuation

A native cancellation case starts its worker and awaits an outstanding workflow operation. The operation remains pending beyond G. When it subsequently settles, the unconditional finally block invokes stopWorker(), which can initiate a new worker shutdown after custody authority has expired.
Actual source	Relevant behavior
native-cases.mjs:82–95	Direct host close following endpoint-verification failure
native-cases.mjs:124	Unguarded stopWorker delegation
native-cases.mjs:497–520	Cancellation path with unconditional worker cleanup
host.ts:222–232,246–292	Actual host shutdown and close effects

The distinction matters: an already-started shutdown completing after G is permissible under the selected custody model. Initiating shutdown after G is not.

The existing tests do not close this path. qualify.test.mjs:2805–2820 establishes runner behavior for an unresolved native case, but does not resume the actual native continuation after fencing. The later case tests use a stubbed stopWorker.

The required correction is narrow: route native host and worker cleanup through the existing fresh bounded cleanup authority, including direct error and finally paths. Do not prohibit completion of already-admitted effects, introduce another cleanup subsystem, or extend G.
3. Individual closure dispositions: H01–H05
4/5
Original findings closed at source level
2
Residual High defects in IF22


H01

H02

H03

H04

H05


Original finding	Disposition
H01 Effective privilege semantics	CLOSED
H02 Generated fixture authority	CLOSED — fixture source
H03 Temporary schema OID normalization	CLOSED
H04 Complete protected-role census	CLOSED
H05 Deadline and custody	PARTIAL — BLOCKED

H01 | Effective PostgreSQL privilege semantics
Closed.

The revised validator correctly distinguishes table-level privileges, effective column privileges and explicitly permitted column-level mutations.
Privilege	Runtime	Operator
SELECT on 17 finance/source tables	Allowed	Allowed
INSERT	Exact 5-table allowlist	Exact 3-table allowlist
UPDATE	Approved mutable columns	Approved columns plus operator-specific pointer revision
Table-level UPDATE	Denied	Denied
REFERENCES	Denied	Denied
Unrelated relation privileges	Denied	Denied
Sequence privileges	Denied	Denied
Excess grant options	Denied	Denied

Importantly, legitimate column SELECT and INSERT rights inherited from permitted table privileges no longer cause false refusal.

Actual anchors:
- storage.ts:33–76: protected relation and privilege allowlists.
- storage.ts:467–504,691–730: effective column privilege expectations and comparison.
- authority.test.ts:748–943: legitimate role admission, individual privilege mutations and prohibited table-level UPDATE.
- protected-session.ts: independently constructed privilege expectations using actual schema column identities.
The positive fixture is not merely an inversion of the production validator. The individual privilege challenges meaningfully discriminate excess authority from legitimate PostgreSQL privilege inheritance.

No additional corrective production work required.
H02 | Generated fixture authority
Closed at the fixture construction boundary. Real role crossing remains unproved.

The generated PostgreSQL grants now correspond to the protected-role contract, rather than approximating it through unnecessarily broad table grants.

The qualification cases are structured to demonstrate:
Legitimate protected role
Absent operation UUID → invalid-binding

Introduce excess authority
Additional column, grant option or role membership

Protected transaction refuses
not-authorized

Restore exact authority
Both legitimate roles admitted again

The restoration and repeated positive admission are important. They prevent a permanently broken authority fixture from satisfying a negative test merely by refusing everything.

Actual anchors: fixture-db.mjs:79–144, sql-cases.mjs:213–255, qualify.test.mjs:1905–2042.

The new IF22 frozen-port defect prevents the joined harness from demonstrating this crossing successfully. That is a consequential IF22 interface failure, not grounds to reopen the IF21 grant design.
H03 | Temporary schema OID normalization
Closed.

The catalog query normalizes PostgreSQL's zero temporary-schema OID to null using NULLIF. The decoder distinguishes legitimate absence from malformed or positive OID values.
Catalog fact	Expected disposition
No temporary schema	Admit, subject to remaining checks
Positive temporary schema OID	Refuse
Missing catalog fact	Refuse
Malformed OID representation	Refuse
Catalog query failure	Refuse

The corrected transcript tests exercise the actual catalog loader and locked callback boundary, not just an isolated normalization utility.

Actual anchors: storage.ts:377–385, storage.ts:756–779, catalog-transcript.ts, authority.test.ts:1612–1660,1774–1838.
H04 | Complete protected-role census
Closed.

The corrected authority boundary now examines the material protected-role facts rather than only testing whether selected privileges are present.
Adversarial challenge	Source disposition
Wrong database identity or OID	Refused
Wrong session/current role	Refused
Elevated role attributes	Refused
Protected role membership involving a third role	Refused
Unexpected object or schema ownership	Refused
Excess schema creation or usage	Refused
Unexpected relation, column or sequence authority	Refused
Excess PUBLIC finance ACL	Refused
Excess grant options	Refused
Missing, duplicate or malformed catalog records	Refused
Catalog query failure	Fail closed

The census checks completeness, cardinality and identity alongside privilege values. It cannot safely accept a conveniently incomplete catalog transcript.

Actual anchors: storage.ts:325–437, storage.ts:534–689, storage.ts:741–1163, authority.test.ts:943–1111.
Financial transaction admission preserved
Protected method admission


Database transaction


Fixed search path


Advisory lock


Protected-session verification
Corrected authority census

Financial callback


The correction does not move protected-session verification outside the locked transaction, weaken method admission or change the financial callback's transaction semantics.

The production entry point remains storage.ts:1188–1230.

I find no widening of protected financial authority in IF21. The legitimate privileges are recognized more accurately, while the prohibitions are enforced more completely.

This is source acceptance of IF21. It is not PostgreSQL certification.

4. H05 | Detailed deadline and custody assessment
Most of IF22's substantive correction is sound. The two remaining High findings are localized realization defects, rather than a failure of the selected deadline model.
4.1 Absolute execution and grace boundaries
Discriminator	Assessment
Completion exactly at D	Correctly excluded from PASS
Completion exactly at G	Correctly fenced
Starved deadline timer	Absolute clock check preserved
Starved grace timer	Absolute custody boundary preserved
Invalid or regressing clock	Latched refusal
Synchronous command admission	Remaining time enforced
Native default command timeout	Preserved at 15 seconds
Explicit command timeout	Bounded by remaining authority
Final qualification ceiling	Rechecked

The runner no longer depends on timely execution of a JavaScript timer callback to determine whether authority still exists.

Accepted anchors: deadline-control.mjs, qualify.mjs:449–519,687–727, qualify.test.mjs:2067–2308.
4.2 Docker acknowledgment and shared-owner Client custody
Accepted.

The correction now captures the exact acknowledged container ID before subsequent asynchronous owner work can lose custody.

The Client wrapper records ownership before connection work starts. Pending connection/query activity, unsuccessful disposal and uncertain resource identity prevent destructive container removal.

The actual shared Docker owner also validates the acknowledged container identity before proceeding with container operations. I checked this consequential interface rather than assuming that the fixture wrapper was its only protection.
Pending PostgreSQL Client discriminator
1. Docker acknowledges exact container ID.
2. Resource acquisition is recorded.
3. Shared owner's raw Client connect/query remains pending.
4. Absolute grace boundary expires.
5. Retain unresolved ownership.
   No container removal, premature rollback or Client disposal.

The maintained tests exercise the runner, actual fixture construction and shared Docker owner with a controlled raw Client. That is materially stronger than a standalone mock owner returning an unresolved receipt.

Actual anchors: fixture-db.mjs:352–522, docker-plan.mjs:398–437, qualify.test.mjs:2388–2464,2512–2542.
4.3 Journal failure and failed disposal
Accepted.

The in-memory custody receipt is not discarded merely because the subsequent durable journal append fails. The failure prevents ordinary continuation and prevents a successful qualification verdict.

Unsuccessful disposal is not treated as successful cleanup.

In particular, I verified the requested fulfilled-negative case:
Owned Run cleanup fulfills with ok: false


Cleanup callback rejects unsuccessful outcome

Registry records disposal failure

Composed close fails


SQL removal withheld




The successful control preserves the legitimate disposal and removal route, so the discriminator is not satisfied by disabling cleanup universally.

Actual anchors: native-cases.mjs:128–169, fixture-db.mjs:217–246, qualify.mjs:855–900, qualify.test.mjs:2677–2724.
4.4 Current control versus originating phase token
No additional blocking finding established.

The archived limitation is real: the native custody callback consults mutable current control rather than independently capturing the originating phase token.

However, that implementation choice does not by itself establish a reachable cross-phase custody violation.
Reachability question	Assessment
Can an unresolved operation cross G and receive an ordinary successor phase?	Runner prevents it
Are the explicit native case custody continuations detached from their awaited case?	No demonstrated path
Can an obsolete runner journal callback mutate finalized custody?	Originating-token and sealing checks prevent it
Can an already-running native operation outlive its local qualification authority?	Yes; the design accommodates this
Can direct native cleanup initiate after fencing?	Yes; residual High finding above

The normal case sequencing, awaited continuations, worker stopping and unresolved-custody handling prevent me from constructing a credible successor-authority laundering schedule from the inspected native custody callbacks.

I therefore do not require redesigning the current-control mechanism or introducing a new token abstraction solely to eliminate the archived limitation.

The direct cleanup bypass is different. It has a concrete reachable continuation and requires correction.

Relevant source: qualify.mjs:370–395, qualify.mjs:825–835.
4.5 Modified clock tests
Accepted. Original discriminating intent preserved.

I compared the clock-related modifications against the original acceptance baseline.
Original test purpose	Modification	Disposition
SQL ceiling exhaustion	Advance clock between groups instead of inside a timed case	Preserved
SQL completes but native cannot start	Adjust inter-group time consumption	Preserved
Native stops between groups	Move elapsed-time simulation outside timed work	Preserved
CLI exit-code discrimination	Update the ceiling-exhaustion fixture	Preserved
Insufficient budget between segments	Advance at segment-result journal boundary	Preserved

These changes are appropriate because the revised runner must now reject a case that actually overruns D. Using an enormous advance inside that case would exercise deadline refusal instead of the intended group-admission discriminator.

The changed tests continue to assert launch counts, unexecuted groups, retained cleanup behavior, NOT RUN dispositions and absence of false PASS. Separate tests now cover the actual execution and grace overruns.

I find no test weakening that warrants another correction here.

5. Remaining findings register
ID	Severity	Required outcome
IF-SA-P02-H01	High	Deadline adapter works with actual frozen production custody ports
IF-SA-P02-H02	High	Native direct cleanup cannot initiate new effects after custody fencing
IF-SA-P02-M01	Medium	Preserve the documented native current-control limitation
IF-SA-P02-L01	Low	Reconcile stale commissioning/status wording

Critical findings: 0.

The two High findings belong to the same localized qualification implementation boundary. They do not justify another architecture committee, broad readiness review or production financial correction campaign.
Smallest sufficient corrective scope
Correction	Required focused evidence
Frozen-port adapter	Exercise actual frozen port objects. Preserve synchronous permit behavior, asynchronous results, exact method surface and deadline refusal before invocation.
Native cleanup authority	Hold actual native setup/case continuation beyond G, then settle it. Demonstrate zero new host close or worker shutdown. Preserve legitimate bounded cleanup before G.

For the first finding, a newly constructed guarded facade is sufficient. There is no reason to remove the production ports' immutability.

I independently reproduced the JavaScript frozen-object Proxy invariant with an isolated local JavaScript example. It produced the expected TypeError. This was a language-semantics reproduction, not a repository test-suite execution.

For the second finding, reuse the existing deadline and cleanup machinery. The correction should not change ownership policy, relax the time bounds or introduce competing cleanup authority.
6. Nonblocking limitations and permanent ownership
Limitation or obligation	Permanent technical destination
Native callback uses current control, not a captured originating token	docs/technical/platform/inference.md, qualification realization; explanatory source comments in qualify.mjs
Real PostgreSQL catalog, role and driver compatibility	packages/commerce/usage-custody/CONTRACT.md, protected authority
Real SQL/native qualification	Inference technical owner and maintained inference qualification suite
Historical IF22 commissioning wording	Inference construction register and acceptance receipt

Real PostgreSQL privilege semantics, actual role provisioning, driver decoding and native service behavior remain mandatory qualification obligations. They are neither new source defects nor optional future work.

The Medium limitation should be retained by the technical owner and reconsidered if future work introduces detached callbacks or overlapping native phases. It does not require another corrective batch now.

7. Evidence ledger
Reported offline construction evidence
IF21 usage-custody

333/333



IF21 CLI

10/10



IF21 cross-package

3/3



IF21 qualification

125/125



IF22 qualification

161/161



Archived execution results, not independently rerun during this review. IF21 and IF22 qualification counts are successive suite revisions, not additive coverage.
Mandatory real qualification
PostgreSQL

0/25


NOT RUN
Native Temporal

0/5


NOT RUN

The green offline results are legitimate archived evidence, but the frozen-port incompatibility demonstrates why they cannot substitute for consequential interface inspection.

No earlier accepted IF01–20 source dispositions are invalidated by this review.
8. Final independent corrective source acceptance verdict
D03 E1 · Pass 02 · December 2, 2026BLOCKED
Critical0

High2

Original closure4/5



IF21 protected authority

ACCEPTED

IF22 qualification correction

CORRECTION REQUIRED

Joint qualification release

WITHHELD

Final Design acceptance

NOT PERFORMED


Remaining lifecycle
IF21 source acceptance
Closed. Preserve without reopening.



IF22 deadline and custody core
Substantive correction accepted.



Bounded residual IF22 correction
Two concrete High findings. No redesign.



Focused residual source acceptance
Review only these two defects and consequential edits.



Joint qualification
25 SQL discriminators + 5 native cases.



Final acceptance and integration
Subject to actual qualification evidence and owner authority.


Review limitations and custody
I inspected the frozen remote source, governing repository instructions, persisted acceptance/readiness material and archived corrective artifacts. The local worktree was not observable. The dated December 1 session-minutes path returned 404; the review instead relied on the available authoritative records and actual joined source.

I made no repository writes, implemented no changes, executed no live qualification, initiated no provider calls and authorized no funding. This verdict has not been persisted in the repository.

Final recommendation: return precisely the two residual IF22 defects to the coordinating planner. Preserve every other accepted disposition. Do not commission another comprehensive review cycle.

The next independent acceptance should be substantially smaller than this one. Once these two defects are demonstrably closed, release the separately owner-authorized joint qualification against the corrected frozen SHA.