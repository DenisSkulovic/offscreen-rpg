# E1 target | candidate and continuation

**Provisional design, not canonical authority.** Read [README](README.md) for boundary and [source landscape](SOURCE-LANDSCAPE.md) for evidence and stable finding IDs. The owner authorized initializing the dossier, not ratification or execution. Resolve open technical decisions in this file in place; keep actual research/proof receipts distinct from proposed behavior.

## Architecture direction and alternatives

Retain PostgreSQL, node-postgres and Drizzle and the existing domain-neutral DB package. It owns configuration, pool/admission, scoped execution, transaction mechanics, outcome classification, migration execution and bounded telemetry. Composition roots own resource lifetime and workload-specific configuration. Domain owners own declarations, authorized queries, atomic commands, consistency and replay policy; schema-only leaves are useful when needed to avoid runtime cycles but not obligatory for every domain. One explicit migration composition registry and ordered application journal. Keep the current physical relational boundary and cross-domain atomic transactions. No reverse dependency on application domains.

| Alternative | Disposition |
| --- | --- |
| Raw pg throughout | Reject: would discard typed declarations/queries and duplicate lifecycle or require broad compatibility changes without a material benefit. |
| Refine existing runtime | Recommended: preserves source/data and addresses actual defects; qualify pinned driver/ORM behavior. |
| Generic repository or ambient unit of work | Reject: hides domain authorization and atomic boundaries; no demonstrated need. |
| Separate database per domain | Defer: cross-domain FKs/transactions currently exist; physical distribution needs a real ownership/deployment problem. |

## Execution contract (selected design candidate)

[Runtime contract](RUNTIME.md) owns the candidate managed execution behavior and proof. Retain the public DB entrypoints, one pool per SQL process, explicit caller-owned transaction composition and existing compatibility seam. Use the existing managed transaction for new SQL-only commands and read-only managed work. Admission owns leases and pre-work refusal; the attempt owns durable outcome, including acknowledged late COMMIT. Correct rollback ownership by phase. No public deadline bypass, new query abstraction or mass migration. DBF-H01 is resolved at candidate-design level, not implemented, defended or qualified. Lifecycle composition-root cleanup is selected in [PLATFORM](PLATFORM.md).

## Schema evolution (selected procedure, evidence-gated)

[Migration recovery](MIGRATIONS.md) owns the candidate recovery procedure and rolling guard. Compare historical replay to independent declaration-generated DDL on owned disposable PostgreSQL, then construct and verify a version-7 terminal checkpoint derived from the pinned generator with preserved lineage and historical bytes. Require physical equivalence or exact approved SQL-only dispositions, unchanged generation and one additive specimen before unlocking tracked generation. Replace the permanent extraction-era current-schema comparison with a rolling terminal-snapshot guard, keeping historical evidence and deliberate domain regression tests. DBF-H02 remains open pending native/pinned-generator evidence; no new history or data mutation has occurred. Transfer only the metadata slice of DBOPS01 at promotion.

## Permissions, capacity and process lifecycle (selected candidate, evidence-gated)

[Platform boundary](PLATFORM.md) owns the candidate. Retain database/owner `lab` as migration authority and add distinct CNPG-managed `lab_runtime` login, separate migration/runtime projections, effective DML-only ACL verification and no Temporal access. Ordinary separated install refuses legacy/unknown identity. Occupied conversion is a separately authorized maintenance cutover with quiescence, exact custody, old credential invalidation and preserved data; never automatic. Select initial application pool envelope 6 (three SQL processes x2) with single replica and no SQL rollout overlap. Require finite full server/Temporal/auxiliary capacity accounting before admission; no unapproved server or Temporal change. Targeted API/Authority/relay cleanup repairs preserve the existing runtime seams. DBF-H03 remains evidence-gated; verify pinned CNPG credential rotation and actual release capacity before platform readiness, independently of unrelated source construction.

## Qualification strategy (not a commissioned test plan)

| Claim | Discriminating evidence, all NOT RUN for E1 |
| --- | --- |
| Outcome fidelity | Normal commit and late acknowledged COMMIT return success with one durable effect; deadline before COMMIT and callback failure roll back; ambiguous COMMIT returns unknown, no retry, tainted client not reused. Fake-clock/controller test plus native state check. |
| Contention and custody | Lock timeout, read-only refusal, serializable/deadlock conflict behavior, bounded admission/late acquisition, close during active work, rollback/reuse, retry bounds and preserved durable invariant. |
| Migration integrity | Replay 25 ordered entries in owned disposable DB; unchanged history hashes; second apply no changes; competing lock refusal; failed DDL rollback; wrong applied prefix/hash refusal; terminal catalog/declaration comparison and additive generation/apply specimen. |
| Permission boundary | Correct role/database/credential assignment, runtime DML works, runtime DDL/ledger/role/cross-tenant and Temporal access refuse, owner migration succeeds, existing durable data preserved; occupied and fresh paths explicitly distinguished. |
| Capacity and observability | Bound configured aggregate demand to selected server capacity/reserve; observe actual connections and relevant redacted pool/transaction/migration signals without claiming infrastructure metrics certify application correctness. |

Reuse existing component tests, graph guard and maintained verification suite; refresh VER04/DB10 transferred obligations. Distinguish construction, component native and actual platform qualification; use owned disposable resource and exact revision/commands/fixtures/predicates/deadlines/cleanup when the design is frozen. Heavy live verification requires owner authorization. No protected database access, provider spend, or shared platform mutation is authorized here. VER05/backup/HA and unrelated native obligations remain separate.

## Owner decisions and next review

Two scope recommendations, not yet explicit owner ratification: preserve existing data/history for E1 rather than a clean-slate product database; include release role separation as an independent workstream with explicit transition gate. Future product schema retention is a separate decision. Do not ask for preferences about settled driver, transaction primitives or other ordinary engineering choices.

Next session order: (1) runtime outcome mechanism and specimen design recorded in [RUNTIME](RUNTIME.md); (2) selected recovery procedure in [MIGRATIONS](MIGRATIONS.md); native/pinned-generator evidence remains gated; (3) candidate role separation, cutover and capacity/lifecycle recorded in [PLATFORM](PLATFORM.md); pinned capacity and occupied rotation remain evidence-gated; (4) consolidate only affected acceptance and self-defense, decide whether any selected change is material new architecture requiring independent review, obtain owner ratification; (5) promote selected guarantees, reconcile permanent owners/related backlog, prepare bounded Change batch and review readiness. Continue independent work if one area is gated. Do not dispatch from this dossier. No new framework, speculative future feature design or unnecessary ceremony.
