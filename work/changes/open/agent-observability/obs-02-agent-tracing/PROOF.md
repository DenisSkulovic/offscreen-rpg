# OBS-02 | proof

Source checks have run ([built result](#built-result-2026-12-09)); the behavior gates below remain. Pass 03 confirms native source compatibility and failure specimens, not new source. Verify admission before queue and whole-span rejection including every serialized surface; source-level native producer qualification is required before enabling ordinary native registration (not in this Change). Span filter is not a metric filter; no ordinary AI SDK registration. Native diagnostics loss is best effort; DEBUG-only queue drop, distinguish from policy rejects and compare durable coverage in OBS-03/06. The fixture's reasoning exclusion is checked by a marker injected before the filter, with a control run showing the marker is exported without it. `prepareWire` suppression holds only with a registered context manager; qualify it that way, and in OBS-03 for a host with general telemetry off. Separate isolated synthetic fixture with no credentials, no story DB, no production host data, no egress. Joint qualification verifies general-disabled context, actual native Phoenix readback and trace shape, payload/active queue bounds, saturation and cancellation. No provider request, body export, finance/DB changes. Record actual code/test/doc footprint and any intentional replacement; preserve existing streaming reader/guard/settlement. No claim of successful ordinary tracing until OBS-03/06.

## Built result 2026-12-09

Offline, on this branch: Observability build and unit 24/24; Models build, typecheck, unit 143/143, step-invoker 18/18, step-invoker-tracing 7/7, generation 31/31, agent-turn 46/46. The zero-span `prepareWire` case fails when suppression is removed from the built file. NOT RUN: real OTLP send to Phoenix, UI, byte ceiling, load.

Footprint: tracer 480 lines, its test 569, fixture test 481, `step-invoker.ts` re-indented around one `context.with`.

**For the independent review, necessity and readability** (the estimate was ~100–250 code lines; the author side has not simplified anything):

- `agent-tracing.ts` is about twice the estimate. Most of it is `isAdmittedSpan` and its helpers.
- Is checking times, duration, span context, trace state, resource and scope shape worth it, when the same file creates the provider, resource and tracer? Several cases can only be produced by hand-built span objects.
- `ALLOWED_ATTRIBUTE_KEYS` and the `switch` in `isValidAttributes` list the same keys twice; one key-to-check table may read better.
- Is the 569-line test proportionate to what it protects?
- OBS-03 T01 extends the same attribute list, so settle the shape before it is built.
