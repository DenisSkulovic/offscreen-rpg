# DB-D01 | Database foundation renewal

> **Terminal disposition (2026-12-04) — DB-D01: source-complete, archived.** Native pg Pool/Drizzle runtime, native migration runner, Drizzle transaction-cleanup patch and retirement of db-operations, outbox, usage/inference custody and story-persistence landed. Residual: native PostgreSQL and migration proof NOT RUN. Integrated into `main` at `c2ba99442c0bff7461635fa89c694f10bfb2f6a3` and accepted by the owner as the baseline for continued pre-POC engineering (2026-12-04). Proof level: source construction; offline build, typecheck and targeted unit/static tests PASS; native proof NOT RUN (Docker, Compose, PostgreSQL, Kind/CNPG, migration Job, Helm, browser, OAuth, repeatable N→N+1). Not operationally qualified or production-ready. Cross-design residuals are owned by the [foundation closure obligations](../../../../docs/technical/platform/verification-programmes.md#foundation-batch-closure-obligations-2026-12-04).

**Standing:** Open E1 consolidated author candidate, 2026-12-03, reviewed `DenisSkulovic/offscreen-rpg` main `0aa41c7a7be6ceb97b8700987a62244f6e4593aa` (committee baseline `40dd4c6d49c17ef2221b31e429077a9dc23fca0f`; nine intervening documentation-only commits). Owner approved second committee's final targeted reconciliation directions. Native runtime architecture ratified by owner on 2026-12-03 against published `main` `575406d5595f944c624e60ee03d9c1f4ad83d86d` (committee pass 02 at `40dd4c6d49c17ef2221b31e429077a9dc23fca0f`); migration/retirement deltas remain unratified. Not Ready, commissioned or live-authorized. No source construction, dependency install/patch, database connection, reset, deployment, provider operation or deletion authorized. Design-cycle owner: ChatGPT; ratification and operations: repository owner.

## Target

A conventional PostgreSQL foundation for the post-demolition monorepo: node-postgres Pool, Drizzle ORM and Kit, package-owned tables and SQL, one application migration history. Preserve actual durability, concurrency, connection custody, security, migration integrity and honest uncertainty; no managed framework or speculative adapters.

- [E1-DRAFT](E1-DRAFT.md): canonical selected design, ratified bounded native runtime architecture, exact correction boundary, retirement and migration dependencies, proof. Native pg/Drizzle remains unchanged from committee-supported direction.
- [SDK-SEAMS](SDK-SEAMS.md): detailed installed fault evidence, stable-first narrow correction and proof; no patch installed.
- [CONSUMERS](CONSUMERS.md): current declared graph and retirement boundaries, exact shared fixture/manifest writer assignments, protected state and local closure witness.
- [DEPLOYMENT](DEPLOYMENT.md): reviewed history/public migrator, explicit stopped-worktree `dev:migrate` against its own Compose PostgreSQL, native host watch, repeatable release migration-before-Helm upgrade against the same DB, role/target and provisional capacity contract. Supersedes fresh-only install and iteration 08's immutable snapshot/session digest/API image schema gate. No automatic DDL or database rollback behind Helm.

## Boundaries

| Counterpart | Boundary |
| --- | --- |
| [API-D01](../api-app-foundation/README.md) | One native pool and ordinary DI, API intake/actual drain, bounded readiness |
| [AUTHN-D01](../authn/README.md) | Native Drizzle handle with transaction:true, one schema owner, coherent A1 old identity retirement |
| [OBS-D01](../observability/README.md) | Native safe signals, no private DB telemetry subsystem |
| [WRK-D01](../worker-pod/README.md) / [TMP-D01](../temporal-runtime/README.md) | No Worker SQL until actual workload, retire entire unused Temporal runtime, separate platform persistence |
| [DEV-D01](../development-environments/README.md) | Explicit stopped-worktree migrations against independent Compose PostgreSQL, native host watch, no fixed digest or build gate |
| [INFRA-D01](../application-deployment/README.md) | Separate migration Job then repeatable Helm release, role/Secret and image closure, capacity |
| [WEB-D01](../web-app-foundation/README.md) | No DB driver or direct SQL |
| [USG-D01](../../open/usage/README.md), [MDL-D01](../../open/models/README.md), [AGT-D01](../../open/agents/README.md) | Retire obsolete paid/custody/combined-host paths while preserving real obligations, independent utilities/tests and future spend controls |

## Current milestone

Owner ratified E1 §§1–2 (native runtime and stable-first SDK correction policy) on 2026-12-03. The selected runtime target is promoted into [database infrastructure](../../../../docs/technical/platform/database-infrastructure.md#ratified-db-d01-native-runtime-target); existing implementation and legacy caller obligations remain until coherent cutover. Revised migration/retirement contracts require targeted independent impact review; do not reopen the ratified native design. Exact local tracked-reference closure and published TMP/AUTHN writer convergence; direct USG/MDL and affected schema-owner closure (AGT acknowledgement recorded by TMP, direct stubs remain), real paid/operator obligation disposition, final AUTHN schema comparison and capacity evidence for the dedicated INFRA test database and independent Compose instances, plus separate legacy Temporal/SQL disposition, remain before their affected construction/activation. Source-breaking native runtime join requires actual consumer closure; no compatibility framework. Separate explicit construction commission and native proof. No queue selection. Historical technical contracts remain in force until coordinated ratified promotion/retirement, not overwritten by this draft.

## Status log

- 2026-12-03 — owner commissioned read-only database architecture review and authorized establishment of this open dossier. Source assessment at `9d0ef372dd8932da86b7cc40b14de5ba806c38b9`; handoff/catalog baseline `543fc28a2ed0599c750eda52542091166efdb583`. No tests or live operations run.
- 2026-12-03 — second committee supported native runtime; owner selected final simplification directions. Consolidated at `0aa41c7a7be6ceb97b8700987a62244f6e4593aa` after refreshing published counterpart decisions. No new installed SDK/native/CI/Helm or provider proof; local checkout unobserved. Detailed historical SDK receipt retained.
- 2026-12-03 — owner ratified only the committee-supported native runtime and stable-first correction policy at published `575406d5595f944c624e60ee03d9c1f4ad83d86d`. Selected target promoted, not implemented; migration/retirement review, actual consumer closure, construction commission and native proof remain distinct.
