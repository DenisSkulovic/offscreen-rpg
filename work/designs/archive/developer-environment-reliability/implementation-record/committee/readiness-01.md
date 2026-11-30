# DER E1 | independent readiness review, pass 01

Owner-supplied independent reviewer transcript; reviewed `aa6da2ee8c7b5bef7bc383dd7cbb4ab7bc437b64`, latest observed `52fafa61558bc6b85077da0c174498f07ce59ace`. Retained verbatim in content (presentation whitespace normalized); planner corrections are separate from this historical verdict.

```text
Independent readiness review | DER E1
CORRECTIONS REQUIRED
The proposed decomposition is sound. The existing developer-environment and Worker Runtime architectures do not need to be reopened. However, several custody and evidence-integrity guarantees require narrower, more precise implementation contracts before dispatch.
Critical0


High4


Medium2


Low0



1. Individual Change dispositions
Change	Verdict	Outstanding condition
DER-E1-01	PLANNER-BLOCKED	Durable custody of unpublished children
DER-E1-02	READY	Dependency-gated on 01
DER-E1-03	PLANNER-BLOCKED	Cross-stage incarnation continuity and complete log evidence
DER-E1-04	PLANNER-BLOCKED	Canonical publication lock identity

All four High findings are localized corrections. None requires a new architecture investigation, native experiment, or expansion into DER-E1-05.
2. Verified repository and revision
Property	Verified value
Repository	DenisSkulovic/offscreen-rpg
Integration branch	main
Packet planning baseline	eb38918dbb42dca0033b8e2a09db34c83188fdcb
Reviewed candidate	aa6da2ee8c7b5bef7bc383dd7cbb4ab7bc437b64
Latest observed main	52fafa61558bc6b85077da0c174498f07ce59ace
Access	Read-only
Implementation commission	Not granted
Native operations	Not authorized or performed

Main advanced by one unrelated API Foundation design commit during the review. I inspected the revision comparison. The reviewed DER packets, affected source and governing instructions remain unchanged. This verdict therefore applies to both named revisions within the reviewed scope.

The governing material includes current AGENTS.md, CHATGPT.md, the planner investigation standard, independent packet readiness standard, workflow and verification policies, canonical developer-environment and Worker Runtime documentation, and the deferred native qualification Task.

I reviewed all four packets, their 20 constituent packet files, all 13 task cards, the group register, Design dossier, relevant implementation symbols and representative fixtures.
3. Blocking findings
HIGH
DER-E1-IR-H01

01 · T01–T02
Unpublished child uncertainty does not survive launcher termination

Evidence: dev-lifecycle.mjs, particularly rollbackFailedOwnedStartup, settleOwnedEnvironmentPark, and Tilt/forwarder spawn and session-publication paths.

DER-E1-01 correctly requires capturing the original PID/ticks, attaching exit observation immediately and refusing a bare PID signal when identity cannot be established.

However, EXECUTION.md §§3–4 permit rollback-incomplete with a diagnostic when publication fails and child settlement cannot be verified. The diagnostic is not necessarily durable lifecycle authority.

The next launcher may observe an absent session, or the previous parked session, and incorrectly conclude that starting a replacement is permissible. A port probe is insufficient to prove that an unpublished child cannot subsequently begin listening or writing workloads.

Required correction

Amend 01 EXECUTION.md §§1–4, T01/T02 and PROOF:
- Persist a narrowly scoped pre-spawn intent under the existing slot lock, before spawning Tilt or its forwarder.
- Preserve the exact owner and launch incarnation. Do not overwrite another incarnation.
- Replace that intent with the verified child identity only after successful publication.
- If settlement is uncertain, retain a durable incomplete state that prohibits fresh launch, successful park and qualification.
- Clear the incomplete intent only after positively established settlement under the same authority.
The smallest viable realization is additive pending-spawn metadata in the existing private session authority, without creating another registry, lease system or scheduler. The planner must specify its exact representation and recovery transitions.

Discriminating test: successful spawn, failed publication, unverifiable child settlement, launcher termination, fresh independent launcher. The second launcher must refuse before spawning or reconciling workloads.

This is a cross-process correctness requirement, not a request for elaborate crash recovery.

HIGH
DER-E1-IR-H02

03 · T02–T03
Container-incarnation continuity is not established across qualification invocations

Evidence: qualification-native.mjs, createNativeAdapters, known, remember, podInfo; qualification.mjs, stage-begin fence.

The packet correctly prohibits replacing the remembered container identity for a given Pod UID. But the actual known map belongs to a newly constructed adapter, while qualification stages execute as separate CLI invocations.
CounterexampleStage A
Pod UID PContainer C1

Restart
Same Pod UIDC1 → C2

Stage B
New adapterContainer C2


Both local identity checks can pass without proving campaign-wide continuity.

Required correction

Amend 03 EXECUTION.md §2 and T02 to use the existing qualification journal as the persistent authority for observed serving incarnations.

Persist the exact Pod UID, name, node, container ID, restart count and application generation in the relevant fence records. Reconstruct previously established identities when constructing a subsequent stage adapter.

A newly observed Pod UID may establish a new identity where replacement is permitted. An already journaled UID must never silently acquire a different container incarnation.

Do not introduce a separate qualification database or change the 17-case oracle.

Discriminating test: stage A writes evidence for C1; construct a completely fresh adapter for stage B; return C2 under the same Pod UID. Refuse before crediting logs, measurements or case completion.

HIGH
DER-E1-IR-H03

03 · T02–T03
Successful bounded log retrieval is not necessarily complete log evidence

Evidence: qualification-native.mjs::generationOf, logs.collect, readWatch; qualification-watch.mjs, runWatcher, follow.

The existing live log commands use --limit-bytes. The packet requires rejecting runner truncation, timeout and nonzero exit, but server-side output limiting is distinct from runner-side truncation. A successful bounded response can omit relevant evidence.

Additionally, the proposed retained-stream byte count and hash establish integrity of the bytes received, not completeness of the original stream.

This matters particularly for privacy and exact Activity event cardinality. Missing evidence must not be interpreted as absence of a violation.

Required correction

Amend 03 EXECUTION.md §§2 and 4:
- For complete live-log evidence, remove server-side limiting and enforce the existing bounded output limit in the runner. Overflow must fail rather than return a valid prefix.
- Establish exclusive watcher ownership of the current campaign's evidence files. A second watcher must not append to or reinitialize an existing stream.
- Define malformed, interrupted or lost watch continuity as insufficient evidence for affected streams.
- Preserve the distinction between complete, pending and invalid retained evidence. No invalid stream can be rescued merely by matching a hash.
Discriminating tests: successful command with an omitted log suffix containing a canary; duplicate watcher for the same run ID; interrupted watch with otherwise valid draining/stopped records. None may produce a false privacy or shutdown PASS.

HIGH
DER-E1-IR-H04

04 · T01
The canonical union tag and its publication lock have different identities

Evidence: build.sh, ensureDevArtifact; load-dev-slot-image.sh, hint and no-hint flock paths.

The union reference uses the first 16 hexadecimal characters of the full fingerprint. The existing lock uses the full fingerprint.

DER-E1-04 adds an inventory recheck before tagging, but explicitly preserves the existing lock scope. Consequently, two different full fingerprints mapping to the same abbreviated canonical tag are not serialized.

A random collision is exceedingly unlikely at workstation scale. Nevertheless, collision refusal is an explicit selected guarantee of this Change, and the current algorithm cannot provide it even among cooperating factory processes.

Required correction

Amend 04 EXECUTION.md §1, T01 and PROOF. For union artifacts, key the existing factory lock by the canonical union reference identity, including its abbreviated fingerprint. Continue verifying the complete 64-character fingerprint label.

Keep full-fingerprint locking for agent artifacts. Preserve the lock through distribution and alias reconciliation. Do not introduce a global build lock.

Discriminating test: inject two different full fingerprints with an identical 16-character prefix and concurrently invoke the factory. Exactly one artifact can publish. The conflicting invocation must refuse without overwriting, distribution or alias publication.

4. DER-E1-02: accepted implementation contract
DER-E1-02 is the strongest packet in the batch. Its three tasks contain sufficiently determined source changes and a coherent authority model.

I independently checked the actual Kind image loader, bundle construction helpers, development Dockerfile, optional role classifier and execution client.
Selected artifact authority chain
Source fingerprint
Full context and toolchain identity

Immutable Docker image ID
Exact image label, bundle bytes, receipt and composition

Control-plane node
Target / manifest / config

Worker node
Target / manifest / config



Admitted Pod and container incarnation
Namespace UID, Deployment UID, generation, Pod UID, container ID, restart count

Fenced execution and isolated replay
Exact immutable artifact retained in the journal

The selected approach properly distinguishes the identities that the existing implementation currently conflates.
Contract	Review
Actual admitted image bundle, not host-generated bytes	PASS
Reuse existing composition and lockfile verification helpers	PASS
No bundle recompilation during receipt verification	PASS
Fresh all-node target identity	PASS
Node-specific Pod image verification	PASS
Namespace and container-incarnation fencing	PASS
Immutable replay identity	PASS
Existing five-field binding compatibility	PASS
Historical failed campaign retained	PASS

The Dockerfile copies the installed application tree, compiled application and workspace lockfile into agent-runtime. The proposed inspection of compiled build-bundle.js and its existing non-building exports is therefore grounded in the actual packaging arrangement.

No new architectural choice needs to be delegated.

DER-E1-02: READY (dependency-gated). Reconcile 01's corrected shared session contract mechanically before dispatch. No full readiness re-review of 02 is necessary unless that correction changes its public input contract.
5. Nonblocking findings
ID	Severity	Finding and disposition
DER-E1-IR-M01	Medium	PID/start-tick checks immediately before numeric PID signalling are cooperative fencing, not atomic kernel-level process-handle custody. Preserve the limitation explicitly; consider pidfd-based signalling if later operating evidence justifies it.
DER-E1-IR-M02	Medium	Repeated broad context fingerprinting and fresh image identity observations have a measurable potential startup and command-latency cost. Record their actual cost before selecting optimization; do not weaken correctness fences.

Durable destinations are the existing developer-environment technical owner and relevant code-adjacent documentation. Neither finding warrants a correction cycle or implementation delay.
6. Task-level readiness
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




Contract ready

Correction required

Predecessor-gated


The task sizes, sequencing, write boundaries and focused fixture strategy are otherwise proportionate. No broad executor investigation or additional implementation Change is necessary.

The first legal dispatches after corrections and explicit commission remain:
Independent lane	First dispatch
Session correctness	DER-E1-01 T01
Image factory	DER-E1-04 T01
Artifact correctness	DER-E1-02 T01 after 01 joins
Native evidence	DER-E1-03 T01 after 01 and 02 join

7. Dependency and execution schedule
The planner's existing graph is accepted unchanged.

There is no dependency from 04 or 05 to Worker native recovery.

After correction, 01 and 04 can execute concurrently in separate worktrees. The 01–03 source chain remains serial because it genuinely shares identity contracts and fixture owners.

Shared integration joins must remain serialized. No concurrent live workload, image-build or qualification operations are implied by parallel source execution.
8. Formal G0–G7 readiness receipt
Gate	Result	Diagnostic
G0 Repository and authority	PASS	Verified candidate, main advancement, scope and permissions
G1 Source truth	PASS	Principal lifecycle, receipt, classifier, native adapter and factory anchors examined
G2 Decisions closed	FAIL	H01, H02, H04 require precise contract corrections
G3 Child context	FAIL	Affected task cards leave consequential decisions to execution
G4 Parent dispatch	FAIL	01 and 04 cannot yet legally dispatch their first tasks
G5 Dependencies and concurrency	PASS	Correct independent Change lanes and shared-owner serialization
G6 Proof boundary	FAIL	H01–H04 require additional discriminating fixture cases
G7 Execution cost and closure	PASS	Bounded tasks, appropriate source gates and separate native acceptance

Acceptance boundary
The following are explicitly accepted and must not become additional planning blockers:
- Bounded Worker Runtime E1 source acceptance remains valid.
- Native qualification is deferred until corrected 01–03 source is joined.
- The historical failed campaign remains immutable.
- The original 17-case matrix and existing resource, privacy and no-provider-spend constraints remain mandatory.
- Physical image-context optimization remains outside this batch.
Evidence limitations
This was a static, read-only implementation-readiness review. I did not execute repository tests, inspect the owner's local uncommitted worktrees, signal processes, start Tilt, build images, access Kind or run the native qualification matrix. Fixture and native outcomes remain unverified. The proposed pending-spawn metadata is a reviewer-selected correction direction, not an already ratified implementation detail.

The verdict has been delivered here, but has not been persisted in the repository.
9. Required next action
One coordinated corrective planner pass, limited to these files:
Packet	Corrections
01	EXECUTION, SOURCE-MAP, TASKS, PROOF: H01
02	No substantive correction
03	EXECUTION, SOURCE-MAP, TASKS, PROOF: H02–H03
04	EXECUTION, SOURCE-MAP, TASKS, PROOF: H04

Then perform a focused impact-based re-review of those four findings. Reuse the unaffected gates, task simulations, dependency graph and DER-E1-02 READY verdict.

Do not repeat the complete audit. Do not reopen the Design. Do not add a fifth implementation Change to solve these findings.

The batch is structurally well prepared. Close the four precise gaps, release the two independent execution lanes, and proceed toward actual Worker Runtime recovery.
```
