# Architecture

The architecture description of Storyhand: its parts, how they relate, and the principles that govern them. It describes the current source on `main`, explains how the design meets the [system requirements](../system/README.md) and states no requirements itself. How it is written and audited is the [architecture documentation rule](../../.agents/rules/architecture-documentation.md); what the product must do is the [product specification](../product/README.md); why fundamental choices were made is in the [decision records](../decisions/README.md).

## Scope

Storyhand's Web, API and Worker applications, the packages they compose, the stores and services they run on, and the environments they are deployed to. Coding-agent tooling and the repository's own engineering tools are out of scope.

## Which view answers my question

| Reader | Concern | View |
| --- | --- | --- |
| Everyone | What is in scope, and where is the answer? | This page |
| New engineer, security reviewer | What surrounds the system, and what crosses each boundary? | [Context](context.md) |
| Designer, reviewer | Which principles and fundamental choices shape everything? | [Solution strategy](solution-strategy.md) |
| New engineer, designer | What are the parts, and what does each own? | [Building blocks](building-blocks.md) |
| Designer, reviewer | Where does each kind of data live, and who is its authority? | [Information](information.md) |
| Designer, operator | How does a consequential flow behave, including when it fails? | Runtime: [starting a story](runtime/starting-a-story.md), [continuing a story](runtime/continuing-a-story.md) |
| Operator | What runs where? | [Deployment](deployment.md) |
| Owner, designer, operator | How much does each part carry, how does it grow, and is that enough for the design load? | [Capacity](capacity.md) |
| Designer, reviewer | How does a cross-cutting mechanism work everywhere? | Concepts: [identity and authorization](concepts/identity-and-authorization.md), [transactions and idempotency](concepts/transactions-and-idempotency.md), [durable execution](concepts/durable-execution.md), [cost control](concepts/cost-control.md), [telemetry](concepts/telemetry.md), [state and data in the browser](concepts/browser-state.md) |
| Security reviewer | What is protected, from what, and how? | [Threat model](threat-model.md) |
| Owner, designer | What is known to be weak? | [Risks and debt](risks-and-debt.md) |

## Quality goals

1. **Money is never lost track of.** Every provider charge stays within its limits, is charged once and is known or marked as an estimate ([financial integrity](../system/financial-integrity.md#required-behavior)).
2. **A participant's story is theirs alone.** No account reads or acts on another's stories, and no operator exceeds a grant ([authorization](../system/identity-and-access.md#authorization)).
3. **Published history is exact and permanent.** A passage, once published, is kept exactly as it was, with what it was made from ([Story Play publication](../../packages/domain/story-play/REQUIREMENTS.md#publication)).
4. **Interrupted work recovers without repeating effects.** A crash, a lost message or a timeout never sends a paid request twice or loses admitted work ([durability and recovery](../system/durability-and-recovery.md#required-behavior)).
