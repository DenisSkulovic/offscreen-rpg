# Risks and debt

**View:** risks and debt. **Concern:** what is known to be weak in the architecture, what it costs, and who owns it? Defects inside one unit are in that unit's README.

| Risk or debt | Consequence | Owner | Addressed by |
| --- | --- | --- | --- |
| Eleven fundamental choices in the [solution strategy](solution-strategy.md#fundamental-choices) have no decision record, and records 0001 and 0002 predate the required format | The reasons behind the monorepo, NestJS, PostgreSQL, Temporal, Better Auth, the AI stack, the process split, Redis, object storage, OpenTelemetry and Kubernetes cannot be checked or revisited deliberately | Owner | Retrospective records drafted for the owner's batch acceptance |
| A step that fails without publishing still counts against the participant's allowance | Participants pay for failures, against the owner's decision of 2026-12-10 | Usage | Requirements written and marked not built in the [Usage invariants](../../packages/commerce/usage/REQUIREMENTS.md#invariants); construction not yet selected |
| No release environment exists; deployment testing runs only Web, API, migrations and PostgreSQL | Story writing (Worker, Temporal, object storage, Redis) has never run in a cluster, and there is no highly available database or retained telemetry outside a workstation | Owner | The [release environment](../../work/backlog/release-environment/PROPOSAL.md) backlog proposal |
| Deleting an account, a story or a single passage is not designed | Personal data cannot yet be erased on request; story-play can erase content, but nothing calls it | Owner | Needs clarification in [privacy and data](../product/policies/privacy-and-data.md) and the [Stories requirements](../../packages/domain/stories/REQUIREMENTS.md) |
| The development preview stream's Redis access isolation is not proven | In-progress story text could be readable by another Redis user in development | Story Play | Held in the [story-play README](../../packages/domain/story-play/README.md) |
| Six `web` packages have no README (stories-web, story-play-web, story-workbench-web, library-web, authn-web, document-viewer) | Their responsibilities and boundaries are stated only here and in code | Web packages | Not yet assigned |
| The entitlements package has no consumer | A capability is built and maintained without being used | Commerce | Not yet assigned |
