# Independent corrective implementation-readiness verdict | FPC-D02 Library and Workbench E1

**Verdict: READY.** All seven original High construction-readiness findings are closed. No remaining Critical or High finding. Architecture remains owner-ratified and DEFENDED. This is a construction-readiness verdict, not implementation commission, source acceptance, native qualification, or permission to operate live resources.

## 1. Review identity and authority

- Date: 2026-11-30 (Europe/Vilnius).
- Repository: `DenisSkulovic/offscreen-rpg`; integration/planning branch: `main`.
- Frozen corrective candidate: [`2d7886884dd07a0ce4da53d718d4e4934b8538b7`](https://github.com/DenisSkulovic/offscreen-rpg/commit/2d7886884dd07a0ce4da53d718d4e4934b8538b7).
- Initially observed remote main: `0de76fc3ac46471cca3ef160228429b3450009e3`. One subsequent commit relative to the candidate, adding the Storyteller architecture committee verdict only.
- Final observed remote main: [`a294e7d67555bc5e4796f77f3165c45e06264467`](https://github.com/DenisSkulovic/offscreen-rpg/commit/a294e7d67555bc5e4796f77f3165c45e06264467). [Comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/2d7886884dd07a0ce4da53d718d4e4934b8538b7...a294e7d67555bc5e4796f77f3165c45e06264467): ahead by three commits, behind by zero; 21 changed paths, covering Storyteller Mission, Player Experience Renewal, portfolio/status records and daily session minutes. No D02 construction, canonical Library, affected source or governing-instruction path changed. Preserve those concurrent changes.
- Original candidate: `772659577d5bba58292066afa5f55b396643cf31`. Reused the persisted [readiness-01.md](readiness-01.md), not a newly invented comprehensive review. Original disposition: PLANNER-BLOCKED, 0 Critical, 7 High; 04/06/08/11 already READY (dependency-gated).
- Ratified component architecture: `569841a32c7db72fb5f033e7d5916f56961b9d35`. Canonical promotion: `772659577d5bba58292066afa5f55b396643cf31`.
- Planner's correction baseline recorded in the packet: `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`; the reviewed candidate is the later persisted correction above, not that planning baseline.
- Accepted D01 source dependency: `c9216b2cd91ca466f033334b61a69f89b960ec99`, DV-A1–A7 PASS in its accepted record. This does not constitute D02 native proof.
- Scope: H01–H07, their affected canonical owners, common construction/proof/source map, changed task cards, downstream consumers and discriminators. 12 Changes / 43 task cards retained. No re-adjudication of the ratified architecture, unaffected original findings, other designs, or real integration holds.
- Authority: independent read-only review. No implementation, GitHub writes, local repository changes, paid calls, live database/storage/cluster operation, or native qualification commissioned.

Current root `AGENTS.md` and `CHATGPT.md`, applicable independent review/readiness, work authority, session and engineering knowledge guidance were consulted. Construction readiness, commissioning, dependency release, acceptance, and live-operation permission remain distinct. The repository was accessed through its read-only GitHub connector, not a local worktree. No claim is made about local dirty paths or worktree state. The original-to-corrective comparison spans 250 commits and returned a 300-file capped listing; it is not an exhaustive historical diff. Relevant current source and the actual correction were inspected at the frozen SHA, and the short final candidate-to-main comparison was checked separately. Do not treat the planner's historical drift summary as a replacement for the custodian's local reconciliation.

## 2. Executive disposition

| Measure | Result |
| --- | ---: |
| Original High findings reviewed | 7 |
| Closed High findings | 7 |
| Remaining High | 0 |
| Remaining Critical | 0 |
| READY, no source predecessor | 1 |
| READY, dependency-gated | 11 |
| Preserved Changes / task cards | 12 / 43 |
| D02 executable acceptance gates run | 0 |

The corrections are concrete enough to be implemented by bounded workers without choosing the architecture, transaction semantics, representation, transport strategy, accounting model, or native proof methodology. Source compilation, exact installed upstream compatibility, generated SQL/snapshot/catalog verification, and executed proof remain assigned construction/acceptance obligations, not missing planner decisions. An actual contradiction at those gates must stop the affected work and return exact evidence; the workers must not silently choose another mechanism.

## 3. Corrective findings

Repository paths in this verdict are root-relative unless linked relative to this verdict. The primary evidence is the frozen `packages/domain/library/CONTRACT.md`, `packages/domain/library/SCHEMA.md`, and `work/changes/open/library-and-workbench/{README,CONSTRUCTION,SOURCE-MAP,PROOF}.md`, together with the affected per-Change records and task cards.

### LIB-E1-IR-H01 | Exact portable and trusted authority ABI, assembly, safe replay/recovery

**Disposition: CLOSED (previous High).**

**Evidence:** canonical CONTRACT §§2, 4, 5 and especially §5.1; shared CONSTRUCTION §1.1 and authority/custody construction sections; PROOF §3.1 and LIB-A1/A2/A3/A4/A5 discriminators. Affected ownership: 01 T02–T04, 03 T01/T03/T04, 07 T03/T04, 09 T02/T03, 10 T02–T04; 04, 05, 06, 08 and 11 consume those contracts.

The correction makes the formerly incomplete ABI an actual construction contract. It supplies concrete portable shelf, descriptor, cursor/page, range/slice, read, compare, artifact and receipt types with explicit nominal identities, alongside exact trusted positive-authority bindings and factory inputs. The portable surface accepts decoded JSON only. The server owns bounded synchronous defensive capture before reflection, validation, asynchronous work or SQL/origin effects. Proxy detection using Node `types.isProxy`, rejection of accessors, cycles, unsupported/exotic objects and malformed arrays, and copying admitted inputs close the distinction between portable validation and trusted server ingress. This agrees with actual D01 `model.ts` (`rejectProxyAndNativeBrands`, plain readonly `RevisionRef` identity fields and its content union); no portable Node or storage capability is required.

Historical replay is no longer synonymous with a current-head read or an adoption retry. `checkHistoricalAdoption` and `readAdoption` bind the exact historical scene, preparation/result/receipt, admitted root and member association in a read-only snapshot, while still requiring current authorization. An exact historic selection can survive later head changes; an unrelated scene/root/receipt cannot establish it. Mutation replay has discriminated applied, discarded and superseded outcomes. Active artifact disclosure needs the current authorized open stage and exact active version; discarded/superseded projections carry only invocation identity and disposition, not stale private content or handles. Terminal/foreign cases are concealed. Recovery uses the original invocation identity and digest with a trusted executor context and immutable stopped-holder evidence; it does not mint a new invocation or infer holder death from elapsed time. The contract distinguishes returned from explicitly verified stopped holders and retains quarantine rather than allowing uncertain side effects to become a new operation.

Factory assembly has an explicit source owner: 03 establishes authority/context and namespace resolver, 04/05/06/08 supply actual component builders, 09 T02 owns final server service assembly and T03 checks it. No import from a future, unjoined feature is needed to finish 01 or 03. The final factory owns its namespace handlers, drains admitted work on close and does not take ownership of the supplied Database. The private fixture consumes the compiled public server interface, not private source modules or a competing authority implementation.

**Discriminator:** reject a substituted binding, wrong scene or root, stale version, forged historical receipt, mutated original input, hostile object and unsupported portable import; permit the exact authorized historical receipt after a head advance and only the permitted current receipt projection. Recovery without exact returned/stopped-holder authority must not perform an effect. Factory closure is proven through compiled composition, not by checking a type declaration alone. These are assigned, not yet executed.

**Residual release conditions:** 03, 07, 09 and 10 receive the actual accepted predecessor interfaces and compile against them; 11 proves joined composition. No new architecture decision is delegated. Closure is justified at planning scope.

### LIB-E1-IR-H02 | Pinned Drizzle/Kit collation, migration identity, lossless original input and SQL types

**Disposition: CLOSED (previous High).**

**Evidence:** SCHEMA §2.2, exact table/constraint definitions and §4; CONSTRUCTION §1.1; 02 T01–T04, with affected 01 codecs and 03/05/07/09 persistence consumers; PROOF LIB-A1 and LIB-A7; actual Drizzle/Kit upstream implementation and local migration tooling described below.

The correction fixes the path representation at the schema owner, not in an untracked hand-edited migration. The `customType` dataType is `text COLLATE "C"` for the three affected path columns. Exact SQL type/snapshot representation and native PostgreSQL catalog collation checks are required. The selected scoped unique/FK/index relationships, partial predicates, and UTF-8 ordering are to be preserved. The registry remains the exact 20 D02 tables, with explicit membership and a single reviewed additive migration/journal/snapshot identity.

**Independently inspected pinned source, not planner assertion:**

| Upstream source | Actual mechanism |
| --- | --- |
| [ORM 0.45.2 `drizzle-orm/src/pg-core/columns/custom.ts`](https://github.com/drizzle-team/drizzle-orm/blob/0.45.2/drizzle-orm/src/pg-core/columns/custom.ts), blob `f4f622ff68a61cc1f19612ca86a1f4427311b927`, lines 59–87 | Builder stores the custom SQL name from `dataType`; `getSQLType()` returns that name. Default value mapping does not require an invented custom codec. |
| [Kit 0.31.10 `drizzle-kit/src/serializer/pgSerializer.ts`](https://github.com/drizzle-team/drizzle-orm/blob/drizzle-kit%400.31.10/drizzle-kit/src/serializer/pgSerializer.ts), blob `9633908549b4e2241493e43016741d57f7daf6d3`, lines 182–185 | The column's SQL type is read from `getSQLType()` into serialized schema data. |
| [Kit 0.31.10 `drizzle-kit/src/sqlgenerator.ts`](https://github.com/drizzle-team/drizzle-orm/blob/drizzle-kit%400.31.10/drizzle-kit/src/sqlgenerator.ts), blob `64d3c4063cd8e806ad3e0df3ea9326c47d247fca`, `parseType` around lines 95–145 and `PgCreateTableConvertor` around line 385 onward | The recognized native-type-prefix path includes `text`; the type is emitted in the create-column SQL without inventing a separately quoted user type. Thus the collation-bearing text declaration has a source-supported route through serialization and SQL generation. |

The actual repository `tools/db-migrations` scripts include scratch no-op generation and fresh snapshot checks. Its canonical snapshot utility removes only root `id` and `prevId`, not column semantics. The construction gate must compare the exact generated SQL and snapshot, confirm registry identity and unchanged migration history, and later check `pg_attribute`, `pg_collation`, index collation and `pg_get_indexdef` on the owned UTF-8 PostgreSQL target. This combination is materially stronger than a successful `tsc` or a hand-checked DDL excerpt. Upstream code establishes feasibility; installed package equality, generator output, and database catalog equality are still NOT RUN.

Original canonical requests are stored as lossless canonical text, not PostgreSQL `jsonb` values: mutation/opening/reference/preparation `request_canonical`, budget `binding_canonical`, and corresponding fixture intent/body/result originals. This avoids PostgreSQL JSONB's inability to hold decoded U+0000 while preserving the escaped JSON spelling and literal backslash sequence distinctly. The worker must reconstruct exact typed values and canonical bytes, not use JSONB pretty-printing, SQL casts, or digest equality as a substitute for original-byte equality. NUL-free indexed/text metadata and bounded JSONB remain appropriately restricted. Generations and byte counters use exact bigint storage with explicit conversion/bounds; ordinal/fence and other bounded quantities have their integer contracts; logical bigint representation uses decimal strings. The correction specifies explicit null-pair constraints rather than relying on SQL's nullable CHECK behavior.

**Discriminator:** actual path declarations, generated snapshot and native column/index collations agree; omitted or substituted registry relation and non-additive migration fail; scratch generation is a no-op; fresh snapshot has the expected canonical identity. Original U+0000 versus literal backslash-u0000 round-trip and replay remain distinct. Out-of-domain integers, invalid metadata and mismatched original bytes fail. Closure does not assume any of these future tests already passed.

### LIB-E1-IR-H03 | Original operation reservation, charge and namespace commitments

**Disposition: CLOSED (previous High).**

**Evidence:** SCHEMA §4.1 (O/Q/C0/OR/B/PR and namespace); CONTRACT §§4–5.1; CONSTRUCTION capacity and transaction custody; PROOF §3.1 fixed vectors and LIB-A2/A3/A4/A5/A6. Primary affected work: 03 T02/T04, 05 T01–T04, 07 and 09 preparation/settlement, with 01 commitment implementation and 10 fixture consumers. 04 retains its source gate to these exact contracts.

Opening now carries one original pre-effect identity, reserved genesis/set/story attachment and grants; the original operation reservation does not acquire a later admitted root as a new identity. The opening and operation groups are charged atomically at the pre-effect boundary using the specified immutable originals. Operation charging uses the operation key; opening/reference charges use their exact intent keys. Admission compares the same OR/B charge and original canonical input, not a regenerated key. A same-key changed-input replay conflicts without writing/charging anew. The continuation original C0 and exact existing view/grant binding are explicit; the operation reservation and charge, and exactly one stage, share the admission transaction. Failed/losing intents remain accounted; retries do not reclaim or duplicate quota.

The namespace commitment is not merely inferred from a current root. It is carried in passage reservation/preparation commitments and the relevant immutable scope/digest relationships, with mutation, reference and opening consumers comparing the durable binding. PR includes the exact original selection/body/result/seal and reserved future identities. Prepared adoption is bound to the committed result and preparation, not a newly computed operation key. Existing original mutation commitment semantics are retained. The change fixes the defect without replacing the authorized history or publication model.

**Discriminator:** original-byte replay and corresponding golden commitments, exact same opening charge across pre-admission and later admission, competing/mismatching originals without effect or additional charge, continuation identity isolation, same-key/same-request one stage, namespace mismatch before origin, and exact passage preparation/result/selection binding. PROOF §3.1 supplies literal synthetic tuples and expected digests, including changed-field and wrong-tag cases. These vectors were inspected as assigned independent test expectations; this reviewer has not run the implementation or recomputed the entire golden suite. 01 T04 and 11 T02 own the applicable executable checks, and 10 T03 owns its fixture body/result vectors.

### LIB-E1-IR-H04 | Pinned S3/Smithy transport and real settlement

**Disposition: CLOSED (previous High).**

**Evidence:** CONSTRUCTION §3.1; 03 T03 namespace/transport and T04 custody; 04–09 effect consumers; 12 native harness; actual repository D01 and object-storage code, lockfile, and pinned external sources. No dependence on an inferred meaning of a timeout option.

| Upstream source independently retrieved | Actual relevant behavior |
| --- | --- |
| [AWS SDK v3.922.0 `clients/client-s3/src/S3Client.ts`](https://github.com/aws/aws-sdk-js-v3/blob/v3.922.0/clients/client-s3/src/S3Client.ts), blob `cbda19b3b90d8d5ac18f65bd7c7cc501642f1380`, around lines 610 and 756 | Request handler and max-attempts configuration are available. |
| [AWS SDK v3.922.0 `clients/client-s3/src/runtimeConfig.ts`](https://github.com/aws/aws-sdk-js-v3/blob/v3.922.0/clients/client-s3/src/runtimeConfig.ts), blob `b95a8e43c9c1e64c0de739015382af1d55c4d908`, around lines 67 and 75 | Consumes the supplied maxAttempts and passes the supplied handler/config through handler creation. |
| [Smithy `@smithy/node-http-handler@4.14.2` options](https://github.com/smithy-lang/smithy-typescript/blob/%40smithy/node-http-handler%404.14.2/packages/types/src/http/httpHandlerInitialization.ts), blob `2ce445d5a8bc97d80bb1496d80f7458c803347ef`, lines 31–55 | Distinct connection, request and socket timeouts and explicit throw-on-request-timeout are specified. |
| [Smithy `node-http-handler.ts`](https://github.com/smithy-lang/smithy-typescript/blob/%40smithy/node-http-handler%404.14.2/packages/node-http-handler/src/node-http-handler.ts), blob `5fc87c6aad9531c0c779026ce791c4139046e82a`, lines 57–69, 175–190, 265–267, 299–315 | `create` preserves an actual handler instance; response resolution is not full-body completion. Request timer clearing follows write-request-body settlement; independent timeout hooks are registered. |
| [Smithy `set-request-timeout.ts`](https://github.com/smithy-lang/smithy-typescript/blob/%40smithy/node-http-handler%404.14.2/packages/node-http-handler/src/set-request-timeout.ts), blob `a698ff525fb93f4df2a7a9b9945abd18dd15ca69`, lines 16–34 | With the explicit throw flag, the timeout destroys the request and rejects; warning-only behavior is not used. |
| [Smithy `set-socket-timeout.ts`](https://github.com/smithy-lang/smithy-typescript/blob/%40smithy/node-http-handler%404.14.2/packages/node-http-handler/src/set-socket-timeout.ts), blob `893c2246a3bb83617a33f574dc7d517d7e3f5b70`, lines 25–46, 51–68 | Captures response; destroys incomplete response/request on inactivity and rejects, whereas already complete body remains readable. At the selected 5s timeout registration is immediate, not deferred. Socket listener is removed on close. |

The frozen repository lockfile contains the selected SDK 3.922.0 and Smithy handler 4.14.2 entries. Actual `S3ObjectStorageConfig` supports injected client composition, and the actual `get` awaits bounded body reading. The actual object-storage `object-storage.ts` `readAsyncChunks` awaits iterator reads and cleanup; the D01 admission wrapper holds its four permits through the actual operation settlement. Those are source-level compatible interfaces; no private D01 runner was executed or assumed to have been inspected.

The selected trusted namespace factory owns one handler/client/service per verified scope with explicit credentials and `maxAttempts:1`, connection timeout 2000ms, request timeout 5000ms, socket timeout 5000ms and `throwOnRequestTimeout:true`. No fallback namespace/client, hidden automatic retries, or arbitrary replacement of the actual D01 operation. Source inspection confirms the selected mechanism supports failure on stalled connection/response/body inactivity. It does NOT prove a five-second absolute streaming deadline. The packet correctly separates trickling body progress, bounded bytes, inactivity, actual settlement, and outer test/process deadlines. A timeout does not imply a write did not commit, and a caller race or timeout cannot release a still-running D01 operation as if it settled.

**Discriminator:** loopback tests include connection/response/body stall, progress beyond five seconds, bounded body/error/cancellation behavior, real origin request and terminal-event counts, four held permits and fifth busy, uncertain PUT response loss without a second automatic PUT, and subsequent exact authorized reconciliation. Hold charge and permit until the applicable actual settlement/recovery rule. No paid call, external service, or live native run needed to construct the loopback tests. 03 T03 owns actual pinned compilation and loopback evidence; 12 owns the maintained native route. The remaining empirical checks are appropriately assigned, so H04 is closed for readiness.

### LIB-E1-IR-H05 | Singleton-first fixture allocation and retained capacity

**Disposition: CLOSED (previous High).**

**Evidence:** PROOF §1.1, fixture accounting and LIB-A6 discriminators; CONSTRUCTION transaction/capacity ownership; 10 T01–T04 and 12 T03. The selected private fixture is not production authority.

The fixture's single allocation row (`id=1`) is locked FIRST with FOR UPDATE on every allocation-capable path, including later materialization. A path proven existing-only does not later acquire that earlier lock. Follow the selected singleton/owner/intent/campaign/operation/issuer and D02 ordering, with budget lock last in the actual D02 transaction. Operation-scoped counted limits serialize on the operation row. Existing original keys are compared first; losing/failed allocations that were already made remain counted; a prospective denial before allocation does not produce an allocation row or effect. Any rollback removes both allocation and corresponding charge. A duplicate consumes zero new capacity. The singleton prevents different owners from simultaneously passing the same remaining global slot/byte test; a per-owner mutex alone would not have done so.

Independently checked the stated conservative fixture arithmetic in KiB: 20 × 2048 retained intents + 12 × 1776 operation groups + 4 × 64 campaign rows + 8 × 16 owner rows + 128 × 16 permission rows + 4 singleton = 64,708 KiB. Operation group 1776 = 64 + 128 + 1024 + 512 + 32 + 16. The total is 828 KiB below the 65,536 KiB cap. This is the selected logical retained accounting envelope, not a claim about physical PostgreSQL disk/WAL consumption. The runtime accounting must enforce every constituent reservation and per-operation bound; unused allocation does not become implicit credit for another owner.

**Discriminator:** two different owners racing for the final global slot, separate race on reduced immutable byte capacity, per-operation limit races, losing/failed retained usage, replay without a new charge, rollback of row and charge, and settlement while no additional allocation capacity remains. These have distinct proof observables and owner cards. The gate does not require the fixture to be implemented before it is judged constructible.

### LIB-E1-IR-H06 | Clean build, private fixture compilation and executable composition

**Disposition: CLOSED (previous High).**

**Evidence:** CONSTRUCTION §1.1, package layout and SOURCE-MAP; 01 T01–T04; 09 T02/T03 final assembly; 10 T01/T04 private fixture; 11 T01/T02 clean-build, package and proof closure; 12 compiled harness. Actual existing D01 package/config, DB public package export map and Database creation/close API, migration scripts, and Turbo build graph were inspected.

Initial production contract scaffold is private ESM/NodeNext, with exact contracts/server/persistence exports, src root and dist output. Dependencies and pinned runtime/dev tools are explicit. The initial server exports only the allowed implemented commitment/error surface; final factory ownership belongs to 09, not 01. Private fixture source under `test` has its own tsconfig/root/output and emits to `test-dist/fixtures`; it is not an exported package entry or production dependency. Fixture compile is explicit after real package build, not assumed from Turbo's dist-only cache outputs. The actual Turbo build graph supplies prerequisite builds through `^build`; the packet no longer expects a dirty checkout or coincidental pre-existing generated output to prove composition.

The actual `@offscreen/db` package exports `dist/src` public modules and the `./migrate` entry; `createDatabase(config,onBackgroundError,observer?)` constructs the actual managed pool/Database and supports close. The synthetic unused loopback configuration in the offline composition test is for construction only and must not connect. Fixture code imports compiled public server/contract/persistence entries, not relative internal source or the public package under test through a test alias. The final executable test assembles the actual factory plus the row-backed fixture port using the actual DB type and closes them, so an erased type-only exercise cannot satisfy this obligation. Registry/clean build and negative import/package-boundary proof have named owners; native harness invocation targets the actual compiled entry.

**Discriminator:** clean output from actual prerequisite builds; explicit private fixture compile; allowed public import success, forbidden private/public-activation import failure; actual factory/fixture composition and disposal without database connection; exact registry identity and no-op/fresh migration checks. No unresolved production source dependency or private runtime import is handed to implementation agents as a design problem. Installation, compilation and execution remain future gates.

### LIB-E1-IR-H07 | Native owned target, synchronization, failure, resource and restart custody

**Disposition: CLOSED (previous High).**

**Evidence:** CONSTRUCTION §§5.1–5.2; PROOF LIB-A2–A8 and fixture fault/barrier rules; 10 T04 private composition/fault-controller; 12 T01–T04. Independently checked actual managed Database configuration entry, transaction method, DatabaseTransactionError constructor/category and public `applyMigrations` route. No actual environment was contacted.

Target validation has an explicit manifest and exact receipt/permission scope. PostgreSQL verification includes container identity and namespace, DB and role identities, server version, UTF-8, database OID and system identifier through read-only checks before migration or mutable proof. It uses actual managed configuration and public migration entry, not an invented raw-pool injection. Storage/cluster verification includes context, kube-system namespace identity, workload/pod, PVC/PV ownership and an owned port-forward with verified endpoint; a restart preserves storage and is a guarded, separate allowed operation with UID/resourceVersion tests. Original scope and manifest commitments remain immutable. A resume is based on the verified journal and stopped-holder receipt, not elapsed time or a bare PID. Unknown holder state refuses rather than permitting a new competing process. Credential and receipt file bounds/permissions, exact names and permissions, cleanup as separate authorized activity, and owned-resource-only deletion prevent a general-purpose destructive proof runner.

Fault injection wraps the actual Database transaction with before-call and after-real-commit gates, and tracks invocation identity/transaction context. Simulated caller ACK loss after a real commit is explicitly distinguished from a real driver transport loss. The actual public `DatabaseTransactionError` category `commit-unknown` is a viable construction boundary; an in-transaction injected caller failure is a real rollback discriminator. The design no longer requires access to private pool internals. Effect observations use actual handler start/settled/body terminal evidence, and deterministic barriers occur before permit delivery/dispatch, after actual origin I/O before settlement, and before the final authorization snapshot; no sleep-based inference proves a race. Two-session lock and release checks distinguish blocking, rollback and visibility outcomes. The supervisor owns exact child processes, verifies exit before issuing stopped-holder evidence, caps receipts, retains journal and stops/kills only owned children. It does not interpret a deadline as a successful proof or safe absence of effects.

The bounded stress plan separates legal reachable reference cardinality (2048 born slots) from defensive physical envelope (16,384 slots × 64 versions = 1,048,576 rows); the latter is not claimed to be a reachable product state. The packet fixes insertion batches (512), periodic checks (4096 rows), PostgreSQL memory ceiling (2 GiB), free-space floor (8 GiB), growth stop (6 GiB), storage envelope (768 MiB and 2 GiB PVC), stress deadline (15 min) and total run deadline (45 min), with 15-second barriers. Insufficient owned resources or incomplete proof must hold qualification rather than relax a discriminator. The maintained executable route and source ownership are defined; neither a provisioned cluster nor a run is a construction prerequisite.

**Discriminator:** refuse wrong manifest/namespace/role/UID/digest before effect, reject unauthorized restart/cleanup, prove two-session blocking and exact before/after commit outcomes, zero origin on lost permit ACK, actual origin settlement before release, rollback of adoption caller, exact stopped-holder restart and old/new pod custody, resource-bound stop and retained uncertainty, and full native source/target/evidence receipt. These cases are assigned, not passed.

**Nonblocking execution note:** apply the selected overall monotonic deadline to preflight subprocesses and read-only identity probes as well as worker waits (including any synchronous subprocess invocation). A blocked synchronous call must not evade the run ceiling. On resume after a permitted pod replacement, verify the recorded successor identity against the original manifest and journal; do not silently accept a changed target. These are direct consequences of the already selected bound/identity policy, not new planner decisions. Native harness owners 12 T01–T04 should enforce them; `test/NATIVE.md` documents the operating boundary. If the constructed harness cannot enforce these constraints, its source/qualification gate fails. This note does not close any future runtime test.

## 4. Affected Change dispositions and actual release conditions

`READY (DG)` means the packet is ready for construction but its listed predecessors must be joined/accepted with the exact source postconditions before release. It does not mean they are already present, or that commissioning has occurred. The four previous READY (DG) dispositions are preserved unchanged, with the corrected predecessor interfaces now resolved.

| Change | Cards | Source predecessors | Previous | Corrective verdict | Required postcondition / principal correction |
| --- | ---: | --- | --- | --- | --- |
| LIB-E1-01 Package contracts | 4 | none | BLOCKED H01/H06 | READY | Portable DTO validation, independent commitment vectors, correct initial package and allowed exports. |
| LIB-E1-02 Persistence | 4 | 01 | BLOCKED H02 | READY (DG) | Exact 20-table schema, identity, pinned collation generation/snapshot and lossless canonical input. |
| LIB-E1-03 Transaction custody | 4 | 01, 02 | BLOCKED H01/H03/H04 | READY (DG) | Exact authority ABI, managed policies, immutable scope/charge and actual bounded transport/recovery. |
| LIB-E1-04 Reference releases | 4 | 03 | READY (DG) | READY (DG), preserved | Trusted genesis/successor/revocation consumes corrected authority, namespace and original intent/capacity. |
| LIB-E1-05 Opening admission | 4 | 03, 04 | BLOCKED H03 | READY (DG) | Original scope and dual charge; SQL verification, one stage and correct replay. |
| LIB-E1-06 Navigation | 4 | 03, 05 | READY (DG) | READY (DG), preserved | Exact selected membership, portable results, post-I/O authorization and private artifact inspection. |
| LIB-E1-07 Workbench mutation | 4 | 03, 05, 06 | BLOCKED H01 | READY (DG) | Issued invocation, exact original pending custody, safe historical/private receipt projection and recovery. |
| LIB-E1-08 Seal | 2 | 07 | READY (DG) | READY (DG), preserved | Exact body-bound candidates and evidence, no scratch/later edit. |
| LIB-E1-09 Prepared adoption | 3 | 05, 07, 08 | BLOCKED H01/H03 | READY (DG) | Original passage/namespace commitment, transaction-local root/receipt and historical read, final factory assembly. |
| LIB-E1-10 Fixture authority | 4 | 03, 05, 06, 07, 08, 09 | BLOCKED H05/H06 | READY (DG) | Private bounded fixture, gate-first accounting, compiled actual port, selector and fault controller. |
| LIB-E1-11 Joint offline | 2 | 01–10 | READY (DG) | READY (DG), preserved | Joined package/registry/negative tests with clean build and compiled composition. |
| LIB-E1-12 Native harness | 4 | 10, 11 | BLOCKED H07 | READY (DG) | Construct owned-target-only executable maintained proof, not execute live qualification. |

All affected task cards retain bounded ownership and serial execution within each Change. No expansion of the task graph, task count, supported architecture or runtime activation is required. The actual group dependency DAG remains normative; the effective local critical path is ordered through 01–12 by these dependencies. Neighboring Designs can proceed independently, subject to serialized shared registry, journal, telemetry and lockfile ownership and ordinary seam reconciliation.

## 5. Proof and source gates

| Gate | Review disposition | Actual execution status |
| --- | --- | --- |
| LIB-A1 | Exact DTO/commitment/package discriminators assigned; corrected routes supported | NOT RUN |
| LIB-A2 | Selected-root metadata, bounded navigation, authorized read/compare and final post-I/O authorization discrimination assigned | NOT RUN |
| LIB-A3 | Opening/reference pre-effect reservation, exact immutable scope, original identity, crash/ACK-loss and bounded attempts discrimination assigned | NOT RUN |
| LIB-A4 | Issued mutation identity, original-input/fence comparison, concurrent reservations, private receipt/settlement/recovery and seal discrimination assigned | NOT RUN |
| LIB-A5 | Exact seal/preparation/adoption/historical association and transaction rollback discriminators assigned | NOT RUN |
| LIB-A6 | Retained capacity and concurrency discrimination assigned | NOT RUN |
| LIB-A7 | Registry/migration/schema/catalog and bounded stress discrimination assigned | NOT RUN |
| LIB-A8 | Maintained owned-target joined native proof and restart custody assigned | NOT RUN |

This table summarizes affected proof themes, not a renumbering or amendment of the normative PROOF gate definitions; exact named cases and their assigned owners in PROOF govern. Installed pinned dependency verification, generated output, offline build/tests, native catalog/SQL and actual failure/restart tests remain open execution obligations. No generated SQL was run or inspected as generated output, no package build or tests executed, and no native proof attempted in this review. D01 accepted evidence is not substituted for D02 actual tests. Never classify source inspection, a planner golden vector or an offline compile as native PASS.

01–09 construct the actual D02 package without consumer activation; 10 constructs private fixture authority; 11 proves joined offline closure; 12 constructs the maintained native harness. Live execution of LIB-A2–A8 requires explicit later owned-target permission and exact evidence custody. An implementation commission, if given, is a source construction commission only unless the owner explicitly expands it. A failure at an assigned boundary stops the affected scope and returns precise evidence, rather than permitting an executor to change selected architecture, ABI, collation, transport or safety bounds.

## 6. Preserved original findings and real integration holds

The original independent verdict remains the authoritative source for unaffected dispositions and detailed nonblocking findings. Preserve AC-M01 (linear roots/future forks), AC-M02 (aggregate workload/cancellation before real integration), AC-M03 (retained accounting and D01 physical reachability before reclamation), AC-M04 (conservative pending custody/quarantine), AC-M05 (bounded fixture authority including losing/failed intents), AC-L01/L02 (historical checkpoints/provenance, no regrant/reissue), and the original nonblocking canonical historical-qualifier/self-link bookkeeping observations. No severity escalation or new architecture finding. Permanent package documentation remains the destination for deferred component boundaries; the native runbook owns executable qualification limits. Do not silently relax the selected boundaries to make tests pass.

| Hold | Real integration owner / boundary | Disposition |
| --- | --- | --- |
| R01 | Funded profile, D05/D06/D07 | HELD |
| R02 | Real opening/issuer, D04 | HELD |
| R03 | Actual eligibility/recovery, D04/D06 | HELD |
| R04 | Actual evidence/body/result, D05/D06/D04 | HELD |
| R05 | Deployment/role/combined resource proof, D04/D06/D07/D08/D09 | HELD |

These are intentional real seam gates, not blockers to isolated D02 construction. No claim of production authority, playable campaign, paid/provider integration, deployment readiness, D04/D05/D06 completion, or native qualification follows from this verdict.

## 7. Recommended owner action and handoff

1. Persist this exact verdict at `work/changes/open/library-and-workbench/committee/readiness-02.md`, preserving readiness-01 bytes. At the last main inspection, this path was absent (404 from the accessible repository contents endpoint); recheck locally before applying. This review artifact does not edit construction status records or session minutes.
2. Ratify/reconcile readiness in the group and Change records according to the existing repository workflow. Preserve all concurrent work. Do not reopen the accepted architecture or commission unrelated work solely because this focused review is favorable.
3. If the owner explicitly commissions construction, target `implementation/library-and-workbench`, verify actual integration/head, local working state, current instructions and the repository branch-guard contract before dispatching 01 T01. Use the existing Change isolation/join procedures; do not create an alternate work queue. Run one bounded card at a time, accepting exact receipts; release successors only after their predecessor postconditions are joined and verified. Serialize shared lockfile/registry/journal/DB telemetry across concurrent Designs.
4. 12's source construction does not grant live-operation or qualification permission. Explicit later authorization, target preflight, actual results and cleanup custody remain mandatory.

**Final determination:** READY. 01 is the only immediately source-ready Change; 02–12 are dependency-gated. Zero Change executions are authorized by this read-only verdict. A further planning correction cycle is not justified by the seven reviewed findings.

### Proposed session-minutes entry (not persisted)

FPC-D02 Library and Workbench E1 focused independent readiness-02: candidate `2d7886884dd07a0ce4da53d718d4e4934b8538b7`, original review `772659577d5bba58292066afa5f55b396643cf31`; last observed main `a294e7d67555bc5e4796f77f3165c45e06264467` had only unrelated changes after the candidate. H01–H07 CLOSED, 0 Critical/0 High; 01 READY, 02–12 READY (DG); prior 04/06/08/11 preserved. Exact pinned ORM/Kit and AWS/Smithy source independently inspected. Architecture remains DEFENDED; R01–R05 held; all D02 executable proof NOT RUN. No implementation or live operations commissioned. Persist `committee/readiness-02.md` by custodian, reconcile status and explicitly commission before construction. Local worktree/installed packages not inspected.
