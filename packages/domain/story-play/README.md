# @offscreen/story-play

**Requirements:** [REQUIREMENTS.md](REQUIREMENTS.md) states what this package must do and guarantee.
This README is the source map, realization notes and known gaps.

**The source predates its requirement set.** The set was renewed on 2026-12-18 ([Story Play renewal](../../../work/open/story-play-renewal/PROPOSAL.md)). The code below still realizes the earlier model: signed quotes and consent, command receipts, a foundation publication followed by an automatic opening, and retained drafts. Its specification tests mark what is not yet built. The source map and notes below describe that code until the renewal's construction epic replaces it.

**Renewed source: `src/renewal/`.** The renewed Story Play is built beside the old modules and replaces them at SPR-05. Paths below are under `src/renewal/`.

| Path                        | Holds                                                                                                                                                                        |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `story-play.ts`, `index.ts` | `createStoryPlay`: the `StoryPlay` surface the hosts call                                                                                                                    |
| `commands/`                 | `start` (prompt and prepared), `choose`, `retry`, `read-start`, admission (`admit.ts`), the finance-transaction runners (`run.ts`), story and membership checks (`story.ts`) |
| `publication/`              | `publishStep` (fencing, clearance, one publication), `publish-proposal` (Library edition, classes, passage), `publish-prepared` (authored opening)                           |
| `reads/`                    | story view and list, passages, Library reads, stored-shape schemas                                                                                                           |
| `progress/`                 | change-notice subscriptions (SP-100, SP-198) and story erasure                                                                                                               |
| `content/`                  | text storage, reads and erasure (`story_text`)                                                                                                                               |
| `schemas/`                  | input shapes, refusals, `checkProposal`                                                                                                                                      |
| `db/tables/`                | the renewal's tables (migration 0022)                                                                                                                                        |

Built and not yet run end to end: the attempt executor, recovery and inspection (SPR-04); the spec cases that need them are accepted there.

Playing a story: accept what the participant asked for, run the writer, keep its drafts private,
publish the result, and show it back. The API host and the Worker host call this package;
neither holds story logic of its own. All paths below are under `src/`.

**One end-to-end check is missing.** The database and Temporal suites pass on this layout. The
API's `first-story-http` test (`apps/api`, `test:integration`) does not finish: it hangs until
timed out.

**Drain before changing an Activity wire shape.** The tool Activities `invokeTool` and `seal`
take the writer's read observations and return `{ outcome, observations }`
(`activities/types.ts`). A workflow history started on another shape cannot continue on this
code, so open `attemptWorkflow` executions must be drained before a build that changes it is
activated.

**Composition integrity.** Each admission's `composition_digest` binds the captured configuration
and what the writer actually runs: its tool descriptors (from the same tool factories the attempt
runs, built over inert providers at admission), terminal and limits, the pinned Mastra version,
and the effective execution policy (`WRITER_POLICY`, `WRITER_EXECUTION`, the resolved context
ceilings and the workspace tool configuration) (`writing/composition-digest.ts`,
`writing/admission-tools.ts`). A changed bound refuses execution even if no version label
changes. It is checked before a Run binds (`writing/attempts/bind.ts`), before a retry opens a
new operation (`commands/retry.ts`) and at every writer lookup, cached or rebuilt
(`activities/create-activities.ts`). A mismatch there is a known refusal with no effect: `bind`
refuses with `manifest_mismatch`, `generateStep` returns `refused` and the tool Activities return
`denied` with `effect: 'none'`, so nothing is dispatched or invoked and no write is held as
unknown.

An admission that carries only a configuration digest still holds if that digest matches and the
running identity (tools, terminal, limits, implementation and policy) equals the values frozen
from the reviewed baseline `c359f5b92`. That keeps its contract and checks what runs now, but does
not prove what ran at admission. This compatibility path and `compositionDigest` go once no such
admission can still bind, retry or open: every one is closed, sealed or no longer retryable.

**Deploying a digest change.** The bound mission carries the tool definition without a manifest,
and admissions carry the composition digest, so:

