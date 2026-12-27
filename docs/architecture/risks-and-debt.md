# Risks and debt

**Type:** risks and debt view. **Concern:** what is known to be weak in the architecture, what it costs, and who owns it? Defects inside one unit are in that unit's README.

| Risk or debt | Consequence | Owner | Addressed by |
| --- | --- | --- | --- |
| Seven consequential choices (the finance advisory lock, Usage as an in-process component, HTTP commands with server-sent hints, development TLS, quality-control protection, RabbitMQ as an optional broker, the workstation flight recorder) have no decision record | Their reasons exist only in retired pages, so nobody can check why they were made or when to revisit them | Owner | [Further decision records](https://github.com/DenisSkulovic/offscreen-rpg/blob/2ab766f714dc0d0f9f764eff7c654071dcd580a6/work/backlog/further-decision-records/PROPOSAL.md) |
| The release environment runs only Web, API, migrations and PostgreSQL | Story writing (Worker, Temporal, object storage, Redis) has never run in a cluster, and there is no highly available database or retained telemetry outside a workstation | Owner | The [release environment](https://github.com/DenisSkulovic/offscreen-rpg/issues/176) backlog proposal |
| Deleting an account, a story or a single passage is not designed; what goes and what stays with an account is [decided](../product/policies/privacy-and-data.md#when-an-account-is-deleted) | Personal data cannot yet be erased on request; story-play can erase content, but nothing calls it | Owner | Needs clarification in [privacy and data](../product/policies/privacy-and-data.md) and the [Stories requirements](../../packages/domain/stories/REQUIREMENTS.md) |
| The development preview stream's Redis access isolation is not proven | In-progress story text could be readable by another Redis user in development | Story Play | Held in the [story-play README](../../packages/domain/story-play/README.md) |
| Entitlements has no consumer | No product step asks a feature and no operator can read or change one | Commerce | [ENT-PRD-01](https://github.com/DenisSkulovic/offscreen-rpg/issues/160) |
| No view shows how the [performance and capacity](../system/performance-and-capacity.md) bounds are met | A design change can break a rate, size or work bound without a view to review it against | Owner | None yet |
