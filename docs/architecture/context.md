# Context

**Type:** system context view (C4 level 1). **Concern:** what surrounds Storyhand, and what crosses each boundary? The parts inside are in [building blocks](building-blocks.md).

```mermaid
---
title: Storyhand system context (C4 level 1)
---
flowchart LR
    Participant([Participant])
    Visitor([Visitor])
    Operator([Operator])
    Storyhand[Storyhand]
    GitHub[GitHub<br/>sign-in]
    OpenRouter[OpenRouter<br/>model routing]
    Providers[Model providers]
    Telemetry[Telemetry backends<br/>OpenTelemetry, Phoenix]
    Visitor -->|reads the welcome page| Storyhand
    Participant -->|creates and steers stories| Storyhand
    Operator -->|administers accounts and spending| Storyhand
    Storyhand -->|OAuth sign-in| GitHub
    Storyhand -->|model requests, paid| OpenRouter
    OpenRouter --> Providers
    Storyhand -->|logs, traces, metrics, agent traces| Telemetry
```

## Users

| User | What they do with Storyhand | Product description |
| --- | --- | --- |
| Visitor | Reads the welcome page without an account | [stakeholders](../product/foundations/stakeholders.md) |
| Participant | Signs in, creates stories, reads passages and chooses options | [stakeholders](../product/foundations/stakeholders.md) |
| Operator | Reads accounts and spending and sets allowances, in a separate area of the same web application | [operator stakeholders](../product/foundations/stakeholders.md#operator) |

## External systems

| System | What crosses the boundary | Direction |
| --- | --- | --- |
| GitHub | The OAuth sign-in exchange: the participant's GitHub identity in, nothing about stories out | Storyhand calls GitHub |
| OpenRouter | Model requests carrying the Storyteller's instructions and the story material it needs, and the generated replies and their cost. Each request spends money. | Storyhand calls OpenRouter |
| Model providers | Reached only through OpenRouter; Storyhand holds no direct provider account | OpenRouter calls them |
| Telemetry backends | Logs, traces and metrics through an OpenTelemetry collector; agent traces to Phoenix. Off unless configured. | Storyhand exports |

Durable execution (Temporal), PostgreSQL, object storage and Redis are operated as part of Storyhand, not consumed as external services; they are in [building blocks](building-blocks.md) and [deployment](deployment.md).
