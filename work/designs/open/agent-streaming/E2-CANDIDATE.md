# LWP-D01 | E2 consolidated candidate — Live Writer Progress

**Standing:** central convergence 2026-12-06, basis `main` `d55b89ac9`. Supersedes [E1](E1-DRAFT.md) §5 retention figures (owner direction) and the conditional generic observation relation. Not ratified or commissioned. Shared contracts: [central convergence](../../committee/first-playable/CONVERGENCE.md) §7.


> **R1 corrections (2026-12-06, after independent review):** Reconcile on reconnect, subscriber reconnect and heartbeat; no 2 s per-connection poll (C13). Content rows are per story (C10). See [CONVERGENCE §16](../../committee/first-playable/CONVERGENCE.md#16-r1--response-to-the-independent-review-2026-12-06); §16 controls where it differs below.
## Selected
- PostgreSQL owner GET is truth; durable progress replays from Story Play typed step/effect rows by `(attemptId, ordinal)`; preview is ephemeral.
- Nest `@Sse` + EventSource; Redis Pub/Sub on a dedicated subscriber connection with overridden timeouts and a dedicated ACL user; 15 s heartbeat; 2 s reconcile; bounded limits from E1 §5; 2 s foreground polling fallback.
- Player stream: safe phase + hints, no private cursor. Dev stream: durable rows + previews under the DWB designation.
- Models preview sink: non-blocking bounded handoff, downstream loss never stops generation (Models amendment; exact-pin proof before paid streaming).

## Physical footprint (proposed)
```text
apps/api/src/modules/stories/events.controller.ts, dev-events.controller.ts   NEW
packages/domain/story-play/src/progress/**                                    NEW projections, hint publisher
packages/foundation/cache/src/subscriber.ts                                   NEW duplicate() subscriber with long-lived options
packages/web/stories/src/live/**                                              NEW EventSource hook
```