- API and Worker are deployed together: the API writes admissions the Worker must verify.
- The Worker gets a new build ID; running attempts stay on their pinned build until drained.
- A Run on an earlier build that admits an automatic opening writes a configuration-only digest;
  the new build accepts it through the compatibility path only while its running identity equals
  the frozen baseline.

**Requirement realization gaps.** Where the source falls short of [REQUIREMENTS.md](REQUIREMENTS.md):

- **Live development hold.** The hold is required for authorized development users in both
  execution modes, but live launch refuses `hold` with `live_opening_policy_required`
  (`commands/launch.ts`). Lifting it must keep the funding, consent, designation and
  qualification safeguards, and needs its own change and proof.
- **Erasure invocation.** `eraseContent` exists, but no host calls it: who may invoke it
  externally is still open with the participant data lifecycle owner and Document Collections
  withdrawal.
- **Unbound attempts.** Ending an attempt that never bound, with a fenced no-effect proof, is
  not built.
- **Database operating preconditions (owner: database).** Conclusive launch non-admission
  depends on a single fenced writable primary, acknowledged durable commits and a primary clock
  that never steps back. The database owner must state these canonically; their implementation
  and verification are outside Story Play.
- **Derivative copies survive erasure.** A settled tool result is its own content row holding
  what the tool returned, file bodies included. Erasing a source digest does not erase these
  copies, and nothing links them to the source, so erasure does not yet remove the bytes
  everywhere a story references them.

**Unverified findings.** Not rechecked against current source; confirm before acting on one.

