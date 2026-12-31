# Runtime evidence | look at the running system before explaining it

**Owns:** when an agent must consult logs, traces, metrics, workflow history and recorded model calls, and what to do when the evidence is missing. **Does not own:** what applications must emit ([telemetry requirements](../../docs/system/observability-and-operability.md#telemetry)), how to instrument ([observability guide](../knowledge/observability-and-production-diagnostics.md)), test evidence ([verification](verification.md)), which source answers which question ([project page](../project/PROJECT.md#what-to-load)), or the commands themselves ([observe the local system](../../docs/guides/development-observability.md)).

Tests and CI show that the code meets its specification. The requirements say what must happen. Runtime evidence shows **what did happen**, and it is the third thing an agent relies on, not an optional extra. Reading code yields a hypothesis about the running system, never an observation of it.

## When it is required

- **Before explaining a runtime failure, a slow path or a surprising result.** Look up the actual run first. A cause named from the code alone is reported as a hypothesis.
- **Before and after a change to runtime behavior** that crosses a process: a request, a background step, a model call, a queue. Run the journey once and read its trail: did the expected steps occur, in the expected number, with the expected outcome?
- **On every live model run.** Read the attempt's trail and its recorded requests before judging the result or paying for another run ([spending](../project/spending.md)). Start the story with **Inspect** on, or its requests cannot be read there.
- **In review**, when the claim is about what the system does at run time: ask for the trace, record or workflow history, not for a description.

It is not required for documentation, types, pure functions or anything a focused test decides alone. Run the smallest journey that shows the behavior; the [owner's time](../../AGENTS.md#engineering-conduct) still counts. This rule authorizes no paid call, service or credential; [decision rights](decision-rights.md#resource-authority-and-live-operations) and [spending](../project/spending.md) do.

## How

1. **Have it on.** What records the evidence runs before the applications start. Check that it does; do not assume it.
2. **Follow one identity,** such as a request or an attempt, through its record, its trace and its workflow history. Widen to metrics only to learn whether it is a pattern.
3. **Drive the system through its API** when no screen is being judged.
4. **Quote it.** A finding names what was observed: the trace ID, the span or record, the counts. Say when a source had nothing.

Which source answers which question here, and its commands, is under [What to load](../project/PROJECT.md#what-to-load), at the running system.

## When the evidence is missing

A question that telemetry should answer and cannot is a **defect in the system**, not a reason to guess. Record or fix it in the unit that should emit the signal, under its requirements. Do not work around it with temporary print statements that are then removed: the next agent will need the same answer.

Telemetry can be lost, and it never decides state, money or publication. No data is unknown. It is never proof that something did not happen, that it succeeded or that it cost nothing.

Private content stays out: never add prompts, passages, file paths, tool input or error text to telemetry, never print credentials, and disclose recorded story content only for local development stories.
