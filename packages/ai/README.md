# AI family

The **ai** family has two workspaces under `packages/ai/`. Family directories are navigation only, not workspaces or deployment boundaries.

| Workspace | Package | Role |
| --- | --- | --- |
| [agents](agents/README.md) | `@offscreen/agents` | Runs one admitted agent task (`./turn`, `./composition`). Domain consumers compose native SDK primitives. |
| [models](models/README.md) | `@offscreen/models` | Entry `./execution` only: guarded step, stream guard and step invoker over the native OpenRouter adapter. |

## Adjacent owners

- **Storyteller** ([domain/storyteller](../domain/storyteller/)) owns domain instructions, task definitions, tools and narrative schemas.
- **Commerce** owns entitlement, spending authorization and financial settlement ([entitlements](../commerce/entitlements/), [usage](../commerce/usage/)).

## Composition boundary

Agents must **not** import Node-side Models. Domain consumers compose native SDK primitives; durable Workflows use the native Temporal integration and type-only Activity imports. Story Play composes both packages and is the only path from the Worker to them. A funded composition must meet the obligations in the [Models requirements](models/CONTRACT.md#requirements).
