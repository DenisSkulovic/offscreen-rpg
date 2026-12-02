# Database foundation E1 | usable and trustworthy PostgreSQL

**Historical record:** bounded owner acceptance and retirement 2026-12-02; [current disposition](ACCEPTANCE.md). Prior standing below is historical; unproved G2/VER04 gates remain at permanent owners, not active dispatch.

**Standing:** runtime/lifecycle construction Done and bounded native component PASS at `746115b614e017df76490c5bfe47fbf5a4c0e118`; G1 recovery and rolling guards are implemented and technically qualified at `ca70eeb6fc3062efbea6f7a55b84cb26ed020d94`; overall E1 remains open for G2 release authority/capacity and wider qualification. [Implementation register](implementation-record/README.md). **Owner:** repository owner; designer/planner: ChatGPT. **Posture:** evolutionary development of the existing application database foundation; preserve data and accepted invariants. **Source investigation:** main `8e5164833e424d46e4f856695a99ad57838faef3`, 2026-11-28. **Dossier handoff base:** main `337c13af3c19b5e093fc484980a47bb5553412c1`; compare shows intervening product/wiki documentation and Change preparation, no changes to inspected database source or platform database contract. **Runtime design baseline:** main `bdf8b34f1fc62e15bf6cff8370628d35a445bf6e`; database source unchanged since initial investigation. Runtime candidate was subsequently owner-selected for construction, reviewed, implemented and component-tested. **Schema design baseline:** main `a5b1ccabbd6fdccf48a8c5bb5abed58560e7f2cc`; recovery procedure selected and its native/pinned-generator evidence passed; see [G1 receipt](MIGRATIONS.md#g1-qualification-receipt-2026-11-29). **Platform design baseline:** main `72ee8c153fbce12104b12cc83ea3b1903201e7f4`; release roles, bounded initial capacity and lifecycle candidate recorded; native capacity/rotation evidence outstanding. **Consolidation baseline:** main `507ec96ea461c06617a55d9d98da738161a709ff`; unchanged affected source. **Next decision/review:** staged integration is complete; retain G2 credential authority and occupied maintenance as active follow-up; material platform authority review remains required. No new implementation or live mutation authority for these remaining workstreams.

## Purpose

Make the existing PostgreSQL foundation dependable and usable for new domain development, before substantial RPG product flows. The repository already has domain-owned declarations, typed SQL, a managed connection/transaction runtime, migration integrity checks and developer tenant infrastructure. Refine and qualify those mechanisms; do not create a competing persistence architecture.

The broader direction is one application relational consistency boundary, domain-owned tables/queries and explicit transaction composition; infrastructure owns connections and execution mechanics, domain commands own business correctness. Application SQL remains independent of Agent Core and Temporal runtimes. Temporal persistence is independently owned. Domain packages need not imply physical schemas, separate databases or a generic repository framework.

## Proposed E1 boundary

| Workstream | Target criterion / material gap | Bounded outcome |
| --- | --- | --- |
| Runtime correctness | A caller observes the actual settled transaction outcome; late acknowledged COMMIT can currently be downgraded to timeout (DBF-H01). | Correct outcome/deadline arbitration; retain bounded admission and cleanup. Define a preferred managed seam for new consumers without a mass legacy migration. |
| Schema evolution | DBF-H02: missing terminal generator metadata and declaration drift (resolved at qualified source scope). | Reconcile metadata against reconstructed physical schema and current declarations; preserve immutable SQL/journal history; demonstrate safe next additive migration in a specimen. |
| Permissions and capacity | Release migration and runtime workloads share a credential (DBF-H03); aggregate pool budget not established. | Separate runtime and migration authority, preserve dev isolation and Temporal stores, design safe occupied release transition and bound connection demand. |
| Native qualification | Existing source/fixture suites and native harnesses do not establish all selected guarantees. | Reuse and complete relevant DB10/VER04 proof through owned disposable PostgreSQL; qualify role/capacity boundary separately at its actual platform boundary. |

Runtime, schema evolution and permissions construction can advance independently once their own contracts are settled; serialize only overlapping files or actual dependencies. Native qualification follows relevant source prerequisites. If occupied release transition proves materially larger than this evolution, select a separately gated permission evolution explicitly; do not silently waive it or certify a shared-credential release. No waiting for unrelated engineering streams.

**Exclusions:** replacement ORM/driver; generic repositories, ambient transaction context or workflow engine; mass legacy caller/schema migration; product tables beyond disposable specimens; new outbox/inbox or distributed transaction design; RLS framework; physical database per domain; PgBouncer, replicas/read routing, backups/restore; general nontransactional DDL, arbitrary backfills or zero-downtime destructive upgrades. Preserve standing safety obligations and separately owned qualification gaps; exclusions are not permissions to weaken existing guarantees.

## Current navigation

- [Source landscape and findings](SOURCE-LANDSCAPE.md): inspected facts, exact anchors, preserved owners, gaps and evidence limits.
- [Candidate design and next investigation](TARGET.md): provisional ownership, behavior, alternatives, decisions, proof boundary and continuation route.
- [Runtime contract](RUNTIME.md): selected candidate for outcome arbitration, phase-aware rollback, managed consumer seam and discriminating proof.
- [Migration recovery](MIGRATIONS.md): reconstruction and rolling guards; physical equivalence, lineage, additive migration and offline guards PASS.
- [Platform boundary](PLATFORM.md): release roles, explicit occupied cutover gate, capacity admission and process cleanup.
- [Qualification and defense checkpoint](QUALIFICATION.md): selected proof ownership, G1/G2 evidence gates, staged acceptance and current next decision.
- Existing normative owners: [database infrastructure](../../../../docs/technical/platform/database-infrastructure.md), [data authority](../../../../docs/technical/platform/data-and-persistence.md), [controlled database operations](../../../../docs/technical/platform/database-operations.md), [verification programmes](../../../../docs/technical/platform/verification-programmes.md), [deployment compatibility](../../../../docs/technical/platform/deployment-and-compatibility.md).

## Freeze and continuation

The owner directs completion and integration of the working foundation, with PostgreSQL capacity normalized to 100 and performance testing afterward. [Qualification](QUALIFICATION.md) records the bounded integration candidate and its evidence. G2 credential authority, occupied maintenance and wider VER04 obligations remain active. Do not archive this Design as fully accepted or claim release readiness.
