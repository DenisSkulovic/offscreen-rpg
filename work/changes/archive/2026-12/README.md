# Change archive | 2026-12

Done and Cancelled packets from December 2026. Hot queue: [work/changes/README.md](../../../../work/changes/README.md). Ledger: [2026-12](../../ledger/2026-12.md).

- [API-D01-R1-02-AUTH-SETTLEMENT](api/2026-12-03--api-d01-r1-02-auth-settlement/CHANGE.md) — Done; Admitted auth handler, session lookup and readiness probe settle before the database closes; NestLogger.error context validated; OBS package reconciled to its owner revision; offline PASS.
- [API-D01-O1-01-OBSERVABILITY-BINDING](api/2026-12-03--api-d01-o1-01-observability-binding/CHANGE.md) — Done; API composes @offscreen/observability (startup, logger, pino-http completion record, Nest bridge); runtime-logging deleted; offline tests and process smoke PASS, Collector delivery NOT RUN.
- [API-D01-R1-01-RUNTIME-HOST](api/2026-12-03--api-d01-r1-01-runtime-host/CHANGE.md) — Done; Native Nest host, Terminus probes at /healthz, Helmet; offline and process smoke PASS, DB/Helm/Tilt NOT RUN.
- [OBS-D01-ESM-OPTION](observability/2026-12-03--obs-d01-esm-option/CHANGE.md) — Done; `startTelemetry` gains `esmHook?: boolean` (default true) for hosts such as Next standalone that cannot trace the hook package; offline PASS.
- [WEB-D01-O1-OBSERVABILITY](web/2026-12-03--web-d01-o1-observability/CHANGE.md) — Done; Web `instrumentation.ts` starts the shared SDK (logs/process metrics, no traces, export off by default); build and standalone smoke PASS, Collector delivery NOT RUN.
- [WEB-D01-H2-HOST-SHELL](web/2026-12-03--web-d01-h2-host-shell/CHANGE.md) — Done; Neutral host shell and native security headers; source and focused tests PASS, native HTTP header proof NOT RUN (H4).
- [OBS-D01-ESM-HOOK-FIX](observability/2026-12-03--obs-d01-esm-hook-fix/CHANGE.md) — Done; startTelemetry registers the OpenTelemetry ESM import hook when enabled; regression test proves trace correlation under ESM.
- [OBS-D01-PACKAGE](observability/2026-12-03--obs-d01-package/CHANGE.md) — Done; Shared @offscreen/observability package, export disabled; offline tests PASS, native Collector/consumer proof NOT RUN.
- [DB-D01-FC-FINAL](db/2026-12-03--db-d01-fc-final/CHANGE.md) — Done; SQL-text table parsing removed; runner enforces ordinary-role, ownership and index-validity via native catalog queries; AuthN baseline constraints, statement timeout, stalled-connection disposal and transactional failure proven on a fresh PostgreSQL 18; unknown-commit still NOT RUN.
- [DB-D01-MG-RUNNER](db/2026-12-03--db-d01-mg-runner/CHANGE.md) — Done; Runner now uses the public native Drizzle migrator with exact target/role/lock/ledger/schema checks; managed-runtime DB verification suite retired; 8 real-PostgreSQL 18 integration cases PASS on an owned disposable container; live migration, release Job and D6 content NOT RUN.
- [DB-D01-CL-CLEANUP](db/2026-12-03--db-d01-cl-cleanup/CHANGE.md) — Done; Independent review (Medium findings) fixed: stale closure assertion, doc links to deleted packages, retirement banners, URL-leak assertion; no High/Critical found.
- [DB-D01-RT-RUNTIME-CUTOVER](db/2026-12-03--db-d01-rt-runtime-cutover/CHANGE.md) — Done; createDatabase now returns only native db, checkConnection and close over one lazy pg Pool; managed admission, transaction framework and telemetry deleted; offline PASS, live PostgreSQL NOT RUN.
- [DB-D01-R5-R7-RETIREMENT](db/2026-12-03--db-d01-r5-r7-retirement/CHANGE.md) — Done; After a read-only custody inspection found no live obligation, db-operations, usage, inference-custody, outbox, story-persistence and the Models guarded path are deleted; workspace build/typecheck green, SQL/native NOT RUN.
- [DB-D01-SDK-TRANSACTION-PATCH](db/2026-12-03--db-d01-sdk-transaction-patch/CHANGE.md) — Done; Version-exact pnpm patch of drizzle-orm 0.45.2 (CJS+ESM) plus 18-case regression test; offline PASS (14 cases fail unpatched), real PostgreSQL NOT RUN.
- [DB-D01-R5A-LAB-SUPPORT](db/2026-12-03--db-d01-r5a-lab-support/CHANGE.md) — Done; `packages/platform/lab-support` deleted with its tooling entries; workspace build 23/23 and baseline-equal repo-tool tests PASS, native/SQL NOT RUN.
- [DB-D01-R2-AGENTS-HARNESS](db/2026-12-03--db-d01-r2-agents-harness/CHANGE.md) — Done; Agents native qualification harness and its Temporal devDependencies retired; unit tests PASS, native NOT RUN.
- [DB-D01-R1-INFERENCE-RETIREMENT](db/2026-12-03--db-d01-r1-inference-retirement/CHANGE.md) — Done; Inference qualification suite and Temporal qualify runner retired; baseline-equal offline checks, native NOT RUN.
- [DEV-D01-01-COMPOSE-POSTGRES](development-environments/2026-12-04--dev-d01-01-compose-postgres/CHANGE.md) — Done; Source constructed (compose.yaml, init script, README, CI classifier and Compose source test; DXK06 scanner retired); offline checks PASS; no container, SQL, secret or daemon contact, native proof NOT RUN.
- [WEB-D01-H1-CONFIG-ADMISSION](web/2026-12-03--web-d01-h1-config-admission/CHANGE.md) — Superseded, not implemented; Absorbed into A1; no transitional configuration relocation or shared route table.
- [WEB-D01-H3E-EDGE-ADMISSION](web/2026-12-03--web-d01-h3e-edge-admission/CHANGE.md) — Superseded, not implemented; Cancelled; direct final A1 prefix cutover, INFRA owns release routing/install.
- [WEB-D01-H3D-DEV-PROBES](web/2026-12-03--web-d01-h3d-dev-probes/CHANGE.md) — Superseded, not implemented; Transferred to DEV-D01 (dev-status/tools) and INFRA-D01 (Helm/probes). Web contract remains in E1 D4.

