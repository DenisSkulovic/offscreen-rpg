# The running system | which source answers which question

**Owns:** where the evidence about this running system is, and the commands that read it. **Does not own:** when it must be consulted ([runtime evidence](../rules/runtime-evidence.md)), or how the local system is set up ([observe the local system](../../docs/guides/development-observability.md)).

## Which source answers which question

| Question                                                                                        | Source                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What happened in this request or Storyteller attempt, in what order, and where did the time go? | Traces (Tempo)                                                                                                                                                             |
| Which attempts failed or were held, and with what reason?                                       | Logs (Loki); a record leads to its trace by trace ID                                                                                                                       |
| Is this one case or a pattern? How often, how slow, how full?                                   | Metrics (Prometheus)                                                                                                                                                       |
| Which background workflow ran, which activity was retried, what is it waiting for?              | Temporal history: its UI is on the host port `pnpm dev:service temporal ps` shows for 8233                                                                                 |
| How did the agent work across steps: tools, tokens, cost?                                       | Traces (Tempo). [Phoenix](../stacks/phoenix/phoenix.md) is made for this and receives nothing yet ([issue 762](https://github.com/DenisSkulovic/offscreen-rpg/issues/762)) |
| What exactly did the model receive and answer?                                                  | The recorded model calls, through development inspection ([write stories locally](../../docs/guides/story-play.md#inspection-panels-optional))                             |
| Which database statements cost the most?                                                        | `pnpm -s dev:data statements` ([see the database](../../docs/guides/database.md#steps))                                                                                    |
| What is true now?                                                                               | The database, read with `pnpm -s dev:data query` ([see the database](../../docs/guides/database.md)). Telemetry can be lost and never decides state, money or publication  |

## How

1. **Have it on.** Start the group with `pnpm dev:service observability up` before the applications: the launcher turns export on only when the group is running. It prints a line when a configured group is not running, and nothing when the group was never set up: check with `pnpm dev:service observability ps`. Restart the Collector after its configuration changed; `up` keeps a running one on the old configuration.
2. **Follow one identity.** Start from the story, attempt or request ID, find its record, open its trace, then the workflow history. Query from the terminal with `pnpm -s dev:service observability query` ([commands](../../docs/guides/development-observability.md)). Start a story with **Inspect** on, or its model requests cannot be read. For a Storyteller attempt, search spans by attempt ID: its end record may be missing or in another trace. The search runs about 30 seconds behind. Widen to metrics only to learn whether it is a pattern.
3. **Drive the system through its API** when no screen is being judged. The endpoints the browser calls give the same journey without reading pages; find them and what they take in [`openapi.json`](../../docs/guides/api.md).
