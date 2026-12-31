# Threat model

**Type:** threat model view. **Concern:** what does Storyhand protect, from what, and how?[Threats without a mitigation are in risks and debt](risks-and-debt.md).

## Assets

| Asset | Why it matters |
| --- | --- |
| Accounts and sessions | Whoever holds a session acts as that participant or operator |
| Story text, the Library and the Storyteller's workspace | Private creative work; a participant's stories are theirs alone |
| Money: the provider account and each account's allowance | Every model request is paid; a runaway or duplicated request costs real money |
| Operator powers | An operator can read accounts and change allowances |
| Secrets: database roles, the payload encryption keys, the model provider key | Each opens one of the assets above |

## Trust boundaries

```mermaid
---
title: Trust boundaries
---
flowchart LR
    subgraph Untrusted
        Browser([Browser])
        Model([Model output])
    end
    subgraph Edge[Authenticated edge]
        Web[Web]
        API[API]
    end
    subgraph Core[Owning packages and stores]
        Packages[Package operations]
        PG[(PostgreSQL)]
        Temporal[Temporal]
        Redis[(Redis)]
    end
    OpenRouter([OpenRouter])
    Browser -->|cookie session, owner tag| API
    Browser --> Web
    Web -->|session lookup| API
    API -->|authenticated actor| Packages
    Packages --> PG
    Packages -->|encrypted payloads| Temporal
    Packages -->|content-free hints| Redis
    Packages -->|paid, once per permit| OpenRouter
    Model -->|proposals only| Packages
```

Everything from the browser is untrusted until the API has resolved a session and the owning package has authorized the action. Model output is untrusted too: it is a proposal, never an effect ([P8](solution-strategy.md#p8-the-model-proposes-the-system-decides)).

## Threats and mitigations

| Threat | Mitigation | Requirement |
| --- | --- | --- |
| A forged, expired or revoked session is used | The API resolves every protected request to a verified, database-backed session and fails closed ([identity and authorization](concepts/identity-and-authorization.md)) | [Authentication](../system/identity-and-access.md#authentication) |
| A tab left open acts as a different account after a new sign-in | The API compares the owner tag with the session's account and refuses a mismatch | [Authentication](../system/identity-and-access.md#authentication) |
| A participant reads or acts on another participant's story by guessing an identifier | The owning package authorizes every read and command against committed state; a foreign resource looks absent | [Authorization](../system/identity-and-access.md#authorization) |
| A live stream keeps reading after access is revoked | Hints carry no content; the stream re-checks authority before every read it triggers | [Authorization](../system/identity-and-access.md#authorization), [what a response carries](../system/privacy-and-data-lifecycle.md#what-a-response-carries) |
| Repeated or racing requests spend twice or exceed a limit | Signed quotes, command keys and receipts; the whole-task envelope held under the finance lock (replaced by admission by what is spent and at most three at once, not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631)); one send per permit ([cost control](concepts/cost-control.md)) | [Financial integrity](../system/financial-integrity.md#required-behavior), [Usage invariants](../../packages/commerce/usage/REQUIREMENTS.md#invariants) |
| Text in a prompt or the Library steers the model into effects, spending or disclosure | The model acts only through its tools on the attempt's private working set, within the captured configuration and budget; publication is checked by the owning package | [Writing execution](../../packages/domain/story-play/REQUIREMENTS.md#the-storytellers-step) |
| Story text leaks into a provider request beyond what a step needs | Each step's input is assembled by story-play from the story's own sources and recorded before it is sent | [Writing execution](../../packages/domain/story-play/REQUIREMENTS.md#the-storytellers-step) (input capture before dispatch) |
| Story text is readable in workflow history or object storage | Every Temporal payload is encrypted with a rotating key before it leaves the process | [Secrets and credentials](../system/security-boundaries.md#secrets-and-credentials), [erasure](../system/privacy-and-data-lifecycle.md#erasure) |
| Story text leaks through telemetry | Activity records are metadata only; agent traces go to a separate, default-off tracer ([telemetry](concepts/telemetry.md)) | [Privacy invariants](../system/privacy-and-data-lifecycle.md#invariants) |
| An operator reads or changes accounts beyond their grant | Grants are checked at database time; every disclosure and change attempt is audited before it takes effect; an ungranted account looks absent | [Admin invariants](../../packages/domain/admin/REQUIREMENTS.md#invariants) |
| Server code or a secret reaches the browser bundle | Browser packages cannot import server entries, database drivers or secrets ([P3](solution-strategy.md#p3-the-browser-side-is-separate)) | [Secrets and credentials](../system/security-boundaries.md#secrets-and-credentials) |
| A compromised application rewrites stored story text or financial history | Separate migration and runtime database roles; the runtime role cannot update or delete document content, and Usage's runtime role cannot rewrite or delete its immutable policy, observation or administration records | [Usage](../../packages/commerce/usage/REQUIREMENTS.md#owned-data), [Document Collections](../../packages/platform/document-collections/REQUIREMENTS.md#owned-data) |
