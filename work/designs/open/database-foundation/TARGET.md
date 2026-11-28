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

## Provisional execution contract

- One pool per SQL-capable process/configuration, not per request or domain; app owns shutdown and partial-start cleanup. No SQL access for deterministic Workflows or SQL-free executor roles. New domain work uses managed execution where appropriate; existing direct `db` remains explicit legacy/third-party compatibility. Do not label direct operations admission-controlled.
- Transaction owner composes SQL-only functions with an explicit transaction handle, no hidden nested pool/ambient transaction. No provider/Temporal/S3/email/network effects in retryable callbacks. Default no retry; explicit bounded serialization/deadlock retry only with confirmed rollback and safe callback/stable identity. Preserve domain errors, lock order, ownership predicates, accounting and idempotency. A transaction callback must not escape its handle or launch unawaited work.
- **H01 resolution criterion:** pre-COMMIT timeout refuses and rolls back; a definitive acknowledged COMMIT returns the committed outcome even if late; ambiguous acknowledgment is commit-unknown, discard client and never blindly retry; definitive failure remains failure. Admission cleanup never rewrites a known durable outcome. No claim of hard cancellation of arbitrary JavaScript or SQL merely because a timer elapsed.
- Open implementation design: trace separate acquire/total deadlines and raw `withClient` callback behavior; choose the smallest internal mechanism distinguishing transaction completion from ordinary callback expiry, keeping existing public compatibility and independent telemetry. Check callback/cleanup error precedence, nested transaction handle capabilities, retries and close under late acquisition. Do not delegate this decision to executor. Confirm with pinned Drizzle/pg source as needed and a discriminating fake-clock specimen through actual admission.

## Schema evolution

Preserve all historical application SQL, journal order/timestamps/hashes and applied rows. Historical generator metadata is distinct from the live ledger. Do not disable the generation guard or merely rename/copy the synthetic snapshot to terminal idx 24. Reconstruct historical schema in an isolated owned PostgreSQL instance; compare declaration-representable shape against catalog truth (including defaults, constraints, types, FKs, indexes and predicates), inventory any intentional SQL-only objects and discrepancy disposition. Establish compatible terminal metadata using pinned Drizzle tooling only after that comparison. No changes to existing durable state. Prove unchanged declarations yield no DDL and a disposable additive specimen generates exactly intended DDL, applies once and has expected catalog/ledger. Keep migration-review guard and forward compatibility/roll-forward rules.

Open design: inspect pinned Kit 0.31.10 snapshot format, introspection/generation behavior, chain/previous ID requirements and canonicalization. Determine precise offline and native specimen, allowed metadata changes and robust comparison (avoid pretending generator equivalence proves every physical invariant). A material schema discrepancy must be resolved or excluded explicitly before generation is unlocked. Reconcile DBOPS01 recovery ownership; leave general mixed-version deployment, backfill and nontransactional DDL there unless explicitly selected.

## Permissions and capacity

Target two application authorities: migration/schema owner and non-owner runtime with necessary DML and sequence privileges, no schema creation, migration-ledger mutation or role administration. Preserve legitimate domain operations, identity and financial guards. Physical dev tenant boundary and separate Temporal stores remain. Do not equate app-level user ownership with PostgreSQL role isolation.

Open design: inspect release credential custody, current effective grants and owner-dependent release/diagnostic/operations consumers; choose fresh and occupied transition separately. Specify exact target role/database/secret identities, existing-object and future-object privileges, ledger/gate restrictions, no foreign membership, effective access/refusal, quiescence and credential rollout/recovery with no data destruction. Existing owner credential may remain restricted to migrator if justified; never distribute it to runtime. Reuse established native owner adapters and reconcile E2 PG01 rather than invent a competing writer. If occupied transition cannot be safely bounded, recommend independent gate/evolution explicitly; existing release may not be relabeled as separated.

Determine max connections, reserved/non-app demand (including Temporal and monitoring), SQL role pool ceilings, migration/operator reserve, replica maximums and actual observations. Choose explicit release configuration and admission/refusal proportional to current topology; no arbitrary pooler or capacity expansion. The observed reference 20 vs nominal application pool max 15 is a prompt to measure, not proof of saturation.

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

Next session order: (1) re-pin source and resolve H01 completion mechanism with concrete specimen; (2) settle metadata recovery algorithm and proof from version-matched tool behavior; (3) settle release privilege transition and capacity, accounting for concurrent E2; (4) consolidate only affected acceptance and self-defense, decide whether any selected change is material new architecture requiring independent review, obtain owner ratification; (5) promote selected guarantees, reconcile permanent owners/related backlog, prepare bounded Change batch and review readiness. Continue independent work if one area is gated. Do not dispatch from this dossier. No new framework, speculative future feature design or unnecessary ceremony.
