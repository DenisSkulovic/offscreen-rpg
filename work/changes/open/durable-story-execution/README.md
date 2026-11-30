# Durable Story Execution E1 | proposed construction batch

**Architecture:** owner ratified `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`, independent DEFENDED pass 02, 0 Critical/0 High. [Owner acceptance](../../../designs/open/durable-story-execution/OWNER-ACCEPTANCE.md). **Planning source baseline:** `c8820f03cc2f787932faf0f8cec1ee6c07b41427` main. [Permanent selected contract](../../../../packages/domain/story-execution/README.md). [Construction ABI](CONSTRUCTION.md) · [Source map](SOURCE-MAP.md). **Status:** independent [pass 02](committee/readiness-02.md) at `e60f85461c9ea03aec4d31137ada6fc98594a12d`: REVISE affected qualification only, 0 Critical/1 residual High H06/3 Medium/1 Low; 01–13 READY (01/02 roots, 03–13 dependency-gated), 14–16 planner-blocked pending focused closure of residual H06. [Pass 01](committee/readiness-01.md) retained. No commission. A1–A8 NOT RUN; J1–J4 held. Target `implementation/durable-story-execution` on explicit subsequent commission from the reviewed committed main packet revision.

## Construction graph

| Change | Independently measurable outcome | Predecessors | Tasks | Gate | Readiness (pass 02) |
|---|---|---|---:|---|---|
| [D6-E1-01](2026-11-30--d6-e1-01-package-contracts/CHANGE.md) | Portable identity/tuple codecs and exact canonical commitments. | none | 3 | A1 | READY |
| [D6-E1-02](2026-11-30--d6-e1-02-managed-outbox/CHANGE.md) | Add a managed exact-topic claim/ACK/defer path without changing legacy delivery. | none | 1 | A2 | READY |
| [D6-E1-03](2026-11-30--d6-e1-03-custody-schema/CHANGE.md) | Declare the three exact internal custody relations and constraints. | D6-E1-01 | 2 | A2/A3 | READY (dependency-gated) |
| [D6-E1-04](2026-11-30--d6-e1-04-registry-migration/CHANGE.md) | Register D06-only declarations and generate the next additive migration. | D6-E1-03 | 2 | A2 | READY (dependency-gated) |
| [D6-E1-05](2026-11-30--d6-e1-05-fixture-admission/CHANGE.md) | Isolated fixture tables and transactional opening/choice admission. | D6-E1-01, D6-E1-02 | 2 | A2/A4/A8 | READY (dependency-gated) |
| [D6-E1-06](2026-11-30--d6-e1-06-fixture-authority/CHANGE.md) | Actual row-backed authority port with exact effect, seal and owner publication receipts. | D6-E1-05, D6-E1-07 | 3 | A4/A5 | READY (dependency-gated) |
| [D6-E1-07](2026-11-30--d6-e1-07-execution-kernel/CHANGE.md) | Shared managed authority/locking and immutable execution initialization. | D6-E1-01, D6-E1-02, D6-E1-03 | 3 | A3 | READY (dependency-gated) |
| [D6-E1-08](2026-11-30--d6-e1-08-dispatch-custody/CHANGE.md) | Durable reservation, sticky observation, exact binding and first gate. | D6-E1-07, D6-E1-02 | 3 | A3/A6 | READY (dependency-gated) |
| [D6-E1-09](2026-11-30--d6-e1-09-invocation-custody/CHANGE.md) | Prepare and retain logical read/stage invocations and presented receipts. | D6-E1-07, D6-E1-06, D6-E1-08 | 2 | A4 | READY (dependency-gated) |
| [D6-E1-10](2026-11-30--d6-e1-10-terminal-chain/CHANGE.md) | Freeze actual observed delivery and build immutable body/seal/result chain. | D6-E1-09 | 2 | A4/A5 | READY (dependency-gated) |
| [D6-E1-11](2026-11-30--d6-e1-11-publication-recovery/CHANGE.md) | Authentic historical replay, owner atomic publication and bounded reconciliation. | D6-E1-10, D6-E1-08, D6-E1-06 | 3 | A5/A7 | READY (dependency-gated) |
| [D6-E1-12](2026-11-30--d6-e1-12-native-dispatch/CHANGE.md) | Bounded native transport and one-iteration relay/reconciler with actual settlement custody. | D6-E1-11, D6-E1-05, D6-E1-02 | 2 | A6/A7 | READY (dependency-gated) |
| [D6-E1-13](2026-11-30--d6-e1-13-workflow-profile/CHANGE.md) | Fixed native Workflow and actual Activity adapters with distinct local bundle. | D6-E1-11, D6-E1-12, D6-E1-05 | 3 | A1/A6/A7 | READY (dependency-gated) |
| [D6-E1-14](2026-11-30--d6-e1-14-qualification-harness/CHANGE.md) | Guarded disposable SQL/native target admission, process ownership and lifecycle harness. | D6-E1-04, D6-E1-06, D6-E1-11, D6-E1-13 | 3 | A2/A6/A8 | BLOCKED (H06 correction pending review) |
| [D6-E1-15](2026-11-30--d6-e1-15-sql-proof/CHANGE.md) | Maintained actual PostgreSQL custody, concurrency and publication acceptance suite (A2–A5). | D6-E1-14 | 3 | A2/A3/A4/A5 | BLOCKED (H06 correction pending review) |
| [D6-E1-16](2026-11-30--d6-e1-16-native-joint-proof/CHANGE.md) | Maintained actual Temporal transport, recovery, integrated fixture and compatibility acceptance suite. | D6-E1-15, D6-E1-14 | 3 | A1/A6/A7/A8 | BLOCKED (H06 correction pending review) |

