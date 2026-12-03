# OBS-D01-ESM | Register the ESM import hook so Pino instrumentation is effective

**Note:** startTelemetry registers the OpenTelemetry ESM import hook when enabled; regression test proves trace correlation under ESM.

**Status:** Done on `implementation/observability`. Found by API O1 independent review: without `module.register('@opentelemetry/instrumentation/hook.mjs')` an ESM-loaded Pino is silently uninstrumented (no `trace_id`, no log export). Adds direct dependency `@opentelemetry/instrumentation` 0.223.1 and `test/unit/instrumentation.test.mjs`. Offline PASS (10 tests); Collector delivery NOT RUN. Same content already joined on the API branch via O1-01.
