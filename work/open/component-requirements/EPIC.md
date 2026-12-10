# Component requirements | epic plan

**Outcome:** every package with consumers, every app, every tool and every infrastructure unit has a target specification, a requirement set and its specification tests, that passes the [component requirements self-audit](../../../.agents/skills/component-requirements/SKILL.md#self-audit). This closes item 8 (coverage) of the [technical documentation audit](../../../.agents/rules/technical-documentation.md#compliance-audit) with written sets rather than Needs clarification notes.

**Kind of change:** specification. Each set describes what a sound unit of its kind must provide, not the current code, which was built from loose ideas. A statement traced only to current code is listed for the owner, not promoted; a statement drawn from convention for the unit's kind is proposed and enters the set only with the owner's approval ([authority](../../../.agents/skills/component-requirements/SKILL.md#authority-what-you-may-write)). Production code does not change here: a statement the code does not meet is marked `(not built)` and its specification test is an expected failure, and bringing the code into conformance is a separate issue per unit.

**How each issue runs:** one unit per issue, with the [component requirements skill](../../../.agents/skills/component-requirements/SKILL.md) and its [template](../../../.agents/skills/component-requirements/assets/REQUIREMENTS.md). The worked example is [Text Versioning](../../../packages/foundation/text-versioning/CONTRACT.md). Each issue: harvest and propose, get the owner's decisions on the proposals, write the set, then map, rewrite and add its specification tests. An issue is Done when its set and tests pass the self-audit, the unit's tests pass apart from marked expected failures, and its handoff list (owner questions, `(not built)` statements, untraced tests, moved content) is recorded in the row below. Work goes directly on `main` for now; no epic branch.

**Collisions:** an issue changes only its own unit's `REQUIREMENTS.md` (or `CONTRACT.md`), README and tests, plus inbound links to headings it renames. Before renaming a heading, search for links to its anchor across the repository. Two issues on units where one links the other can run in parallel; the consumer re-checks the provider's anchors before it finishes.

## Order

Providers before consumers, so a consumer's set links its providers instead of restating them. Waves are a dependency order, not a schedule; infrastructure units have no package dependencies and can run alongside any wave.

| Wave | Units                            |
| ---- | -------------------------------- |
| 1    | Foundation and platform packages |
| 2    | AI and commerce packages         |
| 3    | Domain packages                  |
| 4    | Web packages                     |
| 5    | Apps                             |
| 6    | Tools                            |
| —    | Infrastructure units, any time   |

## Issues

**State** says where the unit's requirements live today: **stub** (a `REQUIREMENTS.md` holding only a Needs clarification note and generated seeds), **section** (a `## Requirements` section in the README, written before the skill existed), **set** (a dedicated document written before the skill existed) or **done** (set and tests pass the self-audit). Sections and sets are candidates to check, not finished work.

| Wave | Unit                                                                                                    | State   | Notes                                                                                         |
| ---- | ------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------- |
| 1    | [foundation/text-versioning](../../../packages/foundation/text-versioning/CONTRACT.md)                  | done    | The worked example: IDs TV-1 to TV-22, tests mapped, three tests added (TV-2/3, TV-4, TV-21). |
| 1    | [foundation/config](../../../packages/foundation/config/REQUIREMENTS.md)                                | stub    | Development configuration only; consumers are development dependencies.                       |
| 1    | [foundation/object-storage](../../../packages/foundation/object-storage/REQUIREMENTS.md)                | stub    |                                                                                               |
| 1    | [foundation/temporal-payloads](../../../packages/foundation/temporal-payloads/REQUIREMENTS.md)          | stub    | Depends on object-storage.                                                                    |
| 1    | [foundation/cache](../../../packages/foundation/cache/README.md#requirements)                           | section | Close to the shape; its public surface table copies configuration values.                     |
| 1    | [foundation/db](../../../packages/foundation/db/README.md#requirements)                                 | section |                                                                                               |
| 1    | [foundation/observability](../../../packages/foundation/observability/README.md#requirements)           | section |                                                                                               |
| 1    | [platform/authn](../../../packages/platform/authn/README.md#requirements)                               | section |                                                                                               |
| 1    | [platform/document-collections](../../../packages/platform/document-collections/README.md#requirements) | section | Long README; known limitations mixed with requirements.                                       |
| 2    | [ai/models](../../../packages/ai/models/CONTRACT.md)                                                    | set     |                                                                                               |
| 2    | [ai/agents](../../../packages/ai/agents/REQUIREMENTS.md)                                                | set     | Detailed; check for realization and size.                                                     |
| 2    | [commerce/usage](../../../packages/commerce/usage/REQUIREMENTS.md)                                      | set     |                                                                                               |
| 2    | [commerce/entitlements](../../../packages/commerce/entitlements/CONTRACT.md)                            | set     | No runtime consumers today.                                                                   |
| 3    | [domain/storyteller](../../../packages/domain/storyteller/README.md#requirements)                       | section |                                                                                               |
| 3    | [domain/stories](../../../packages/domain/stories/REQUIREMENTS.md)                                      | set     |                                                                                               |
| 3    | [domain/content-packages](../../../packages/domain/content-packages/README.md#requirements)             | section |                                                                                               |
| 3    | [domain/story-play](../../../packages/domain/story-play/REQUIREMENTS.md)                                | set     | Largest consumer graph; do after its providers.                                               |
| 3    | [domain/admin](../../../packages/domain/admin/REQUIREMENTS.md)                                          | set     |                                                                                               |
| 4    | [web/http](../../../packages/web/http/REQUIREMENTS.md)                                                  | stub    | A transport library, not a screen package: use the library row of the unit kinds table.       |
| 4    | [web/design-system](../../../packages/web/design-system/REQUIREMENTS.md)                                | stub    | README carries registry hashes and licensing; not requirements.                               |
| 4    | [web/document-viewer](../../../packages/web/document-viewer/REQUIREMENTS.md)                            | stub    |                                                                                               |
| 4    | [web/authn](../../../packages/web/authn/REQUIREMENTS.md)                                                | stub    |                                                                                               |
| 4    | [web/library](../../../packages/web/library/REQUIREMENTS.md)                                            | stub    |                                                                                               |
| 4    | [web/stories](../../../packages/web/stories/REQUIREMENTS.md)                                            | stub    |                                                                                               |
| 4    | [web/story-play](../../../packages/web/story-play/REQUIREMENTS.md)                                      | stub    |                                                                                               |
| 4    | [web/story-workbench](../../../packages/web/story-workbench/REQUIREMENTS.md)                            | stub    |                                                                                               |
| 4    | [web/admin](../../../packages/web/admin/REQUIREMENTS.md)                                                | set     |                                                                                               |
| 5    | [apps/api](../../../apps/api/REQUIREMENTS.md)                                                           | set     |                                                                                               |
| 5    | [apps/web](../../../apps/web/README.md#requirements)                                                    | section |                                                                                               |
| 5    | [apps/worker](../../../apps/worker/README.md#requirements)                                              | section |                                                                                               |
| 6    | [tools/db-migrations](../../../tools/db-migrations/README.md#requirements)                              | section |                                                                                               |
| 6    | [tools/storyteller-publish](../../../tools/storyteller-publish/REQUIREMENTS.md)                         | stub    |                                                                                               |
| 6    | [tools/api-integration](../../../tools/api-integration/REQUIREMENTS.md)                                 | stub    | A verification harness; check whether it has consumers that need a set.                       |
| 6    | `tools/verification`                                                                                    | missing | No README and no requirement set; write both.                                                 |
| —    | [infra/host](../../../infra/host/REQUIREMENTS.md)                                                       | stub    |                                                                                               |
| —    | [infra/clusters](../../../infra/clusters/REQUIREMENTS.md)                                               | stub    |                                                                                               |
| —    | [infra/platform/gateway](../../../infra/platform/gateway/REQUIREMENTS.md)                               | stub    |                                                                                               |
| —    | [infra/development](../../../infra/development/README.md#requirements)                                  | section |                                                                                               |
| —    | [infra/monitoring](../../../infra/monitoring/REQUIREMENTS.md)                                           | set     |                                                                                               |
| —    | [infra/images](../../../infra/images/README.md#requirements)                                            | section |                                                                                               |
| —    | [infra/workloads](../../../infra/workloads/README.md#requirements)                                      | section |                                                                                               |
| —    | [infra/environments](../../../infra/environments/README.md#requirements)                                | section |                                                                                               |
| —    | [infra/verification](../../../infra/verification/README.md#requirements)                                | section |                                                                                               |
| —    | [infra/platform/common](../../../infra/platform/common/README.md#requirements)                          | section |                                                                                               |
| —    | [infra/platform/postgres](../../../infra/platform/postgres/README.md#requirements)                      | section |                                                                                               |
| —    | [infra/platform/temporal](../../../infra/platform/temporal/README.md#requirements)                      | section |                                                                                               |
| —    | [infra/platform/redis](../../../infra/platform/redis/README.md#requirements)                            | section |                                                                                               |
| —    | [infra/platform/rabbitmq](../../../infra/platform/rabbitmq/README.md#requirements)                      | section | Keeping RabbitMQ is an open owner question.                                                   |
| —    | [infra/platform/object-storage](../../../infra/platform/object-storage/README.md#requirements)          | section |                                                                                               |
| —    | [infra/platform/observability](../../../infra/platform/observability/REQUIREMENTS.md)                   | set     |                                                                                               |

`packages/commerce/billing` and `packages/commerce/pricing` are README-only reservations with no code and no consumers. They get no requirement set; their intended capabilities belong in the product specification or the backlog (owner question).
