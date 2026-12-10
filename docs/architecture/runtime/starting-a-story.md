# Starting a story

**View:** runtime flow. **Concern:** how does a new story reach its first passage, from a prepared experience or from a Story Prompt, and what happens when the opening cannot run? Each generated mission runs like a continuation ([continuing a story](continuing-a-story.md)).

**Requirements this flow keeps:** [starting a story](../../../packages/domain/story-play/REQUIREMENTS.md#starting-a-story) and [commands, quotes and consent](../../../packages/domain/story-play/REQUIREMENTS.md#commands-quotes-and-consent) (Story Play); [selected authority and dispatch boundary](../../system/platform/spending-and-entitlements.md#selected-authority-and-dispatch-boundary) (spending).

## Prepared experience

The launch transaction verifies the reviewed release, creates the story and publishes the release as its first passage. There is no workflow, no model call and no financial operation.

## Story Prompt

```mermaid
---
title: A Story Prompt becomes the first passage
---
sequenceDiagram
    autonumber
    actor P as Participant
    participant Web
    participant API as API (story-play)
    participant PG as PostgreSQL
    participant W as Worker (story-play)
    P->>Web: Story Prompt, optional profile and settings
    Web->>API: quote, then launch command with consent
    API->>PG: one transaction: story, receipt, initialization admission, Usage operation
    API-->>Web: launch id
    API->>W: start initialization (through Temporal)
    W->>PG: publish the foundation (documents only, no options)
    W->>PG: admit the opening under the launch consent
    W->>PG: publish the first passage and its options
    Web->>API: launch status, then read the story
```

1. **Launch.** The launch is refused unless the initialization and the opening are affordable together. One transaction creates the story, the receipt and the initialization admission with its financial operation. The browser receives a launch id and can ask for its status at any time.
2. **Initialization.** The Storyteller writes the story's foundation into its Library. The foundation is published, but offers no options.
3. **Opening.** After the foundation commits, the opening is admitted automatically under the consent given at launch, funded separately, and written like a continuation. Its publication is the first passage.

## Failure paths

| What fails | What happens | Who resolves it |
| --- | --- | --- |
| The launch is not affordable, or the quote is invalid | Refused before any effect; no story is created | Participant |
| Consent expired or funding is short when the opening is due | The foundation is kept and the story records that its opening is blocked | Participant: a new quote and consent start the same opening, without regenerating the foundation |
| The opening admission is lost | The reconcile workflow admits due openings | Reconcile workflow |
| Initialization or opening fails | As for a continuation ([failure paths](continuing-a-story.md#failure-paths)) | As for a continuation |
