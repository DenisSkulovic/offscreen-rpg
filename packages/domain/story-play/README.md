# @offscreen/story-play

**Requirements:** [REQUIREMENTS.md](REQUIREMENTS.md) states what this package must do and guarantee.
This README is the source map, realization notes and known gaps.

**Source.** The renewed Story Play ([Story Play renewal](../../../work/open/story-play-renewal/PROPOSAL.md)). Paths are under `src/`.

| Path                                                                                                | Holds                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `story-play.ts`, `index.ts`                                                                         | `createStoryPlay`: the `StoryPlay` surface the hosts call                                                                                                                                                                                                                                                                                                       |
| `story-play.module.ts` | creates the services and connects them: `createStoryPlayServices` for the API, `createPassageWriter` for the Worker, `createAttemptEndServices` for recovery and erasure |
| `story-play.types.ts`, `story-play-config.types.ts`, `story-play.errors.ts`, `attempt-end.types.ts` | the types, configuration and errors every feature uses                                                                                                                                                                                                                                                                                                          |
| `starting-a-story/`                                                                                 | `StartStoryService.start`, its refusals (`start-story.rules.ts`) and what it stores (`story-opening.repository.ts`)                                                                                                                                                                                                                                             |
| `admitting-an-attempt/`                                                                             | whether a step may be written and the attempt that writes it (`attempt-admission`), and sending it to the Worker after the commit (`attempt-launch`)                                                                                                                                                                                                            |
| `story-access/` | `StoryAccessService`: whether someone may play or read a story, and the story lock |
| `writing-a-passage/` | `WritePassageService.write`: begins the attempt (`begin-attempt`), lets the Storyteller take its turn (`storyteller-turn`, `model-step`, `model-answer`), and has it published or records why it failed (`fail-attempt`, `attempt-report`) |
| `publishing-a-passage/` | `PublishPassageService.publish`: the one transaction that publishes a sealed attempt, fences it or refuses it |
| `spending/` | `SpendingService`: the finance transaction and the Usage operation that holds the money; `AttemptOperationService`: that operation while an attempt runs and when it ends |
| `compose.ts`                                                                                        | `composeStoryPlayConfig`                                                                                                                                                                                                                                                                                                                                        |
| `text.ts`                                                                                           | Story text through [Text Versioning's store](../../foundation/text-versioning/CONTRACT.md#stored-texts), with the story as its scope: `putText`, `readTexts`, and `StoryErased` for work that meets an erased story (SP-204)                                                                                                                                    |
| `commands/`                                                                                         | not yet services: `choose`, `retry`, `read-start`, story checks                                                                                                                                                                                                                                                                                                 |
| `attempt/` | not yet services: `submit`, recovery and the attempt's spans |
| `workspace/`                                                                                        | the attempt's private workspace, its files and the Library tools                                                                                                                                                                                                                                                                                                |
| `publication/` | not yet services, called through `publication.repository.ts`: `publish-proposal` (what a publication writes) and `sealed-texts` (the sealed files, read before the lock) |
| `reads/`                                                                                            | story view and list, passages, Library reads, the start offer, stored-shape schemas                                                                                                                                                                                                                                                                             |
| `progress/`                                                                                         | change-notice subscriptions and story erasure (which also deletes illustration records)                                                                                                                                                                                                                                                                         |
| `inspection/`                                                                                       | development inspection reads and the change hub                                                                                                                                                                                                                                                                                                                 |
| `illustrations/`                                                                                    | the story's part of an illustration: `request` (admission and the record), `read` (the passage's illustration state and the stored image), `hooks` (what the story answers to the image job: admit, prompt, finish, notice), `activities` (the job's steps composed with those hooks). The funded job itself is `@offscreen/model-execution` (MEX-28 to MEX-50) |
| `worker/`                                                                                           | the Worker entry: activities, workflows (attempt and illustration), lookup, recovery schedule and pass, start                                                                                                                                                                                                                                                   |
| `schemas/`                                                                                          | input shapes, responses, refusals, `checkProposal`                                                                                                                                                                                                                                                                                                              |
| `db/tables/`                                                                                        | the package's tables, including `illustrations.ts`                                                                                                                                                                                                                                                                                                              |

Playing a story: accept what the participant asked for, run the Storyteller's step, keep its workspace private, publish the result and show it back. The API host and the Worker host call this package; neither holds story logic of its own.

## From a request to a published passage

1. **Start or choose.** `StartStoryService` (a Story Prompt, in `starting-a-story/`), `choose` and `retry` (in `commands/`) check the actor, the story and the maximum the participant echoed, then admit one step in one finance transaction (`admitting-an-attempt/`, `spending/`). A start creates the story through Stories and its creation receipt is the start's identity; `read-start` answers by client key. A repeated choice is recognised from its passage and option before any admission check.
2. **Attempt.** After the commit the host starts the attempt workflow (`worker/start.ts`). The Worker's Activity (`worker/attempt.activities.ts`) calls `WritePassageService` (`writing-a-passage/`): bind to one execution, run the Storyteller's turn with model calls run through [`@offscreen/model-execution`](../../ai/model-execution/README.md) and the private workspace in `workspace/`, then submit one proposal, which seals the attempt.
3. **Publication.** `PublishPassageService` (`publishing-a-passage/`) fences the attempt, reads Usage's clearance in the same transaction and, only when clear, commits the Library edition, the passage and the attempt's end together.
4. **Return.** `progress/` sends a content-free change notice; the browser rereads the story view (`reads/`), the only source of content.

## When something is interrupted

- **A lost workflow start.** The recovery schedule (`worker/recovery.ts`, `ensureRecoverySchedule`) finds attempts without a running execution and starts or ends them; `attempt/recovery.ts` holds its limits.
- **A lost model reply.** The call's row is its state; recovery in `model-call/` asks the database and sends again only when the call is proven unsent.
- **An unknown cost or tool effect.** Nothing waits for it: the cost is settled at an estimate, and an attempt it stops fails and may be retried.
- **A failed or cancelled step.** The last published passage stays current; a retry names the failed attempt and continues in the same workspace.
- **Drain before changing an Activity wire shape.** A workflow history started on another shape cannot continue on new code, so drain open attempt workflows before activating a build that changes one.

## Known gaps

- A reservation refused `route_mismatch` ends the step `failed` with the general reason `model_failure`; the configuration fault SP-203 names is only a log line. A distinct persisted reason would be a new contract value.
- A writer route file without `supplier` fails validation with a message that does not name the field.

## Development inspection

`inspection/` is server only and for designated developers. `steps.ts` reports steps and attempts, `changes.ts` and `change-hub.ts` the published Library changes, `preview-hub.ts` and `preview-channel.ts` live previews, and `disclose.ts` and `sinks.ts` the audited disclosure. Each access is audited before anything is disclosed, authorization is fresh, and failure closes. The audit's cost has not been measured; measure reads and audit rows before optimizing, and do not weaken audit granularity.

## Public imports

| Import         | Used by               | Contents                                                                                    |
| -------------- | --------------------- | ------------------------------------------------------------------------------------------- |
| `.`            | API, Worker           | `createStoryPlay`, `STORY_PLAY_REFUSALS`, `composeStoryPlayConfig`, the three error classes |
| `./worker`     | Worker                | Activities, recovery schedule, start, lookup, `createPassageWriter`, `toWriterModels`, `providerRouting`       |
| `./workflows`  | Worker                | the registered workflows (resolved with `import.meta.resolve`)                              |
| `./inspection` | API, Worker           | inspection config, reads, change hub, preview publisher                                     |
| `./schemas`    | anyone (browser safe) | request and response shapes, Zod only                                                       |
| `./db`         | migrations            | Drizzle tables, declared in `db/tables/`                                                    |

Everything else is internal and tests reach it by relative import. Cross-package foreign keys use only the public `./db` exports of the owning packages. Only the file named in the ESLint guard may import `settleAttempt` from Usage (`eslint.config.mjs`). Story Play reads Usage facts only through `@offscreen/usage/composition`, never by querying Usage tables.

## Codec saturation

`CodecBusyError` from `@offscreen/text-versioning` means the process has no codec capacity now. It is not missing content, corruption, a refusal or a financial outcome. Writer tools return a recoverable `busy` refusal and a write whose effect is not proven stays `unknown`. Publication lets the error escape its transaction, so no publication, edition or attempt change survives and the sealed attempt stays valid for a later call; the durable retry belongs to the publishing Activity and the recovery pass.
