# Continuing a story

**Type:** runtime flow view. **Concern:** how does a participant's choice become the next published passage, and what happens when part of it fails? Starting a story reuses the same execution ([starting a story](starting-a-story.md)).

> _Target_ ([Story Play renewal](../../../work/open/story-play-renewal/PROPOSAL.md), owner-approved 2026-12-18). This view describes the current source. In the target there is no quote step and no command key. The choice names its passage and option and echoes the maximum the story view showed. A repeated choice is recognised from that identity before any admission check. A retry names the failed attempt and continues in the same workspace.

**Requirements this flow keeps:**
- [Continuing a story](../../../packages/domain/story-play/REQUIREMENTS.md#continuing-a-story), [commands, quotes and consent](../../../packages/domain/story-play/REQUIREMENTS.md#admitting-a-step), [writing execution](../../../packages/domain/story-play/REQUIREMENTS.md#the-storytellers-step) and [publication](../../../packages/domain/story-play/REQUIREMENTS.md#publication) (Story Play).
- [Financial integrity: required behavior](../../system/financial-integrity.md#required-behavior) and [invariants](../../system/financial-integrity.md#invariants) (spending).
- [Data integrity: required behavior](../../system/data-integrity.md#required-behavior) (command identity, reads and progress hints) and [invariants](../../system/data-integrity.md#invariants) (an acknowledgement is not a committed result).

## Normal path

```mermaid
---
title: A choice becomes the next passage
---
sequenceDiagram
    autonumber
    actor P as Participant
    participant Web
    participant API as API (story-play)
    participant PG as PostgreSQL
    participant T as Temporal
    participant W as Worker (story-play)
    participant OR as OpenRouter
    participant R as Redis
    P->>Web: choose an option
    Web->>API: quote for the choice
    API-->>Web: signed quote
    Web->>API: decision command (command key, quote, consent)
    API->>PG: one transaction: receipt, admission, attempt, Usage operation
    API-->>Web: accepted
    API->>T: start the attempt workflow
    T->>W: run the attempt
    W->>PG: bind the attempt, open its private working set
    loop each writer step
        W->>PG: reserve and authorize one send (Usage)
        W->>OR: model request, sent once
        OR-->>W: reply and cost
        W->>PG: store the result and settle the charge
        W->>PG: tool effects on the working set
    end
    W->>PG: seal the proposal, close the money side
    W->>PG: publish: passage, edition, documents, offered options
    W->>R: progress hint (no content)
    R-->>API: hint
    API-->>Web: something changed (SSE)
    Web->>API: read the story
    API-->>Web: the new passage and its options
```

1. **Quote and consent.** The participant's browser asks for a signed quote that binds the actor, the choice and the price terms, then sends the decision with a command key and consent.
2. **Admission.** One transaction checks the quote, the current passage and the choice, records the receipt, admission and attempt, and opens the financial operation in Usage. A repeated command key returns the original receipt with no new effect.
3. **Start.** After the commit, the API starts the attempt workflow. The response never waits for or depends on that start.
4. **Writing.** The Worker binds the attempt to exactly one execution and runs the Storyteller's turn. Each model call is a paid step: reserved, authorized for one send, sent once, stored and settled. File operations go to the attempt's private working set; nothing there is visible to the participant.
5. **Seal and publication.** The Storyteller submits one proposal, which seals the attempt. When the money side is clear, publication commits the passage, its documents, the offered options and the attempt's final state in one transaction.
6. **Return to the browser.** A content-free hint goes through Redis to the API, which tells the open browser that something changed. The API publishes hints the same way for changes it commits itself, such as an admission. The browser reads the story again; the read is authorized and is the only source of content.

## Failure paths

| What fails | What happens | Who resolves it |
| --- | --- | --- |
| The same choice is sent twice, or two choices race for one passage | One admission wins; the others replay its receipt or read the current state, with no new expense | Admission transaction |
| The quote expired or no longer matches | Refused before any effect; the browser asks for a new quote | Participant |
| The workflow start is lost (crash, unavailable Temporal) | The admission is committed; the reconcile workflow finds the unstarted attempt and starts it | Reconcile workflow, every 60 seconds |
| A model reply is lost | The Worker asks the database what happened and sends again only if the call is proven unsent | Worker, through Usage |
| A charge or effect is uncertain | The operation is held; publication waits until it is resolved | Operator recovery in Usage |
| The writer fails or is cut off | The attempt ends as a resolved failure; the last published passage stays current and no other choice is substituted | Participant, by an explicit retry with a new quote and consent |
| The hint is lost | Nothing is lost; the next read shows the new passage | Browser's next read |
| The browser loses the command response | The command key replays the original receipt | Browser, by repeating the same command |
