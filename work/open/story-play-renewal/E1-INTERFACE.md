# Story Play renewal | E1 target interface

The public surface the [baseline](../../../packages/domain/story-play/REQUIREMENTS.md) is realized behind (SP-150), fixed here so that the specification tests and the construction target the same names. It is the tech lead's interface design under the approved decisions. On construction it becomes the package's TypeScript types (the interface specification), and this page is retired.

## Entries

| Entry          | Runtime names                                                                                                                  | Consumer                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| `.`            | `createStoryPlay`, `STORY_PLAY_REFUSALS`                                                                                       | API                              |
| `./worker`     | `createStoryPlayWorker`                                                                                                        | Worker                           |
| `./workflows`  | `stepAttemptWorkflow`, `recoveryWorkflow`                                                                                      | Worker (bundled by path)         |
| `./inspection` | `createInspection`                                                                                                             | API and Worker, development only |
| `./schemas`    | the browser-safe request and response schemas below, `checkProposal` (SP-61, SP-62, SP-192 to SP-195) and `activityOf` (SP-92) | web packages, API, tests         |
| `./db`         | the tables                                                                                                                     | migration registry               |

Nothing else is exported.

The Temporal task queue name is the Worker's configuration, not an export of this package ([WRK-46](../../../apps/worker/REQUIREMENTS.md)).

## `createStoryPlay(config): StoryPlay`

`config`: `db`; `release` (the starter release); `deployment` (`development` or `release`, SP-122 and SP-142); `policy` (the execution policy: per mode, per step kind, the cap and the work limits, SP-31 and SP-197); `modes` (which modes this deployment offers, SP-122); `startAttempt(attemptId)` (starts durable execution after commit, SP-50; may fail); `notify(storyId)` (best effort, SP-180); `clock`.

Every method takes the authenticated `actor` (`{ userId }`) first. A method resolves to a result value; it throws only for an infrastructure failure, never for a refusal.

| Method                                                                     | Input                                                                                                                                                                         | Success                                                                                                                   | Statements                     |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `start(actor, input)`                                                      | `{ clientKey, mode, maximum, source }` where `source` is `{ kind: 'prompt', prompt, profile?, references? }` or `{ kind: 'prepared', pin, customization? }`; `inspect?: true` | `{ storyId, stepId \| null, replayed }`                                                                                   | SP-11 to SP-19, SP-30 to SP-39 |
| `readStart(actor, clientKey)`                                              |                                                                                                                                                                               | `{ state: 'not_found' }` or `{ state, storyId, step? }` with `state` one of `being_started`, `failed`, `held`, `playable` | SP-18                          |
| `choose(actor, input)`                                                     | `{ storyId, passage, option, maximum }`                                                                                                                                       | `{ stepId, replayed }`                                                                                                    | SP-20 to SP-24, SP-30 to SP-39 |
| `retry(actor, input)`                                                      | `{ storyId, attemptId, maximum }`                                                                                                                                             | `{ attemptId, replayed }`                                                                                                 | SP-40 to SP-44                 |
| `readStory(actor, storyId)`                                                |                                                                                                                                                                               | `StoryView`                                                                                                               | SP-89 to SP-93                 |
| `listStories(actor, cursor?)`                                              |                                                                                                                                                                               | `{ items: StorySummary[], next? }`                                                                                        | SP-97                          |
| `listPassages(actor, storyId, before?)`                                    |                                                                                                                                                                               | `{ items: PassageSummary[], next? }` newest first                                                                         | SP-94                          |
| `readPassage(actor, storyId, number)`                                      |                                                                                                                                                                               | `Passage`                                                                                                                 | SP-95                          |
| `readLibrary(actor, { storyId, passage, cursor? })`                        |                                                                                                                                                                               | ordinary documents live at that passage's edition, each marked whether it is at hand                                      | SP-96                          |
| `readLibraryDocument(actor, { storyId, passage, documentId, versionId? })` |                                                                                                                                                                               | the exact version as of that passage                                                                                      | SP-96                          |
| `readLibraryHistory(actor, { storyId, passage, documentId })`              |                                                                                                                                                                               | its versions up to that passage, oldest first                                                                             | SP-96                          |
| `eraseStory(storyId)`                                                      | trusted, no actor: called by the story's erasure                                                                                                                              | resolves when Story Play's content is erased                                                                              | SP-130, SP-131                 |
| `subscribe(actor, storyId, signal)`                                        |                                                                                                                                                                               | an async iterable of `{ storyId }`                                                                                        | SP-100, SP-101                 |

A refusal is `{ refused: <code> }`, with `until` for `daily_steps_used_up` and `maximum` for `maximum_changed`.

## Refusal codes (`STORY_PLAY_REFUSALS`)

