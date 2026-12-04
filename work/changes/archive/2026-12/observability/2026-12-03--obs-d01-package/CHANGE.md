# OBS-D01-PKG | Shared application observability package, export disabled

**Status:** Done on `implementation/observability` (commissioned 2026-12-03). Design: [OBS-D01 E1](../../../../../designs/archive/observability/E1-DRAFT.md).

Adds `packages/foundation/observability` (`@offscreen/observability`): `createLogger` (native Pino, guarded write-only stdout destination, 64 KiB pending bound) and `./startup` `startTelemetry` (one Node SDK; Pino correlation, runtime-node metrics, optional safe spans; export off unless `enabled: true`; invalid enabled config throws without echoing values; idempotent shutdown; collector outage is best-effort loss).

Deliberately not included: any consumer binding (API O1, Web O1), `@offscreen/runtime-logging` deletion (after its last caller moves), Collector/Helm, Worker telemetry, HTTP/DB auto-instrumentation.

Proof: package build, typecheck and 8 offline `node --test` cases PASS (stdout failure/backpressure drop, level filter, disabled/no-endpoint no-op, invalid config, unreachable collector start+shutdown). Native Collector delivery, actual Pino-to-OTLP fan-out with a blocked pipe and privacy canaries at consumer sites: NOT RUN (activation gates owned by API/Web O1 and INFRA).