- **Live serialization.** One authorized, unsettled live attempt, including one held as
  `unknown_outcome`, refuses every other live authorization and opening for every participant
  (`live_busy`, [USG-50](../../commerce/usage/REQUIREMENTS.md#required-behavior)) until it is settled.
- **Duplicated parsing.** Route, codec-key and object-storage parsing is duplicated between the
  API and the Worker and has no single package owner.
- **No per-attempt commit order.** Steps and effects are numbered separately, so the
  developer timeline has no single cursor.
- **Story creator.** "The designated user is the story creator" has no database mechanism:
  `story` records no creator.
- **Archive reads** do not return the document list or `edition`.
- **Working tools.** A long `read_file` result is cut by tokens, yet the read still permits
  editing the whole document. Repeating an applied `edit_file` under the same effect key returns
  Mastra's text unchanged while the row keeps its receipt; nothing is replayed. Each successful
  read stores up to its output bound as content with no release path. A base item pushed off the
  first metadata page by a working item is not on the base cursor's next page (the page reports
  `incomplete`).

**Untested.** No passing test or review covers these.

- Cases with no test: history size near the 8 MiB bound, the largest tool batch, preflight
  cost and replay of a history written by an earlier build.
- Process-level faults (a killed Worker or API, Redis loss, reconnect) and the HTTP forms of
  the durable fault cases, run on a full local stack. The composition fixture role has no AuthN
  or Stories grants, so it cannot be the stack's runtime role as written.
- Measurements: launch lock hold time (p50/p95/p99), evidence volume, and archive latency at
  1,000 editions (`apps/web/e2e/measure/gates.measure.ts`, never run).
- Development inspection: the full body, revision, diff and preview views stay held, as do
  Redis ACL isolation proof for the preview stream and an independent review of the preview.
- The Library and story-archive native suite has never run.
- The Collections saturation case depends on keeping real admission full and may not repeat
  reliably.

## Expected counterpart interfaces

Story Play needs these interfaces from its counterparts; none is built. The [generation-step replacement](../../../work/open/story-play-generation-step/implementation/spg-01-generation-step-replacement/ISSUE.md) proposes their exact signatures.

| Counterpart | Expected interface and guarantee                                                                                                                                                                                                                                                                                                                          | Realization                                                          |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Models      | Prepared bounded native step, one authorized physical send, native text/object/tool terminal validation, immutable authenticated supplier evidence validated independently of output validity. No financial orchestration in Models.                                                                                                                      | Not built. The current callback lane remains.                        |
| Usage       | Transaction-scoped exact physical-attempt result clearance (`stepResultClearance` in the packet): exact Run, operation, attempt and immutable binding; settled and no unacknowledged flag on it, using Usage's flag semantics. No current spending eligibility or operation-closure prerequisite, no new authority or publication-clearance substitution. | Not built; Usage owns the financial implementation and its contract. |
| Usage       | Existing reservation replay expectation (`expectedExistingAttemptId`): exact original reservation facts, refusal if missing/mismatched/nonreserved, never fresh allocation. Ordinary fresh reservation and one-send authorization unchanged.                                                                                                              | Not built; Usage owns it.                                            |

No local finance imitation, permissive fallback, direct Usage table read or fictitious success is allowed. A component test of the replacement uses a contract-faithful test-only counterpart, which does not establish the integrated replacement. The existing guarded production path stays until the whole replacement is ready.

## From a participant's request to a published passage

1. **Accept.** `commands/launch.ts` (`launchStory`) starts a new story. `admitDecision`,
   `admitOpeningStart` and `admitRetry` in `commands/run-command.ts` act on an existing one:
   each parses its request into one command value, and one transaction replays a repeated
   command (`commands/receipts.ts`) or checks the phase and signed quote
   (`commands/quotes.ts`, `commands/consent.ts`), then admits by purpose: a decision or
   opening start from the current head (`commands/eligibility.ts`) with a new funded
   admission (`commands/funding.ts`), a retry as a new attempt of its admission
   (`commands/retry.ts`). The admission, attempt and receipt rows are written by
   `commands/records.ts` and `commands/receipts.ts`.
2. **Start.** After the commit the host calls `startAdmitted` (`execution/start.ts`). It
   never fails the request; a start that did not happen is picked up by recovery.
3. **Run.** `workflows/attempt.workflow.ts` binds the attempt, runs the writer's turn
   (`writing/run.ts`), closes the money side and publishes. Its Activities are in
   `activities/create-activities.ts`. Binding (`writing/attempts/bind.ts`) creates the
   attempt's private working set.
4. **Write.** `writing/compose-mission.ts` loads the attempt and its context;
   `writing/compose.ts` builds the writer and its tools (`writing/tools/`). Each paid model
   call is one step: `writing/steps/generate-step.ts` (reserve, send once, store, settle).
5. **Workspace.** The writer's file operations go to `workspace/filesystem.ts`, which reads
   through `workspace/read-files.ts` and edits through `workspace/edit-files.ts`. Every edit
   is one transaction (`applyWorkingEdit`). Nothing here is visible to the participant.
6. **Submit.** The `submit_proposal` tool (`writing/tools/submit.ts`) runs
   `publication/submit-proposal.ts`. It first checks that the selection could publish
   (`publication/submit-preflight.ts`), then seals the attempt. A seal is final.
7. **Publish.** `publication/publish-attempt.ts` requires financial clearance, prepares the
   edition (`publication/prepare.ts`) and commits it (`publication/commit.ts`). After an
   initialization, `commands/continue-opening.ts` admits the opening if the participant's consent
   still covers it.
8. **Read.** `reads/story-view.ts`, `reads/home.ts`, `reads/story-list.ts` and
   `reads/publications.ts` serve the current story and its passages; `reads/archive.ts`
   serves documents and their history as of a publication. `progress/` tells an open browser
   that something changed (content-free hints; the stream authorizes before every read).

### Prepared opening: no attempt

A reviewed prepared experience needs no writer and no money. `launchStory` takes its prepared
branch, and in the same transaction `publication/prepared-opening.ts` verifies the release
(`publication/verify-prepared.ts`) and publishes it. The receipt's `attemptId` is `null`, so
`startAdmitted` does nothing and no workflow exists.

## When something is interrupted

- Control Activities retry; paid and tool Activities run once. After a lost generation the
  workflow asks the database what happened (`writing/steps/recover.ts`) and sends again only
  when the call is proven unsent (`writing/steps/release.ts`).
- Every 60 seconds `workflows/reconcile.workflow.ts` runs one bounded pass, ended after 10 minutes so that a pass that cannot finish never keeps the next from starting
  (`execution/recovery/reconcile.ts`): start pending attempts, admit due openings, resolve
  holds, close or publish attempts whose workflow ended, and remove Temporal history for
  erased content (`execution/recovery/erasure.ts`). `execution/recovery/schedule.ts` creates
  the schedule; the rows a pass takes are selected in `execution/recovery/queries.ts`.
- Stored story text is written, read and erased in `content/`. No app calls `eraseContent`
  yet. An attempt marked for erasure gets no new writer work but can still settle and close.
- Known defect, owner Story Play durable execution, found by reading the source and not yet
  reproduced: when `authorizeStep` refuses, it releases the reservation itself, and
  `generateStep` then asks `releaseUnsentStep` to release it again. The second request answers
  `dispatched`, so the Activity fails as `StepUnacknowledged` and goes to recovery, although
  the call is known to be unsent. Nothing is sent or charged. Correct it in its own change,
  coordinated with the open Temporal operations work.
- Known gap, owner Story Play: the retry offer in a story's status and quote
  (`commands/quotes.ts`) does not check composition integrity. An admission whose composition no
  longer holds is still offered a retry, and admission then refuses it with `retry_not_eligible`
  before any operation opens. Nothing is charged; the participant sees an offer that cannot be taken.
- Readability, owner Story Play: in `activities/trace.ts` the helpers `namedBy`, `saidBy` and
  the `Said` type are less direct than "the outcome this Activity returned"; rename when the
  file is next touched. No behavior change.
- Test fixture, owner Story Play durable tests: `test/integration/durable/run-traced-tree.sh`
  runs its final `docker rm --force <id>` without a timeout. The run itself is bounded
  (`timeout --kill-after`). Add a bounded cleanup if the engine ever hangs there. It needs
  `DOCKER_CONTEXT` set to a local engine; with the Linux client under WSL that is `default`.

## Activity diagnostics

`createActivities` takes an optional `reportActivity` callback and tells it when each Activity
execution starts and ends, and an optional `traceActivity` callback with one metadata-only span
per Activity (plain field names, no story text). The package logs nothing itself; the Worker
host writes each report as a record and may forward each trace to observability. A throwing
trace callback is ignored and does not change the Activity result.

| Record               | When                                   | Fields                                                     |
| -------------------- | -------------------------------------- | ---------------------------------------------------------- |
| `activity started`   | before the Activity runs               | `activity`                                                 |
| `activity completed` | it returned                            | `activity`, `durationMs`, and what the result said (below) |
| `activity cancelled` | it threw Temporal's `CancelledFailure` | `activity`, `durationMs`                                   |
| `activity failed`    | it threw anything else                 | `activity`, `durationMs`, `failureCode`                    |

- `activity`: `bind`, `abandon`, `generateStep`, `invokeTool`, `seal`, `recoverStep`,
  `releaseStep`, `recordNotInvoked`, `closeFinance`, `publish`, `admitOpening`, `reconcile`.
- `durationMs`: whole milliseconds from a monotonic clock.
- `failureCode`: `story_play_authority_denied` or `story_play_activity_failed`.

What a completed record adds, picked by name from the result:

| `activity`     | Fields                                                                                                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bind`         | `outcome`: `bound`, `refused`                                                                                                                                          |
| `closeFinance` | `outcome`: `sealed`, `published`, `held`, `failed_known`. With `held`, `reason`: `unsettled_attempt`, `open_incident`, `finance_not_cleared`, `unresolved_tool_effect` |
| `publish`      | `outcome`: `published`, `blocked`, `refused`                                                                                                                           |
| `admitOpening` | `outcome`: `admitted`, `exists`, `blocked`, `not_due`, `refused`                                                                                                       |
| `reconcile`    | the pass's `ReconcileReport` counts: `started`, `openingsAdmitted`, `holdsResolved`, `attemptsClosed`, `sealsPublished`, `executionsDeleted`, `failed`                 |
| any other      | nothing                                                                                                                                                                |

No other part of a result is reported: no id, failure code, block or refusal reason. The
`reconcile` Activity still returns nothing to its Workflow.

**Completed is not success.** An Activity that returns a refusal or a held financial outcome
completed; read `outcome` for what it decided. A cancellation that surfaces as some other error
is recorded as failed. A callback that throws is ignored.

**Limits.**

- A hold that stays held is reported once, by the `closeFinance` that returned it; later
  reconcile passes do not report it again. No record does not mean nothing is held.
- A hold the reconciler classifies itself appears only in `attemptsClosed`, without its reason.
- Records carry no attempt, story or execution identifier, so they cannot be tied to one attempt.

## Development inspection

`inspection/` is server only and for designated developers. `inspection/launch.ts` hooks into
launch to allow a held opening and to mark a story inspectable (`inspection/designation.ts`).
`inspection/workbench.ts`, `inspection/events.ts` and `inspection/live/stream.ts` read, and
record each access through `inspection/audit.ts`. `inspection/live/preview.ts` publishes live
previews; the writer knows only the preview shape in `writing/preview.ts`.

**Current coverage:** the embedded workbench shell and metadata replay are built. Exact body, context, revision, diff and preview disclosure stay held; see **Untested** near the top of this README. Do not equate captured evidence with permission to expose it.

**Known cost:** even an empty replay page writes one audit row. At the current 15-second heartbeat this implies roughly 4 page-audit rows/minute, or 240/hour per idle stream, before the authorized HTTP rereads; a full replay page also rechecks authority per private frame. This is a source-derived estimate, not a workload measurement. Measure actual reads, audit rows/bytes and loaded-page bounds before optimizing. Preserve audit-before-disclosure, fresh authorization and fail-closed behavior; no retention limit or weaker audit granularity is authorized.

## Public imports

| Import         | Used by               | Contents                                                                            |
| -------------- | --------------------- | ----------------------------------------------------------------------------------- |
| `.`            | API, Worker           | archive reads, `verifyPreparedRelease`, `publishPreparedOpening`, deployment schema |
| `./commands`   | API                   | quote, launch, decision, opening start, retry, status, refusals                     |
| `./execution`  | API, Worker           | start, recovery schedule, writer policy and limits, funding, quote keys             |
| `./activities` | Worker                | `createActivities`                                                                  |
| `./workflows`  | Worker                | the registered workflows (resolved with `import.meta.resolve`)                      |
| `./reads`      | API                   | home, story list, story view, publications                                          |
| `./progress`   | API, Worker           | `readPlayerPhase`, hints, `openPlayerStream`                                        |
| `./inspection` | API, Worker           | inspection config, reads, developer stream, preview publisher                       |
| `./schemas`    | anyone (browser safe) | request and response shapes, Zod only                                               |
| `./db`         | migrations            | Drizzle tables, declared in `db/tables/`                                            |

Everything else is internal and tests reach it by relative import. Cross-package foreign keys
use only the public `./db` exports of the owning packages. Only `writing/steps/settle.ts` may
import `settleAttempt` from Usage (an ESLint guard in `eslint.config.mjs`). Story Play reads Usage facts only through
`@offscreen/usage/composition` (`readOperation`, `clearance` and the finance functions), never by
querying Usage tables.

## Codec saturation

`CodecBusyError` from `@offscreen/text-versioning` means the process has no codec
capacity now. It is not missing content, corruption, a refusal of the request or a
financial outcome.

- **Writer tools** return a recoverable `busy` refusal for reads, grep, ranked search
  and seal. A write whose effect is not proven stays `unknown`.
- **Publication** (`preparePublication`, `publishGenerated`, `publishPreparedOpening`)
  lets the error through unconverted. Nothing here retries.
- **Rollback boundary.** `preparePublication` only reads. The two publish bodies run in
  the caller's transaction and never commit: the caller must let the error escape that
  transaction, so no publication, edition, draft or attempt change survives. The attempt
  stays `sealed` and the same admission and prepared values stay valid for a later call.
- **Durable retry** belongs to the caller: the publish Activity retries, and the recovery
  pass publishes a seal left behind by an ended workflow.