`invalid_input`, `not_found`, `profile_unavailable`, `experience_unavailable`, `customization_not_offered`, `start_conflict`, `mode_unavailable`, `inspection_unavailable`, `already_chosen`, `out_of_date`, `not_offered`, `maximum_changed`, `live_writing_unavailable`, `daily_steps_used_up`, `allowance_used_up`, `writing_unavailable`, `writer_busy`, `not_retryable`, `outcome_uncertain`.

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
Passage       = { number; title?: string; text: string; content: 'present' | 'erased' | 'corrupt'; options: Option[]; chosen?: number;
                  provenance: 'authored' | 'storyteller'; profile: { id; revision } | null; settings: Record<string, string>; edition: number; publishedAt }
PassageSummary = { number; title?; preview: string; publishedAt }
StorySummary  = { storyId; title; profileName?; state: 'being_started' | 'opening_failed' | 'playable' }
```

`Microusd` is a decimal integer string. `content` keeps erased and corrupt content distinct from empty text (SP-164); a library document carries the same field. A library entry, document and history version are identified by Document Collections' `versionId` (DC-45), not an ordinal. `risk` is the option's known cost and risk.

## The Storyteller's tools (SP-54)

`library_list`, `library_search`, `library_read`, `library_history`, `passage_read`, `list_files`, `read_file`, `grep`, `write_file`, `edit_file`, `move_file`, `delete`, `skill`, `skill_read`, `submit`. The workspace tools are Agents' bindings (AGT-58) over the step's workspace; their inputs are Agents'.

Inputs. `library` names a reference Library; absent, the story's own. Every path is relative to its Library or the workspace.

| Tool              | Input                                                    | Result                                                                              |
| ----------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `library_list`    | `{ library?, prefix?, cursor? }`                         | entries `{ path, version }`, next cursor                                            |
| `library_search`  | `{ query, library? }`                                    | matches `{ path, version, line, excerpt }`; `{ matches: [] }` when nothing is found |
| `library_read`    | `{ path, library?, version? }`                           | the exact text and version                                                          |
| `library_history` | `{ path, library? }`                                     | versions up to the base                                                             |
| `passage_read`    | `{ number }`                                             | the passage as published                                                            |
| `list_files`      | Agents' (`path`, `maxDepth`, ...)                        | the workspace tree                                                                  |
| `read_file`       | Agents' (`path`, `offset?`, `limit?`)                    | the file's text                                                                     |
| `grep`            | Agents' (`pattern`, `path?`, ...)                        | matches in the workspace                                                            |
| `write_file`      | `{ path, content }`                                      | a confirmation; a new revision of `path`                                            |
| `edit_file`       | `{ path, old_string, new_string }` (`old_string` unique) | a confirmation; a new revision of `path`                                            |
| `move_file`       | `{ source, destination }`                                | a confirmation; a revision of each path                                             |
| `delete`          | `{ path }`                                               | a confirmation; a deletion revision of `path`                                       |
| `skill`           | `{ name }`                                               | the skill's instructions                                                            |
| `skill_read`      | `{ name, file }`                                         | a file of that skill                                                                |

A tool refusal (a missing path, a bound reached, an ambiguous `find`) is a result the Storyteller sees, not an attempt failure.

`submit` input:

```ts
{ passage: { file: string } | { text: string };   // Markdown
  title?: string;
  options: Option[];                               // 2 to 5 (SP-192)
  publish: { file: string; path: string; spoiler?: boolean }[];   // new or revised Library documents from the workspace
  remove: string[];                                // Library paths
  atHand: string[] }                               // Library paths, at most 20
```

## Inspection (`./inspection`)

`createInspection({ db, deployment, allowlist, previews })` returns `null` outside development (SP-142). Otherwise it returns `listSteps(developer, storyId)` (each step's attempts, model calls with input and output, tool calls with their state, and workspace revisions, with what each attempt publishes and has spent) and `preview(developer, attemptId, signal)` (the live model output stream, SP-181). Every read and stream checks the allowlist, the story's opt-in and current read access, and is audited in `story_inspection_audit`, Story Play's one audit record; a failed audit withholds (SP-141). Every denial is `not_found`, identical whatever the reason. `createPreviewHub()` is the in-process delivery: its `sink` is what the attempt reports model output to and `previews` hands the hub to the inspection. `bestEffort(report)` is how an attempt calls the preview sink and the activity diagnostics sink (SP-182): a failing or absent report changes nothing.

## Worker (`./worker`)

`createStoryPlayWorker(config)` returns `{ activities, ensureRecoverySchedule(client) }`. `config` adds the model transport per mode, the Temporal client for execution lookups, and the inspection preview sink (development only). The activity names are realization; the workflows' argument is the attempt id only.
