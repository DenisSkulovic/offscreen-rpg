# MDL-D01 | Guidance carried over from the app notes

**Standing:** advisory input distilled from the four notes in [docs/Denis_stuff_dont_delete](../../../../docs/Denis_stuff_dont_delete/); not ratified. Full cross-cutting set: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md). Parent: [README](README.md).

- **LLM provider integration is a platform/AI package concern**, never API or worker code. The worker calls it from activities; Temporal workflow code must stay deterministic and never import provider clients.
- **Rate limits:** provider requests/second are enforced by the provider integration; an eight-wide activity pool may be fine for reads and catastrophic if each activity makes several expensive model calls. Plan concurrency and limits accordingly; more pods do not beat a global provider limit.
- **Failure:** provider slowness is handled by operation timeout and cancellation; permanent invalid input is a terminal failure; ambiguous provider effects need provider idempotency keys and reconciliation (see [USG-D01 guidance](../usage/GUIDANCE.md)). Automated tests stay provider-free.
- **Worker role fit:** inference may become its own role/queue (provider-latency-bound, rate-limited, backlog and quota scaling, strong failure isolation). An activity-only worker is a legitimate shape.
- Do not wrap everything in a universal job/envelope abstraction; use the SDK natively.
