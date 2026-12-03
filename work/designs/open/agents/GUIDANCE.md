# AGT-D01 | Guidance carried over from the app notes

**Standing:** advisory input distilled from the four notes in [docs/Denis_stuff_dont_delete](../../../../docs/Denis_stuff_dont_delete/); not ratified. Full cross-cutting set: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md). Parent: [README](README.md).

- **Agent execution is a separate capability from the domain and from the worker.** Domain packages (Storyteller) supply definitions, tools and prompts; the worker only registers the resulting workflows/activities. Do not rebuild a job-execution engine on Temporal ("a job execution engine on top of a job execution engine").
- **Temporal TypeScript determinism boundary** is the key constraint for workflow-safe agents: workflow code is deterministic with no DB or network imports; side effects (model calls, tool effects) are activities; keep the workflow bundle separate from activity implementations. Agents may become an activity-only or dedicated-queue role.
- **Concurrency:** use native Temporal slots and tuners (check resource-based slot suppliers) before any custom adaptive concurrency. Bound concurrent agent activities so expensive provider fan-out stays within limits.
- **Idempotency of tool effects** belongs to the tool's owning domain; an agent retry must not duplicate side effects.
- Avoid a speculative generic worker-core or framework package; build small, boring, explicit.
