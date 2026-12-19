# Starting a story

**Type:** runtime flow view. **Concern:** how does a new story reach its first passage, from a prepared experience or from a Story Prompt, and what happens when the opening cannot run? Each generated mission runs like a continuation ([continuing a story](continuing-a-story.md)).

**Requirements this flow keeps:** [starting a story](../../../packages/domain/story-play/REQUIREMENTS.md#starting-a-story) and [admitting a step](../../../packages/domain/story-play/REQUIREMENTS.md#admitting-a-step) (Story Play); [financial integrity](../../system/financial-integrity.md#required-behavior) (spending).

## Prepared experience

One transaction verifies the reviewed release, creates the story and publishes the release as its first passage. There is no workflow, no model call and no financial operation.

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
    Web->>API: start (client key, echoed maximum)
    API->>PG: one transaction: story, creation receipt, opening step, Usage operation
    API-->>Web: the start's state
    API->>W: start the attempt (through Temporal)
    W->>PG: write the foundation and passage 1 in one step
    W->>PG: publish both together
    Web->>API: start status by client key, then open the story
```

1. **Start.** The browser sends the start once, under a client key it wrote down first, with the maximum the start offer reported. One transaction creates the story, its creation receipt and one opening step with its financial operation. A start is refused before any effect when it cannot be admitted.
2. **Opening step.** The Storyteller writes the Library's foundation and passage 1 in one step; they publish together.
3. **Status.** The browser reads the start by its client key (`/stories/starts/<clientKey>`) and shows its state honestly; when it is playable the participant chooses to open the story.

## Failure paths

| What fails | What happens | Who resolves it |
| --- | --- | --- |
| The start cannot be admitted (allowance, limit, writing unavailable, maximum changed) | Refused before any effect; no story is created | Participant |
| The browser loses the answer | The start status by client key tells whether it started; the start is never resent | Participant, by checking the status |
| The workflow start is lost | The recovery schedule finds the unstarted attempt and starts it | Worker recovery |
| The opening step fails | The story keeps no passage; a retry names the failed attempt and continues in the same workspace | Participant, by an explicit retry |
