# @offscreen/runtime-logging

Private foundation workspace at `packages/foundation/runtime-logging`. It owns bounded, typed runtime diagnostics: event-definition-driven `createRuntimeLogger`, finite `classifyRuntimeError` / `normalizeRuntimeErrorKind`, and optional synchronous test sinks. Application packages register their own event catalogs; this module does not admit arbitrary messages, metadata, exceptions, or OTLP export.

Offscreen owns event admission, field validation, privacy policy, promotion rules and the finite error vocabulary. [Pino](https://github.com/pinojs/pino) (`10.4.0`) is the private JSON logging engine inside `createRuntimeLogger`; callers do not configure Pino, import it, or emit through it directly.

**Current path:** application code → `createRuntimeLogger` → validated record → Pino serialization → one newline-terminated JSON line → `process.stderr` → container logs. The existing OpenTelemetry collector admits synthetic/developer qualification lanes only; ordinary application logs are not centrally harvested today.

## Public entrypoints

| Export | Module | Owns |
| --- | --- | --- |
| `.` | `src/index.ts` | Logger factory, error vocabulary, event typing helpers |

```text
src/
  index.ts        Public re-exports
  event.ts        Event catalog and emit payload types
  error.ts        classifyRuntimeError, normalizeRuntimeErrorKind
  admission.ts    Options/catalog validation, field capture, record construction
  destination.ts  Stderr lifecycle, backpressure, bounded encoded-line forwarding
  logger.ts       createRuntimeLogger, defineRuntimeEvents, Pino dispatch
```

## Record shape

Each emission produces one JSON object with fixed keys: `timestamp`, `eventVersion` (1), `service`, `level`, `event`, `message`, optional `correlation` (string map of non-`errorKind` fields), and optional top-level `errorKind` when the event definition promotes that field. Records are capped at 4096 UTF-8 bytes including the trailing newline. Invalid emissions are dropped silently; the boundary never throws and never logs rejected input.

## Tests

| Layer | Path | Discovery |
| --- | --- | --- |
| Unit | `test/unit/*.test.mjs` | `pnpm test` after `tsc` |
| Type vocabulary | `test/typecheck/logger-vocabulary.typecheck.ts` | `pnpm run typecheck` |

## Deferred obligations

| Item | Disposition |
| --- | --- |
| Central log integration | Future governed application lane with bounded transport, privacy-safe correlation, and verified Loki admission — not in this slice |
| Worker / Agent Worker diagnostics | Remaining legacy hosts still on prior patterns until their renewal passes |
| OTLP / collector broadening | Out of scope; no infrastructure changes in this commission |