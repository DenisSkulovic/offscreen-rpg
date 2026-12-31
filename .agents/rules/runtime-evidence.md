# Runtime evidence | look at the running system before explaining it

**Owns:** when an agent must consult logs, traces, metrics, workflow history and recorded model calls, which source answers which question, and what to do when the evidence is missing. **Does not own:** what applications must emit ([telemetry requirements](../../docs/system/observability-and-operability.md#telemetry)), how to instrument ([observability guide](../knowledge/observability-and-production-diagnostics.md)), test evidence ([verification](verification.md)), or the commands themselves ([observe the local system](../../docs/guides/development-observability.md)).

Tests and CI show that the code meets its specification. The requirements say what must happen. Runtime evidence shows **what did happen**, and it is the third thing an agent relies on, not an optional extra. Reading code yields a hypothesis about the running system, never an observation of it.

## When it is required

- **Before explaining a runtime failure, a slow path or a surprising result.** Look up the actual run first. A cause named from the code alone is reported as a hypothesis.
- **Before and after a change to runtime behavior** that crosses a process: a request, a background step, a model call, a queue. Run the journey once and read its trail: did the expected steps occur, in the expected number, with the expected outcome?
- **On every live model run.** Read the attempt's trail and its recorded requests before judging the result or paying for another run ([spending](../project/spending.md)). Start the story with **Inspect** on, or its requests cannot be read there.
- **In review**, when the claim is about what the system does at run time: ask for the trace, record or workflow history, not for a description.

It is not required for documentation, types, pure functions or anything a focused test decides alone. Run the smallest journey that shows the behavior; the [owner's time](../../AGENTS.md#engineering-conduct) still counts. This rule authorizes no paid call, service or credential; [decision rights](decision-rights.md#resource-authority-and-live-operations) and [spending](../project/spending.md) do.

## Which source answers which question

| Question                                                                                        | Source                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What happened in this request or Storyteller attempt, in what order, and where did the time go? | Traces (Tempo)                                                                                                                                                            |
| Which attempts failed or were held, and with what reason?                                       | Logs (Loki); a record leads to its trace by trace ID                                                                                                                      |
| Is this one case or a pattern? How often, how slow, how full?                                   | Metrics (Prometheus)                                                                                                                                                      |
| Which background workflow ran, which activity was retried, what is it waiting for?              | Temporal history: its UI is on the host port `pnpm dev:service temporal ps` shows for 8233                                                                                |
| How did the agent work across steps: tools, tokens, cost?                                       | Traces (Tempo)                                                                                                                                                            |
| What exactly did the model receive and answer?                                                  | The recorded model calls, through development inspection ([write stories locally](../../docs/guides/story-play.md#inspection-panels-optional))                            |
| Which database statements cost the most?                                                        | `pnpm -s dev:data statements` ([see the database](../../docs/guides/database.md#steps))                                                                                   |
| What is true now?                                                                               | The database, read with `pnpm -s dev:data query` ([see the database](../../docs/guides/database.md)). Telemetry can be lost and never decides state, money or publication |

## How

1. **Have it on.** Start the group with `pnpm dev:service observability up` before the applications: the launcher turns export on only when the group is running. It prints a line when a configured group is not running, and nothing when the group was never set up: check with `pnpm dev:service observability ps`. Restart the Collector after its configuration changed; `up` keeps a running one on the old configuration.
2. **Follow one identity.** Start from the story, attempt or request ID, find its record, open its trace, then the workflow history. Query from the terminal with `pnpm -s dev:service observability query` ([commands](../../docs/guides/development-observability.md)). For a Storyteller attempt, search spans by attempt ID: its end record may be missing or in another trace. The search runs about 30 seconds behind. Widen to metrics only to learn whether it is a pattern.
3. **Drive the system through its API** when no screen is being judged. The endpoints the browser calls give the same journey without reading pages; find them and what they take in [`openapi.json`](../../docs/guides/api.md).
4. **Quote it.** A finding names what was observed: the trace ID, the span or record, the counts. Say when a source had nothing.

## When the evidence is missing

A question that telemetry should answer and cannot is a **defect in the system**, not a reason to guess. Record or fix it in the unit that should emit the signal, under its requirements. Do not work around it with temporary print statements that are then removed: the next agent will need the same answer.

No data is unknown. It is never proof that something did not happen, that it succeeded or that it cost nothing.

Private content stays out: never add prompts, passages, file paths, tool input or error text to telemetry, never print credentials, and disclose recorded story content only for local development stories.
