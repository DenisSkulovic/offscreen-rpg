# AI family

The **ai** family has two active workspace owners under `packages/ai/`. Family directories are navigation only, not workspaces or deployment boundaries.

| Workspace | Package | Role |
| --- | --- | --- |
| [agent-core](agent-core/README.md) | `@offscreen/agent-core` | Workflow-safe agent execution (Vercel AI SDK + Temporal). |
| [inference](inference/README.md) | `@offscreen/inference` | Authorized model requests, internal model routing, provider adapters, wire and normalized usage metering. |

## Adjacent owners

- **Storyteller** ([domain/storyteller](../domain/storyteller/)) owns domain instructions, task definitions, tools and narrative schemas.
- **Commerce** owns entitlement, spending authorization and financial settlement ([entitlements](../commerce/entitlements/), [usage](../commerce/usage/)).

## Composition boundary

Agent Core must remain Workflow-safe and must **not** import Node-side Inference. Worker composition connects the two execution environments: Core uses a Temporal model Activity; the Worker supplies the guarded Node adapter and custody clients.

## E1 scope

Current implementations are bounded **E1 foundations**, not fully integrated production capabilities. Source construction, native paid-lane qualification and production consumers remain on their existing proof boundaries.