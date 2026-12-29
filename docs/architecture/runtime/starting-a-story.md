# Starting a story

**Type:** runtime flow view. **Concern:** how does a new story reach its first passage, from a Story Prompt, and what happens when its setup or its first passage cannot be written? A story is set up first, and its first passage waits until it is asked for. Each generated mission runs like a continuation ([continuing a story](continuing-a-story.md)).

**Requirements this flow keeps:** [starting a story](../../../packages/domain/story-play/REQUIREMENTS.md#starting-a-story), [the setup](../../../packages/domain/story-play/REQUIREMENTS.md#the-setup) and [admitting a step](../../../packages/domain/story-play/REQUIREMENTS.md#admitting-a-step) (Story Play); [financial integrity](../../system/financial-integrity.md#required-behavior) (spending).

## Story Prompt

```mermaid
---
title: A Story Prompt becomes a setup, and then the first passage
---
sequenceDiagram
    autonumber
    actor P as Participant
    participant Web
    participant API as API (story-play)
    participant PG as PostgreSQL
    participant W as Worker (story-play)
    P->>Web: Story Prompt, optional profile, storyteller prompt and collections
    Web->>API: start (client key, echoed maximum)
    API->>PG: one transaction: story, creation receipt, setup step, Usage operation
    API-->>Web: the start's state
    API->>W: start the attempt (through Temporal)
    W->>PG: write the setup's documents
    W->>PG: publish them as the current setup
    Web->>API: start status by client key, then open the story
    P->>Web: ask for the first passage
    Web->>API: first passage (setup number, echoed maximum)
    API->>PG: one transaction: opening step, Usage operation
    API->>W: start the attempt (through Temporal)
    W->>PG: write passage 1
    W->>PG: publish it
```

1. **Start.** The browser sends the start once, under a client key it wrote down first, with the maximum the start offer reported. One transaction creates the story, its creation receipt and the first setup step with its financial operation. A start is refused before any effect when it cannot be admitted.
2. **Setup step.** The Storyteller writes the documents that the story rests on, and no passage. They are published together, as the current setup.
3. **Status.** The browser reads the start by its client key (`/stories/starts/<clientKey>`) and shows its state honestly. When the story is set up, the participant opens its page. Nothing more runs or is charged until they ask.
4. **First passage.** The participant asks for it from the story's page, naming the current setup (`POST /api/stories/{storyId}/setups/{setup}/first-passage`). One transaction creates the opening step with its financial operation, and the story begins.
5. **Opening step.** The Storyteller writes passage 1 from the setup, and it is published.

Before the story begins, the participant can also change the Story Prompt, keep the setup or ask for another one ([the setup](../../../packages/domain/story-play/REQUIREMENTS.md#the-setup)).

## Failure paths

| What fails | What happens | Who resolves it |
| --- | --- | --- |
| The start cannot be admitted (allowance, limit, writing unavailable, maximum changed) | Refused before any effect; no story is created | Participant |
| The browser loses the answer | The start status by client key tells whether it started; the start is never resent | Participant, by checking the status |
| The workflow start is lost | The recovery schedule finds the unstarted attempt and starts it | Worker recovery |
| The setup step fails | The story keeps no new setup, and an earlier one stays current; a retry names the failed attempt and continues in the same workspace. It is not offered once the Story Prompt has changed | Participant, by an explicit retry or by asking for another setup |
| The first passage cannot be admitted | Refused before any effect; the story stays set up | Participant |
| The opening step fails | The story keeps its setup and no passage; a retry names the failed attempt and continues in the same workspace | Participant, by an explicit retry |