16 Changes / 40 bounded assignments. Only 01 and 02 have no source predecessors; independent READY, commission still separate. No parallel child tasks inside a Change. Cross-Change scheduling: 02 may run alongside 01 with disjoint paths; 03 after 01, 05 after 01/02, 07 after 01/02/03; serialize lockfile/package manifest/registry/migration journal/snapshot and all integration joins across writers. 04 and 05 both touch lockfile, cannot execute concurrent lockfile generation; 07 is independent of 06 and now must join before 06 (actual shared refusal class and types); 08 needs 07/02 and may proceed independently of 06 after those joins; 09 waits 06/08, 10→11→12→13→14→15→16; any overlapping server index/build outputs or shared mutable environment serializes. Actual target and verified predecessor receipts release dependencies, not a whole wave. One parent per Change, one bounded child at a time; no automatic commission of successors. All source joins isolated; no reachable partial runtime in default entrypoints. Estimated implementation effort not measured; no universal full build per task. No queue edit.

## Proof schedule

| Gate | Construction and required evidence owner |
|---|---|
| A1 | 01 codec/goldens, 13 compiled bundle, 16 full import/legacy closure |
| A2 | 02 managed outbox, 03/04 declarations/generation, 15 actual disposable SQL/catalog/competing lease |
| A3 | 07/08 transition kernel, 15 real SQL race/unknown commit and bound-zero, 16 native zero-reservation/lost ACK |
| A4 | 05/06 real fixture authority, 09/10 custody, 15 SQL overlap/presentation and crossed history |
| A5 | 06/10/11 publication, 15 real SQL historical disclosure/rollback, 16 actual native provenance |
| A6 | 12/13/14 native transport/host/setup, 16 actual native request count, raw bytes and context |
| A7 | 11/12/14 reconciliation and lifecycle, 16 same-Run replacement and exact recovery |
| A8 | 14/16 local host and integrated opening/continuation, actual no-provider path and cleanup |

Source join: exact assigned checks, source/postconditions and honest receipt; migrations 04 generated/no-op mandatory before join. 15/16 construct maintained suites and perform only assigned offline checks until separately authorized native qualification. Real PostgreSQL and native evidence essential before final component acceptance; no acceptance waiver. Explicitly admit fresh target per suite, actual disposable DB availability currently unverified. No new ordinary Pod profile. 30 min per suite/12 min scenario, no invented hard crash or retention expiry claim. No automatic provision or destructive cleanup. Joint J1–J4 in permanent QUALIFICATION §3, not D06 construction dependency.

## Readiness boundary

Pass 02 independently closed H01–H05/H07–H09. 01–13 are READY, including dependency-gated 03–13; earlier individual card status wording is historical to the corrected pass-02 candidate, this register and the persisted verdict govern actual readiness. No changes to their individual packets, permanent technical contracts, schema, runtime API or dependency edges in this residual correction. 14–16 corrected proposed H06 closure in CONSTRUCTION §§3,5.2–5.2.2 and affected cards/maps/proofs: fixed SQL-only route and scoped Activity-origin supplier, remove unused beforeStart, exact native recovery observation substitution. Only focused H06 re-review required, not another batch audit. 14–16 remain blocked until independent closure. All three Medium and one Low readiness dispositions retained; six Medium and one Low architectural dispositions retained separately. A1–A8 not run, J1–J4 held. Actual native DB availability is a later proof permission/environment gate. Explicit owner commission separate; 01/02 may dispatch on actual verified target after separate commission, dependency-gated 03–13 release only on exact joins. No new queue or live permission. Source-level proof and actual qualified behavior separate.
