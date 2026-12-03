# API-D01-O1-01 | Bind shared observability to Nest host

**Status: PROPOSED — pre-ratification planning record, NOT an implementation packet, Ready or commissioned.**  
**Repository:** `DenisSkulovic/offscreen-rpg` · **Source evidence:** `3cd49f2709648de54cf5f08e2f424d910be7080b` · **Proposed target:** `implementation/api-app-foundation` (not created).  
**Authority:** [API-D01 candidate](../../../../designs/open/api-app-foundation/README.md), [group register](../README.md); final reconciliation, independent design defense and owner ratification pending.  
**Prerequisites:** R1/H1 host contracts; OBS-D01 accepted package exports/version tuple, SDK startup/privacy/collection contract; independent review and coordinated lockfile/image ownership.

The named scope below is for owner/committee reconciliation. File/symbol anchors are inspected evidence or explicitly proposed additions, not authorization to edit. After the design gate, finalize task cards, source map, proof fixtures and readiness for this precise scope; no implementation agent is assigned investigation or architecture choices.

## Intended delta (integration-held, not a dispatchable packet)

Latest OBS offer [API response](../../../../designs/open/api-app-foundation/FROM-OBS-D01-CHATGPT.md) selects `@offscreen/observability` in `packages/foundation/observability`, Pino + native OTel per process. API owns local framework adapter only, service name `game-api`, request ID and status/route/error semantics. OBS owns SDK/config, native instrumentations, export, privacy, cardinality, buffer, flush and legacy workspace retirement. No parallel API SDK, global event catalog, duplicate Pino/HTTP logger or custom AsyncLocalStorage. `nestjs-pino` conditional on exact Nest/Pino compatibility and early rejection/privacy proof, otherwise native thin LoggerService binding. Exact selected integration and signatures remain OBS/API planner decision.

Source ownership to reconcile: `apps/api/src/runtime-logging.ts` transitional event catalog (`35bddc9c…`), `main.ts`, `bootstrap/bootstrap.ts`, `bootstrap/configure-http.ts`, `app.ts`, API manifest/lockfile, direct Node image CMD/dev `compile-watch` entry if approved preload requires it. Keep native diagnostics redaction and bounded size until equivalent shared behavior; replace catalog only with accepted package. Start one SDK before patched imports via selected ESM route; outer app owns signals, stop admission/drain borrowers, close DB, await bounded shared SDK shutdown, nonfatal absent/outage. No server SDK in browser or Temporal workflow isolate. No Collector/Prometheus edits in API task. Do not delete `runtime-logging` workspace or other consumers unilaterally.

## Required acceptance / unresolved contract

Prove installed package compatibility and actual early parser/drain/404/completion/abort signals exactly once, privacy (no URL/query/body/credentials/tokens/identity/full exception), bounded logging/export, local disabled mode, backend outage does not gate health, shutdown within R1 budget, correct native request/trace context. Joint approved collector proof owned by OBS/infra; existing collector synthetic admission is not ordinary application enrollment. Exact exported config/start/shutdown/logger signatures, actual native adapter and service identity, preload/build/dev/image contract and collector path are not accepted yet. Planner must finalize before TASKS/SOURCE-MAP/PROOF or commission. Current source-only planning; no tests, packages or resource mutation.
