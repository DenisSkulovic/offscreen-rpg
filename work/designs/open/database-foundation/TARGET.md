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

## Schema evolution (implemented; bounded qualification PASS)

[Migration recovery](MIGRATIONS.md) owns the candidate recovery procedure and rolling guard. Compare historical replay to independent declaration-generated DDL on owned disposable PostgreSQL, then construct and verify a version-7 terminal checkpoint derived from the pinned generator with preserved lineage and historical bytes. Require physical equivalence or exact approved SQL-only dispositions, unchanged generation and one additive specimen before unlocking tracked generation. Replace the permanent extraction-era current-schema comparison with a rolling terminal-snapshot guard, keeping historical evidence and deliberate domain regression tests. DBF-H02 is resolved at technical source/native scope at `ca70eeb6fc3062efbea6f7a55b84cb26ed020d94`; see [receipt](MIGRATIONS.md#g1-qualification-receipt-2026-11-29). Only the metadata/guard slice of DBOPS01 is realized here; its release/backfill/interruption obligations remain. Owner acceptance and main integration remain distinct. No executable historical SQL or occupied database changed.

## Permissions, capacity and process lifecycle (selected candidate, evidence-gated)

[Platform boundary](PLATFORM.md) owns the candidate. Retain database/owner `lab` as migration authority and add distinct CNPG-managed `lab_runtime` login, separate migration/runtime projections, effective DML-only ACL verification and no Temporal access. Ordinary separated install refuses legacy/unknown identity. Occupied conversion is a separately authorized maintenance cutover with quiescence, exact custody, old credential invalidation and preserved data; never automatic. Select initial application pool envelope 6 (three SQL processes x2) with single replica and no SQL rollout overlap. Require finite full server/Temporal/auxiliary capacity accounting before admission; no unapproved server or Temporal change. Targeted API/Authority/relay cleanup repairs preserve the existing runtime seams. DBF-H03 remains evidence-gated; verify pinned CNPG credential rotation and actual release capacity before platform readiness, independently of unrelated source construction.

## Qualification and acceptance

[Qualification and defense checkpoint](QUALIFICATION.md) owns the cross-workstream evidence gates, maintained catalogue mapping, acceptance graph and self-review. RUNTIME, MIGRATIONS and PLATFORM own mechanism-specific predicates. The original design investigation was source-only; subsequent bounded runtime and G1 native disposable qualification are recorded in their respective receipts. No protected release mutation was performed. Do not close existing DB10/VER04 obligations from fixture-only proof.

## Owner decisions and next review

Recommend staged ratification of the evolutionary runtime/lifecycle slice, preserving data/history, independent of G1 generator reconstruction and G2 release authority/capacity specimens. The occupied credential transition is material and requires independent design review before its promotion; single-replica/no-overlap policy and temporary refusal of legacy installation are proposed, not owner-approved. See the checkpoint for next decisions and proof conditions. No Change packets, live operations or commission from this dossier.
