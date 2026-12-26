# @offscreen/story-play

**Requirements:** [REQUIREMENTS.md](REQUIREMENTS.md) states what this package must do and guarantee.
This README is the source map, realization notes and known gaps.

**Source.** The services and the files are specified in [REQUIREMENTS.md](REQUIREMENTS.md#services) and [its file list](REQUIREMENTS.md#files); `src/story-play.module.ts` and, for the Worker, `src/story-play-worker.module.ts` connect them.

Playing a story: accept what the participant asked for, run the Storyteller's step, keep its workspace private, publish the result and show it back. The API host and the Worker host call this package; neither holds story logic of its own.

## From a request to a published passage

1. **Start or choose.** `StoryCommandService` (`steps/`) takes the command; `StepAdmissionService` (`steps/admission/`) checks the actor, the story and the maximum the participant echoed and admits one step in one finance transaction (`spending/`). A start creates the story through Stories and its creation receipt is the start's identity; `StoryReadingService` answers by client key. A repeated choice is recognised from its passage and option before any admission check.
2. **Attempt.** After the commit `StoryHostClient` starts the attempt Workflow (`worker/story-workflow.client.ts`). The Workflow (`worker/story-play.workflow.ts`) has four Activities (`worker/attempt.activities.ts`). The first calls `WritePassageService` (`writing/`): `AttemptService` binds the attempt to one execution and `BriefingService` says what the Storyteller is told. `StorytellerTurnService` then conducts the turn in the Workflow: each model call runs through [`@offscreen/model-execution`](../../ai/model-execution/README.md) and each tool call over a private workspace (`writing/turn/workspace/`), each as an Activity of its own, and one submitted proposal seals the attempt. The last publishes it or records why the turn failed.
3. **Publication.** `SubmissionCheckService` (`writing/publication/`) judges a submission before its seal; `PublicationService` beside it then has `AttemptService` fence the attempt, reads Usage's clearance in the same transaction and, only when clear, commits the Library edition, the passage and the attempt's end together.
4. **Return.** A content-free change notice reaches `ProgressService` (`watching/progress/`); the browser rereads the story view (`reading/`), the only source of content.

## When something is interrupted

- **A lost workflow start.** The recovery schedule (`worker/story-workflow.client.ts`, `StoryWorkflowClient.keepRecoverySchedule`) runs `RecoveryService`, which starts or ends attempts without a running execution; `writing/recovery/recovery.rules.ts` holds its limits.
- **A lost model reply.** The call's row is its state; recovery in `model-call/` asks the database and sends again only when the call is proven unsent.
- **An unknown cost or tool effect.** Nothing waits for it: the cost is settled at an estimate, and an attempt it stops fails and may be retried.
- **A failed or cancelled step.** The last published passage stays current; a retry names the failed attempt and continues in the same workspace.
- **Drain before changing an Activity wire shape.** A workflow history started on another shape cannot continue on new code, so drain open attempt workflows before activating a build that changes one.

## Known gaps

- A participant's document list masks only spoiler-sensitive documents, so a document with no class would be listed, although SP-96 withholds it. Publication classes every document it creates.
- A reservation refused `route_mismatch` ends the step `failed` with the general reason `model_failure`; the configuration fault SP-203 names is only a log line. A distinct persisted reason would be a new contract value.
- A writer route file without `supplier` fails validation with a message that does not name the field.

## Development inspection

`InspectionService` (`watching/inspection/`) is server only, for designated developers and only in development. It reports steps and attempts, the published Library changes, a stream of the story's changes and live previews. Each access is audited before anything is disclosed, authorization is fresh, and failure closes. The audit's cost has not been measured; measure reads and audit rows before optimizing, and do not weaken audit granularity.

## Public imports

| Import         | Used by               | Contents                                                                                                           |
| -------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `.`            | API, Worker           | `createStoryPlay`, `composeStoryPlayConfig`, the three error classes                        |
| `./worker`     | Worker                | Activities, recovery schedule, start, lookup, `createStoryPlayWorkerServices`, `toWriterModels`, `providerRouting` |
| `./workflows`  | Worker                | the registered workflows (resolved with `import.meta.resolve`)                                                     |
| `./inspection` | API, Worker           | `InspectionService`'s type and shapes, `PreviewPublisherClient`                                                    |
| `./schemas`    | anyone (browser safe) | request and response shapes and the refusal codes, Zod only                                                                              |
| `./db`         | migrations            | Drizzle tables, declared in `db/tables/`                                                                           |

Everything else is internal and tests reach it by relative import. Cross-package foreign keys use only the public `./db` exports of the owning packages. Only the file named in the lint guard may import `settleAttempt` from Usage (`oxlint.config.ts`). Story Play reads Usage facts only through `@offscreen/usage/composition`, never by querying Usage tables.

## Codec saturation

`CodecBusyError` from `@offscreen/text-versioning` means the process has no codec capacity now. It is not missing content, corruption, a refusal or a financial outcome. Writer tools return a recoverable `busy` refusal and a write whose effect is not proven stays `unknown`. Publication lets the error escape its transaction, so no publication, edition or attempt change survives and the sealed attempt stays valid for a later call; the durable retry belongs to the publishing Activity and the recovery pass.
