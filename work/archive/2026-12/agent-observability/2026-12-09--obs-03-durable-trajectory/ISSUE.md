# OBS-03 | Ordinary durable agent trajectory

**Standing:** DONE at source scope: [focused built-result confirmation](BUILT-CONFIRMATION.md) closes H01–H02 at `e0669e01757b03bacd5d0fc48b6e26ab034a90d8`; joined to `implementation/agent-observability` (2026-12-09). OBS-06 joint qualification remains pending. T01–T05 were built on the Change branch. Receipts are under [Built result](#built-result). Target `implementation/agent-observability`; branch `change/obs-03-durable-trajectory`. [Parent](../../../../open/agent-observability/EPIC.md), [task queue](SUBTASKS.md), [source map](SOURCE-MAP.md), [design §8](../../../../designs/open/campaign/WRITER-QUALITY-EVALUATION.md#8-local-agent-observability--selected-next-evolution-2026-12-08). No paid calls, protected content, new persistence, recovery policy or provider changes.

## Outcome

With the optional local Phoenix running and its key supplied, an ordinary `pnpm dev` or `pnpm dev:scripted` Worker records one metadata-only span for each story Activity it runs. In Phoenix the operator sees, for one attempt: which model steps and tools ran, in what order, how long each took, how each ended, whether a request was sent, how its money settled, token counts and the settled charge. No story text, prompts, tool input or output, or error text.

Off by default. Missing, wrong or unreachable tracing never changes what the story does.

## What the operator will not see

- **No connected tree.** Each span is its own trace. They are grouped by attempt (`session.id`, `offscreen.attempt_id`). The Observability and Worker READMEs say so.
- **No workflow spans and no API spans.**
- No span for `recordNotInvoked`, or for a reconcile pass that did nothing and failed nothing.
- Lost spans are possible and are not retried. The database and Usage stay the record of what happened.

## Decided

| Decision                                                                                                                               | Why                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The Temporal OpenTelemetry plugin is **not** registered in ordinary runs                                                               | Its spans cannot pass the closed admission: other names, scopes and attributes; workflow spans copy the whole `WorkflowInfo` into attributes; failures carry the error message and an exception event. Without its workflow spans, activity spans point at parents that were never sent. Details in [SOURCE-MAP](SOURCE-MAP.md#temporal-plugin-1240). This follows §8.2 (omit a producer that is not safe, label coverage partial) |
| So no context propagation, context manager, workflow bundle, Client or API change                                                      | Nothing is left to propagate. Every span is started with `root: true`                                                                                                                                                                                                                                                                                                                                                              |
| No runtime dependency or lockfile change in T01–T04                                                                                    | Story Play stays free of OpenTelemetry: it hands the host a plain record                                                                                                                                                                                                                                                                                                                                                           |
| Story Play says **what happened**; Observability **writes the span** and drops anything not on its list; the Worker only connects them | One place owns the attribute list                                                                                                                                                                                                                                                                                                                                                                                                  |
| Step facts are one plain local record that `generateStep` assigns to from its own branches                                             | No callback runs inside a custody transaction, so tracing cannot mark a step unacknowledged                                                                                                                                                                                                                                                                                                                                        |
| A separate `traceActivity` callback, not extra fields on `ActivityReport`                                                              | Every `ActivityReport` field is written to the logs                                                                                                                                                                                                                                                                                                                                                                                |
| The operator creates the Phoenix system key in the Phoenix UI and saves it in an ignored private file                                  | No script handles the admin password. Phoenix storage is lost on stop or restart, so the key must be made again each time                                                                                                                                                                                                                                                                                                          |
| The connected synthetic tree is a Story Play durable test with an in-memory exporter (T05)                                             | No Phoenix endpoint or key is taken from the environment. Reading real spans back in an owned Phoenix is mandatory in OBS-06                                                                                                                                                                                                                                                                                                       |
| Tracing is enabled by `OFFSCREEN_DEPLOYMENT=development-poc`                                                                           | Not `DEPLOYMENT_ENVIRONMENT`, which belongs to the Grafana export                                                                                                                                                                                                                                                                                                                                                                  |

A connected tree in ordinary runs would need the closed admission rule of §8.2 to be changed. That is an owner decision and is not proposed here.

## Spans

| Activity             | Span                       | `offscreen.outcome` when it returns                                                                                                                                      |
| -------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `bind`               | `story.bind`               | `bound`, `refused`                                                                                                                                                       |
| `generateStep`       | `story.generate`           | the result's kind: `answer`, `proposals`, `refused`, `failed`, `unknown`, `cancelled`                                                                                    |
| `invokeTool`, `seal` | `story.tool`, `story.seal` | `outcome.kind`: `ok`, `recoverable`, `denied`, `failed`, `cancelled`, `unknown`. Whether an effect was applied is not inferred                                           |
| `recoverStep`        | `story.recover`            | `terminal` → its status; `unknown`; `content-erased` → `failed`; `absent`, `unsent` → `completed`                                                                        |
| `releaseStep`        | `story.release`            | `released` → `ok`; `dispatched` → `unknown`                                                                                                                              |
| `closeFinance`       | `story.close`              | `sealed`, `published`, `failed_known`, `held` (with the hold reason)                                                                                                     |
| `publish`            | `story.publish`            | `published`, `refused`; `blocked` → `held`                                                                                                                               |
| `abandon`            | `story.abandon`            | `completed`. The Activity returns nothing, also when it did nothing, so this says only that it returned                                                                  |
| `admitOpening`       | `story.opening`            | `admitted`, `exists` → `completed` with the returned attempt id; `blocked` → `held`; `refused`; `not_due` → `completed`. The admission id is never used as an attempt id |
| `reconcile`          | `story.reconcile`          | any change count above zero → `completed`; only `failed` above zero → `failed` with error status; nothing → no span                                                      |

A thrown Activity: cancellation is `cancelled` (it says nothing about effects). `recoverStep` only reads, so it is `failed`. Every other one may have written something unacknowledged, so it is `unknown`; this includes a publication or close that did not acknowledge its commit. A thrown span has error status with no description.

## What a generation span claims

| Fact                   | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `offscreen.dispatch`   | Starts `unknown`. `sent` after a successful native response or an observed effect identity, unless identities conflict (then `unknown`). `not_sent` only after an acknowledged `authorizeStep` refusal that released the reservation, or a committed `releaseUnsentStep` that returned `released`; once proven it is not downgraded. A denied or ended reservation, missing permit, unstable wire, timeout or unknown commit proves nothing |
| `offscreen.settlement` | Omitted when no charge was settled, including an acknowledged unsent release. `compatible`, `held`, `unresolved`: the committed disposition (`unresolved` also when dispatch was authorized and never resolved). `refused`: a committed refusal. `unacknowledged`: a custody or settlement call that threw or did not acknowledge                                                                                                           |
| `offscreen.cost_usd`   | Only when the observation kind is `final_charge`, an effect identity is present and not conflicting, the amount is a valid decimal and the committed settlement is `compatible`. Usage books final evidence or checks it equals the booked amount, and holds otherwise. The exact decimal string, never a float, never an estimate                                                                                                          |
| `llm.token_count.*`    | Observed counts, not billed quantities. Only a known, canonical, bounded count; omitted when absent, repeated, or when stream and supplier metadata contradict each other                                                                                                                                                                                                                                                                   |
| `offscreen.coverage`   | `partial` when dispatch is `unknown`, the settlement is `unacknowledged`, or dispatch is `sent` with no settlement. Otherwise `observed`, which is not a claim that the money cleared                                                                                                                                                                                                                                                       |

Phoenix may show its own price estimate from the token counts; the settled charge is only `offscreen.cost_usd`. `offscreen.transport` tells a scripted send from a paid one. Facts are copied when the Activity ends; a late native callback changes nothing already emitted. No new query, Usage call or recovery step is added to enrich a span.

## Coordination

| Other work                                      | Shared files                                                                                                                                  | Rule                                                                                                                                                                                                                           |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| OBS-02, OBS-01 (joined)                         | `agent-tracing.ts`; `config.mjs`, `dev-actions.sh`                                                                                            | Extended by T01 and T04                                                                                                                                                                                                        |
| TEMPORAL-OPS-01 (unjoined, seen at `336eb6d38`) | `create-activities.ts`, `report.ts`, `types.ts`, `generate-step.ts`, `settlement-report.ts`, `attempt.workflow.ts`, `dev-actions.sh`, READMEs | Not a prerequisite; whichever joins second reconciles. Its `reportSettlement` runs inside the custody guard and its log fields (free code words, provider generation id) must never feed the trace. Recheck `abandon`'s return |
| DWB-E3-01 (unjoined, seen at `a89ff4b59`)       | `config.mjs`, `dev-actions.sh`, `pnpm-lock.yaml`                                                                                              | Keep its role opt-ins and locked packages; the coordinator reconciles the lockfile and runs both launcher suites at the join                                                                                                   |
| GAME-OBS-08A, 08B, 09A (on `main`)              | `observability` package                                                                                                                       | No shared tracer code                                                                                                                                                                                                          |

## Built result

Run on the assembled Change branch, provider-free:

| Check                                                                               | Result                                                                                                                 |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @offscreen/observability test`                                       | 39 pass                                                                                                                |
| `pnpm --filter @offscreen/story-play test`                                          | 373 pass                                                                                                               |
| `pnpm --filter @offscreen/worker test` with `TEMPORAL_CLI`                          | 32 pass, including the lifecycle cases against a disposable Temporal server                                            |
| `node --test infra/development/config.test.mjs infra/development/launcher.test.mjs` | 128 pass, stubbed Docker                                                                                               |
| `turbo run build typecheck` for the Worker and its dependencies, and Admin          | pass                                                                                                                   |
| `pnpm --filter @offscreen/story-play test:traced-tree`                              | 1 pass in a `--network none` container; run once without the Worker plugin it failed with "no model span in the trace" |

After [built-result review](BUILT-REVIEW.md) the corrective candidate `e0669e01757b03bacd5d0fc48b6e26ab034a90d8` changed only tests and the proof runner (+458/-15, five files; no production or dependency edit):

| Check | Result |
| --- | --- |
| `execution-activities.test.ts` | 48 pass |
| `pnpm --filter @offscreen/story-play test` (includes the 9 runner custody cases) | 390 pass |
| Live-finality qualification, disposable `--network none` PostgreSQL | 7 pass |
| `test:traced-tree` through the corrected runner (`DOCKER_CONTEXT=default`), once | 1 pass, 17.6 s, 1.18 GB peak |
| `bash -n` on the runner | pass; `shellcheck` not installed; Docker Desktop pipe context not run |

Footprint from `31d5fb5ee` (`pnpm repo:footprint`): code and config +844/-59, tests +2343/-26, docs +31/-4, generated +103/-2, work records +76/-8. Tests exceed the estimate below because of real native fixtures (admission, Activity fact mapping, launcher, connected tree) and, in the correction, the missing fact and custody assertions; they reuse the existing execution and live-finality harnesses. No line gate; consolidation is deferred to the owners below.

Nonblocking findings moved to their owners: Observability README (header/certificate guidance reconciled), infra development README (agent-tracing paragraph now sits with Phoenix), Story Play README (naming in `trace.ts`, unbounded cleanup `docker rm` in the proof runner).

For the reviewer:

- The launcher and its test had two conflicts with the joined developer workbench; both sides were kept.
- pnpm moved three existing transitive lock entries to `@opentelemetry/api` 1.10.0; they were restored by hand and the frozen install passes, so the lockfile only adds.
- `TEMPORAL-OPS-01` is still unjoined and overlaps Story Play's Activities and the development scripts.
- The authorization double release is unchanged and recorded in the [Story Play README](../../../../../packages/domain/story-play/README.md#when-something-is-interrupted).

## Proof left to OBS-06 (NOT RUN)

A provider-free scripted story with a held and a published attempt: spans in an owned, isolated Phoenix store with its own credentials match the stored steps, effects and settlement; no sentinel text anywhere; Phoenix stopped, hung or refusing changes no story result; general telemetry off; worker restart and shutdown; span loss under load; whether the Phoenix 22.1.0 Sessions view groups these spans usefully.

Also unproven: the Phoenix sign-in and key creation screens in a browser. Through the API on 2026-12-09 Phoenix 22.1.0 marked the initial password for reset, issued a system key, and accepted ingest with it (200) and not without (401).

Estimate: ~300–400 source lines, ~400–550 test lines, ~50 documentation lines. Replaces only the two `offscreen.*_tokens` attributes.
