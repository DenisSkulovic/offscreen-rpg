# Continuing a story

**Type:** runtime flow view. **Concern:** how does a participant's choice become the next published passage, and what happens when part of it fails? Starting a story reuses the same execution ([starting a story](starting-a-story.md)).

**Requirements this flow keeps:**
- [Continuing a story](../../../packages/domain/story-play/REQUIREMENTS.md#continuing-a-story), [admitting a step](../../../packages/domain/story-play/REQUIREMENTS.md#admitting-a-step), [writing execution](../../../packages/domain/story-play/REQUIREMENTS.md#the-storytellers-step) and [publication](../../../packages/domain/story-play/REQUIREMENTS.md#publication) (Story Play).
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
    Web->>API: choose (passage, option)
    API->>PG: one transaction: admission, attempt, Usage operation
    API->>T: start the attempt workflow, within a short deadline
    API-->>Web: accepted, also when the start failed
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

1. **Choice.** The browser sends the passage and the option; the click is the consent.
2. **Admission.** One transaction checks that the passage is current, and records the admission and attempt and opens the financial operation in Usage. A repeated choice is recognised from its passage and option before any admission check and returns the same result.
3. **Start.** After the commit, the API starts the attempt workflow and gives that start a short deadline ([API-33](../../../apps/api/REQUIREMENTS.md#required-behavior)). The response follows it and is the same whether the start succeeded, failed or ran out of time, because the committed attempt is enough for the reconcile workflow to start it.
4. **Writing.** The Worker binds the attempt to exactly one execution and runs the Storyteller's turn. Each model call is a paid step: reserved, authorized for one send, sent once, stored and settled. File operations go to the attempt's private working set; nothing there is visible to the participant.
5. **Seal and publication.** The Storyteller submits one proposal, which seals the attempt. When the money side is clear, publication commits the passage, its documents, the offered options and the attempt's final state in one transaction.
6. **Return to the browser.** A content-free hint goes through Redis to the API, which tells the open browser that something changed. The API publishes hints the same way for changes it commits itself, such as an admission. The browser reads the story again; the read is authorized and is the only source of content.

## Failure paths

| What fails | What happens | Who resolves it |
| --- | --- | --- |
| The same choice is sent twice, or two choices race for one passage | One admission wins; the others are recognised from the passage and option or read the current state, with no new expense | Admission transaction |
| The workflow start is lost (crash, unavailable Temporal) | The admission is committed; the reconcile workflow finds the unstarted attempt and starts it | Reconcile workflow, on its schedule |
| A model reply is lost | The Worker asks the database what happened and sends again only if the call is proven unsent | Worker, through Usage |
| A tool effect is unresolved | The attempt fails; what the workspace holds stays, and the retry continues from it | Participant, by an explicit retry naming the failed attempt |
| The writer fails or is cut off | The attempt ends as a resolved failure; the last published passage stays current and no other choice is substituted | Participant, by an explicit retry naming the failed attempt |
| The hint is lost | Nothing is lost; the next read shows the new passage | Browser's next read |
| The browser loses the command response | The repeated choice is recognised from its passage and option | Browser, by repeating the same choice |
