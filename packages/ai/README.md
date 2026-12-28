# AI family

The **ai** family has three workspaces under `packages/ai/`. Family directories are navigation only, not workspaces or deployment boundaries.

| Workspace | Package | Role |
| --- | --- | --- |
| [agents](agents/README.md) | `@offscreen/agents` | Runs one admitted agent task (`./turn`, `./composition`) and keeps the record of its tool calls (`./persistence`, `./db`). Domain consumers compose native SDK primitives. |
| [models](models/README.md) | `@offscreen/models` | Entry `./execution` only: guarded step, stream guard and step invoker over the native OpenRouter adapter. |
| [model-execution](model-execution/README.md) | `@offscreen/model-execution` | One funded model call and its recovery over Models, Usage and Text Versioning; `generateStep` adapts an Agents step to it. One funded image job, with the Temporal Workflow and Activities that run it to its end. |

## Adjacent owners

- **Storyteller** ([domain/storyteller](../domain/storyteller/)) owns the instructions, task definitions, tools and schemas of today's one agent.
- **Commerce** owns entitlement, spending authorization and financial settlement ([entitlements](../commerce/entitlements/), [usage](../commerce/usage/)).

## Composition boundary

Agents must **not** import Node-side Models. Domain consumers compose native SDK primitives; durable Workflows use the native Temporal integration and type-only Activity imports. Funded calls go through `@offscreen/model-execution`; any server-side consumer composes it, today Story Play, and the Worker reaches Models only through such a consumer. A funded composition must meet the obligations in the [Models requirements](models/REQUIREMENTS.md).
