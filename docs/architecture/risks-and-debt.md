# Risks and debt

**Type:** risks and debt view. **Concern:** what is known to be weak in the architecture, what it costs, and who owns it? Defects inside one unit are in that unit's README.

| Risk or debt | Consequence | Owner | Addressed by |
| --- | --- | --- | --- |
| Eleven fundamental choices in the [solution strategy](solution-strategy.md#fundamental-choices) have no decision record, and records 0001 and 0002 predate the required format | The reasons behind the monorepo, NestJS, PostgreSQL, Temporal, Better Auth, the AI stack, the process split, Redis, object storage, OpenTelemetry and Kubernetes cannot be checked or revisited deliberately | Owner | Retrospective records drafted for the owner's batch acceptance |
| The release environment runs only Web, API, migrations and PostgreSQL | Story writing (Worker, Temporal, object storage, Redis) has never run in a cluster, and there is no highly available database or retained telemetry outside a workstation | Owner | The [release environment](../../work/backlog/release-environment/PROPOSAL.md) backlog proposal |
| Deleting an account, a story or a single passage is not designed | Personal data cannot yet be erased on request; story-play can erase content, but nothing calls it | Owner | Needs clarification in [privacy and data](../product/policies/privacy-and-data.md) and the [Stories requirements](../../packages/domain/stories/REQUIREMENTS.md) |
| The development preview stream's Redis access isolation is not proven | In-progress story text could be readable by another Redis user in development | Story Play | Held in the [story-play README](../../packages/domain/story-play/README.md) |
| Entitlements has no runtime consumer | Live writing and the daily step limit are specified and built but enforced nowhere; Usage's `enabled` flag still decides permission | Commerce | [ENT-PRD-01](../../work/open/entitlements/PROPOSAL.md) |
| No view shows how the [performance and capacity](../system/performance-and-capacity.md) bounds are met | A design change can break a rate, size or work bound without a view to review it against | Owner | None yet |
