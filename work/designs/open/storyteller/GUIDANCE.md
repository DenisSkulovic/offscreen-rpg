# STO-D01 | Guidance carried over from the app notes

**Standing:** advisory input distilled from the four notes in [docs/Denis_stuff_dont_delete](../../../../docs/Denis_stuff_dont_delete/); not ratified. Full cross-cutting set: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md). Parent: [README](README.md).

- **Workflows and activities live in this package; the worker only registers them.** Illustrative layout: `generation/`, `context/`, `workflows/`, `activities/` (and in note 2: `services/`, `repositories/`). The worker composes `createStoryActivities({ db, models })` explicitly; no dynamic discovery or reflection registration.
- **Temporal determinism:** workflow code is deterministic and imports no database client or networking code; all external side effects (models, Library, persistence) are activities. Keep the workflow bundle entry point separate from activity implementations.
- **LLM provider integration is a platform concern**, not Storyteller's; agent execution and provider recovery are reused from Agents/Models, not rebuilt here.
- **Workload isolation:** story work is orchestration-bound, variable-duration, scaled on task backlog; inference is provider-latency-bound and rate-limited. They may become separate worker roles/queues later; start with one `general` role and queue and split only when characteristics justify it.
- **Idempotency:** generating a scene must not double-publish or double-spend after a crash-after-commit retry; the operation owner (Storyteller proposing, Campaign admitting) defines stable operation identity. Temporal provides durable execution, not exactly-once external effects.
- **Transport-agnostic domain**, authorization in the operation, contracts in the package: see [Library guidance](../library-and-workbench/GUIDANCE.md).
