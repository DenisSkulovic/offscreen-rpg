# Story Play renewal | E1 target interface

The public surface the [baseline](../../../packages/domain/story-play/REQUIREMENTS.md) is realized behind (SP-150), fixed here so that the specification tests and the construction target the same names. It is the tech lead's interface design under the approved decisions. On construction it becomes the package's TypeScript types (the interface specification), and this page is retired.

## Entries

| Entry          | Runtime names                                       | Consumer                         |
| -------------- | --------------------------------------------------- | -------------------------------- |
| `.`            | `createStoryPlay`, `STORY_PLAY_REFUSALS`            | API                              |
| `./worker`     | `createStoryPlayWorker`, `STORY_PLAY_TASK_QUEUE`    | Worker                           |
| `./workflows`  | `stepAttemptWorkflow`, `recoveryWorkflow`           | Worker (bundled by path)         |
| `./inspection` | `createInspection`                                  | API and Worker, development only |
| `./schemas`    | the browser-safe request and response schemas below | web packages, API                |
| `./db`         | the tables                                          | migration registry               |

Nothing else is exported.

## `createStoryPlay(config): StoryPlay`

`config`: `db`; `release` (the starter release); `policy` (the execution policy: per mode, per step kind, the cap and the work limits, SP-31 and SP-197); `modes` (which modes this deployment offers, SP-122); `startAttempt(attemptId)` (starts durable execution after commit, SP-50; may fail); `notify(storyId)` (best effort, SP-180); `clock`.

Every method takes the authenticated `actor` (`{ userId }`) first. A method resolves to a result value; it throws only for an infrastructure failure, never for a refusal.

| Method                                                              | Input                                                                                                                                                                         | Success                                                                                                                   | Statements                     |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `start(actor, input)`                                               | `{ clientKey, mode, maximum, source }` where `source` is `{ kind: 'prompt', prompt, profile?, references? }` or `{ kind: 'prepared', pin, customization? }`; `inspect?: true` | `{ storyId, stepId \| null, replayed }`                                                                                   | SP-11 to SP-19, SP-30 to SP-39 |
| `readStart(actor, clientKey)`                                       |                                                                                                                                                                               | `{ state: 'not_found' }` or `{ state, storyId, step? }` with `state` one of `being_started`, `failed`, `held`, `playable` | SP-18                          |
| `choose(actor, input)`                                              | `{ storyId, passage, option, maximum }`                                                                                                                                       | `{ stepId, replayed }`                                                                                                    | SP-20 to SP-24, SP-30 to SP-39 |
| `retry(actor, input)`                                               | `{ storyId, attemptId, maximum }`                                                                                                                                             | `{ attemptId, replayed }`                                                                                                 | SP-40 to SP-44                 |
| `readStory(actor, storyId)`                                         |                                                                                                                                                                               | `StoryView`                                                                                                               | SP-89 to SP-93                 |
| `listStories(actor, cursor?)`                                       |                                                                                                                                                                               | `{ items: StorySummary[], next? }`                                                                                        | SP-97                          |
| `listPassages(actor, storyId, before?)`                             |                                                                                                                                                                               | `{ items: PassageSummary[], next? }` newest first                                                                         | SP-94                          |
| `readPassage(actor, storyId, number)`                               |                                                                                                                                                                               | `Passage`                                                                                                                 | SP-95                          |
| `readLibrary(actor, storyId, number, cursor?)`                      |                                                                                                                                                                               | ordinary documents live at that passage's edition                                                                         | SP-96                          |
| `readLibraryDocument(actor, storyId, number, documentId, version?)` |                                                                                                                                                                               | the exact version, or its history up to the passage                                                                       | SP-96                          |
| `subscribe(actor, storyId, signal)`                                 |                                                                                                                                                                               | an async iterable of `{ storyId }`                                                                                        | SP-100, SP-101                 |

A refusal is `{ refused: <code> }`, with `until` for `daily_steps_used_up` and `maximum` for `maximum_changed`.

## Refusal codes (`STORY_PLAY_REFUSALS`)

`invalid_input`, `not_found`, `profile_unavailable`, `experience_unavailable`, `customization_not_offered`, `start_conflict`, `mode_unavailable`, `inspection_unavailable`, `already_chosen`, `out_of_date`, `not_offered`, `maximum_changed`, `live_writing_unavailable`, `daily_steps_used_up`, `allowance_used_up`, `writing_unavailable`, `step_in_progress`, `writer_busy`, `not_retryable`, `outcome_uncertain`.

`not_found` covers a missing story, a story the actor cannot read, and a play command by a reader without play capability (SP-33, SP-39, SP-99).

## Shapes (`./schemas`)

```ts
Option        = { label: string; risk?: string }
StepState     = { state: 'writing'; activity: 'orienting' | 'researching' | 'reading' | 'drafting' | 'revising' | 'submitting' }
              | { state: 'failed'; reason: 'work_limit' | 'deadline' | 'invalid_proposal' | 'model_failure' | 'cancelled'; retry: { attemptId: string; maximum: Microusd } }
              | { state: 'held' }                                   // charge uncertain
StoryView     = { storyId; title; mode;
                  passage: Passage | null;                          // null before passage 1 (SP-89)
                  continuation: StepState | null;                   // the step from the current passage, or the opening
                  next: { maximum: Microusd; blocked?: 'live_writing_unavailable' | { code: 'daily_steps_used_up'; until: string } } | null }
Passage       = { number; title?: string; text: string; options: Option[]; chosen?: number;
                  provenance: 'authored' | 'storyteller'; profile: { id; revision } | null; edition: number; publishedAt }
PassageSummary = { number; title?; preview: string; publishedAt }
StorySummary  = { storyId; title; profileName?; state: 'being_started' | 'opening_failed' | 'playable' }
```

`Microusd` is a decimal integer string. `risk` is the option's known cost and risk.

## The Storyteller's tools (SP-54)

`library_list`, `library_search`, `library_read`, `library_history`, `passage_read`, `workspace_list`, `workspace_read`, `workspace_write`, `workspace_edit`, `workspace_move`, `workspace_delete`, `skill`, `skill_read`, `submit`.

`submit` input:

```ts
{ passage: { file: string } | { text: string };   // Markdown
  title?: string;
  options: Option[];                               // 2 to 5 (SP-192)
  publish: { file: string; path: string; spoiler?: boolean }[];   // new or revised Library documents from the workspace
  remove: string[];                                // Library paths
  atHand: string[] }                               // Library paths, at most 20
```

## Worker (`./worker`)

`createStoryPlayWorker(config)` returns `{ activities, ensureRecoverySchedule(client) }`. `config` adds the model transport per mode, the Temporal client for execution lookups, and the inspection preview sink (development only). The activity names are realization; the workflows' argument is the attempt id only.
