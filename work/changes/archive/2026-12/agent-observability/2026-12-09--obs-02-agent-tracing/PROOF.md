# OBS-02 | proof

Source checks have run ([built result](#built-result-2026-12-09)); the behavior gates below remain. Pass 03 confirms native source compatibility and failure specimens, not new source. Verify admission before queue and whole-span rejection including every serialized surface; source-level native producer qualification is required before enabling ordinary native registration (not in this Change). Span filter is not a metric filter; no ordinary AI SDK registration. Native diagnostics loss is best effort; DEBUG-only queue drop, distinguish from policy rejects and compare durable coverage in OBS-03/06. The fixture's reasoning exclusion is checked by a marker injected before the filter, with a control run showing the marker is exported without it. `prepareWire` suppression holds only with a registered context manager; qualify it that way, and in OBS-03 for a host with general telemetry off. Separate isolated synthetic fixture with no credentials, no story DB, no production host data, no egress. Joint qualification verifies general-disabled context, actual native Phoenix readback and trace shape, payload/active queue bounds, saturation and cancellation. No provider request, body export, finance/DB changes. Record actual code/test/doc footprint and any intentional replacement; preserve existing streaming reader/guard/settlement. No claim of successful ordinary tracing until OBS-03/06.

## Built result 2026-12-09

Offline, on this branch, after the [built-result review](BUILT-REVIEW.md) corrections: Observability build and unit 25/25; Models build, step-invoker 18/18, step-invoker-tracing 7/7. Unchanged since the first built result and not rerun: Models typecheck, unit 143/143, generation 31/31, agent-turn 46/46. The zero-span `prepareWire` case failed when suppression was removed from the built file (first built result). NOT RUN: real OTLP send to Phoenix, UI, byte ceiling, load.

Footprint: tracer 510 lines (480 before the corrections; the stricter scope check is longer than the duplicate validation removed).

Corrected: H01 (scope fields, attributes and dropped count are rejected), M01 (one name-to-kind map, one `switch` for attribute keys, native span context check, no duration check), M02 (a throwing policy check counts as a rejection; overflow and Authorization header assertions), L01 (fixture checks scope and trace-state surfaces). M03 stays with OBS-03 and the Observability README. [Confirmed](BUILT-CONFIRMATION.md).

## Integration 2026-12-09

Merged with current main: `prepareWire` keeps main's braced body inside the `suppressTracing` wrapper. On the merged tree: frozen install; build; Models typecheck and `typecheck:step-invoker`; step-invoker 18/18; step-invoker-tracing 7/7; Observability 26/26; eslint and prettier clean on the three changed source files. GAME-OBS-08A has a similar drop-only filter in `startup.ts`; sharing it is optional.
