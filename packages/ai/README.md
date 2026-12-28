# AI family

The **ai** family has five workspaces under `packages/ai/`. Family directories are navigation only, not workspaces or deployment boundaries.

| Workspace | Package | Role |
| --- | --- | --- |
| [agents](agents/README.md) | `@offscreen/agents` | Runs one admitted agent task (`./turn`, `./composition`) and keeps the record of its tool calls (`./persistence`, `./db`). Domain consumers compose native SDK primitives. |
| [models](models/README.md) | `@offscreen/models` | `./schemas` (browser safe): a model's settings. `./execution`: what follows from them, and one guarded step over the native OpenRouter adapter. |
| [images](images/README.md) | `@offscreen/images` | One asynchronous text-to-image job at a supplier, one bounded step a call. |
| [model-execution](model-execution/README.md) | `@offscreen/model-execution` | One funded model call and its recovery over Models, Usage and Text Versioning; `generateStep` adapts an Agents step to it. |
| [image-jobs](image-jobs/README.md) | `@offscreen/image-jobs` | One funded image job over Images, Usage and Object Storage, with the Temporal Workflow and Activities that run it to its end. |

## Adjacent owners

- **Storyteller** ([domain/storyteller](../domain/storyteller/)) owns the instructions, task definitions, tools and schemas of today's one agent.
- **Commerce** owns entitlement, spending authorization and financial settlement ([entitlements](../commerce/entitlements/), [usage](../commerce/usage/)).

## Composition boundary

Agents must **not** import Node-side Models. Domain consumers compose native SDK primitives; durable Workflows use the native Temporal integration and type-only Activity imports. Funded model calls go through `@offscreen/model-execution` and funded image jobs through `@offscreen/image-jobs`; any server-side consumer composes it, today Story Play, and the Worker reaches Models only through such a consumer. A funded composition must meet the obligations in the [Models requirements](models/REQUIREMENTS.md).
