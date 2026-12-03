# OBS-D01 | Application observability

**Standing:** proposed design candidate, opened 2026-12-03 at owner direction. Not ratified, ready or commissioned; no package creation, dependency installation or infrastructure operation authorized. **Baseline:** `c645866b12d8459ee14f837e81715f9e55903532`.

## Target

One coherent application observability capability used by API, Web, Worker and relevant packages. Standard logging, metrics, tracing, context propagation and privacy-safe correlation, bounded resource use and graceful telemetry shutdown. Integrate with the existing infrastructure deliberately; monitoring failure must not become product failure. Prefer maintained SDKs and native framework instrumentation. No custom telemetry framework or per-app reinvention.

## Existing owners and investigation

- `packages/foundation/runtime-logging` (`@offscreen/runtime-logging`): Pino 10.4.0 with custom typed event admission, finite error taxonomy, bounded stderr sink. Assess simplification/replacement, not automatic promotion or duplication. Existing package map lists `platform/observability` as a candidate, not an active workspace. Prefer a single reusable foundation owner if coherent; final placement/name and whether separate packages are genuinely necessary remain OBS-D01 decisions.
- `apps/api/src/runtime-logging.ts` and `apps/worker/src/diagnostics.ts`: different local event and diagnostics conventions. `packages/foundation/db/src/telemetry/` and cache/agent instrumentation are candidate signal producers, not necessarily common SDK owners.
- `infra/platform/observability/`: Collector, Prometheus, Loki, Tempo, Grafana. Current base Collector has synthetic-only admission filters; logging README states ordinary app logs are not centrally harvested. Existing developer/native lanes are not general application enrollment. Read actual rendered profiles and [native infrastructure contract](../../../../docs/technical/platform/observability-native-infrastructure.md) before proposing changes. Do not relax privacy or admission indiscriminately.

## Decisions for the receiving designer

1. Inventory existing producers, framework instrumentation and actual collectors; select mainstream logging/OTel facilities and one ownership model. Evaluate existing runtime-logging code for keep/rewrite/delete, not blind move.
2. Define application resource attributes, log/trace correlation, metrics conventions, sanitization and signal-specific cardinality/size limits; separate browser/server and Temporal sandbox needs.
3. Decide initialization order (including Node ESM instrumentation before imports), configuration, SDK custody, test/disabled mode, bounded batching/backpressure/loss and deadline-bound flush/shutdown.
4. Agree concrete collection/export path and admission with infrastructure owner; preserve existing lanes, do not claim application enrollment before actual proof. No app-local collector, duplicate exporter or generic service locator.
5. Agree framework-native integration seams with API, Web and Worker. Apps choose service identity and attach local adapters; packages own signals for their operations; infra owns storage, collection and dashboards. Audit/security/business facts are not replaced by best-effort telemetry.
6. Demonstrate at least two real server consumers with common correlation and signal conventions; negative tests for secrets, invalid labels, backend outage, bounded buffers and shutdown. Real collection proof separately authorized.

## Consumer input

- [API-D01 expectations (ChatGPT)](FROM-API-D01-CHATGPT.md). Web and Worker owners should add their own consumer expectations, independently owned files; do not overwrite each other's notes.

## Active designer proposal (2026-12-03)

- [E1 shared application observability](E1-DRAFT.md): standard-first target, package/public surface, signal and collection decisions, proof and remaining gates. Proposed only.
- [Worker input](FROM-WRK-D01-CHATGPT.md) supplements API input above. Counterpart replies: [API](../api-app-foundation/FROM-OBS-D01-CHATGPT.md), [Web](../web-app-foundation/FROM-OBS-D01-CHATGPT.md), [Worker](../worker-pod/FROM-OBS-D01-CHATGPT.md), [Temporal runtime](../temporal-runtime/FROM-OBS-D01-CHATGPT.md), [AuthN](../authn/FROM-OBS-D01-CHATGPT.md). These are independently owned proposed seam corrections; revalidate before affected construction.

- [Native SDK and application integration](SDK-INTEGRATION.md): candidate dependency family, concrete startup/export seam, Pino pre-fan-out size guard, safe automatic instrumentation, Next lifecycle limitation and counterpart convergence. This refines E1; specimens/installed proof remain outstanding.
- [Web input](FROM-WEB-D01-CHATGPT.md): accepted as a proposed seam, canonical service name `game-web`; no premature H2 telemetry scaffolding.

No new runtime workspace until a coherent design is accepted. Do not activate empty package scaffolding.
