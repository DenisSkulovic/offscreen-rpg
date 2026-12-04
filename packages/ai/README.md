# AI family

The **ai** family has two active workspace owners under `packages/ai/`. Family directories are navigation only, not workspaces or deployment boundaries.

| Workspace | Package | Role |
| --- | --- | --- |
| [agents](agents/README.md) | `@offscreen/agents` | Retained legacy Workflow-safe mission contracts; no new generic engine, H01 custody gate. |
| [models](models/README.md) | `@offscreen/models` | Retained provider-free utilities; selected AI-D01 offline native OpenRouter adapter proof, future trusted configuration/authorized dispatch gated. |

## Adjacent owners

- **Storyteller** ([domain/storyteller](../domain/storyteller/)) owns domain instructions, task definitions, tools and narrative schemas.
- **Commerce** owns entitlement, spending authorization and financial settlement ([entitlements](../commerce/entitlements/), [usage](../commerce/usage/)).

## Composition boundary

Agent Core remains Workflow-safe and must **not** import Node-side Models. New domain consumers compose native SDK primitives; actual durable Workflows use the native Temporal integration and type-only Activity imports. The Worker has no compiled workload. Any future authorized Node-side adapter/financial custody composition needs the C01 and H02 proof applicable to it. The [ratified AI-D01 E1](../../docs/technical/platform/inference.md#ai-d01-openrouter-first-e1) is test-only and does not change application runtime closure.

## E1 scope

Current implementations are bounded **E1 foundations**, not fully integrated production capabilities. Source construction, native paid-lane qualification and production consumers remain on their existing proof boundaries.