- [IF-E1-17](other/2026-12-01--if-e1-17-qualification-harness-correction/CHANGE.md) — qualification harness correction; source Done, live SQL/native NOT RUN.
- [IF-E1-18](other/2026-12-01--if-e1-18-historical-projection-correction/CHANGE.md) — exact historical projection and dispatch commitment correction; source Done, live SQL/native NOT RUN.
- [IF-E1-19](other/2026-12-01--if-e1-19-retirement-integrity-correction/CHANGE.md) — permanent budget retirement identity; source Done, live SQL/native NOT RUN.
- [IF-E1-20](other/2026-12-01--if-e1-20-joint-proof-completion/CHANGE.md) — focused joint offline proof completion; source Done, crossing SQL NOT RUN.
- [IF-E1-21](other/2026-12-01--if-e1-21-protected-authority-correction/CHANGE.md) — protected PostgreSQL authority correction; source Done, live SQL/native NOT RUN.
- [IF-E1-22](other/2026-12-01--if-e1-22-qualification-deadline-correction/CHANGE.md) — qualification deadline correction; source Done, live SQL/native NOT RUN.
- [IF-E1-23](other/2026-12-02--if-e1-23-residual-qualification-correction/CHANGE.md) — residual frozen-port and native cleanup correction; source Done, live SQL/native NOT RUN.
- [IF-E1-24](other/2026-12-02--if-e1-24-protected-session-refusal-translation/CHANGE.md) — protected-session refusal translation; source Done, live SQL/native see qualification receipt.
