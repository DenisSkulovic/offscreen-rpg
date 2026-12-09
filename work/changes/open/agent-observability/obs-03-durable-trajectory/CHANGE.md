# OBS-03 | Ordinary durable agent trajectory

**Standing:** SUBMITTED for independent readiness review; not Ready, not commissioned. Both predecessors are joined. Facts reconciled with the joined source at `833b4862591871529f6bc95e7faa04f1f85d81c8`; target `implementation/agent-observability`; branch `change/obs-03-durable-trajectory` (not before commission). [Parent](../README.md), [task queue](TASKS.md), [source map](SOURCE-MAP.md), [design §8](../../../../designs/open/campaign/WRITER-QUALITY-EVALUATION.md#8-local-agent-observability--selected-next-evolution-2026-12-08). No paid calls, protected content, new persistence, recovery policy or provider changes.

## Outcome

With the optional local Phoenix running and its key supplied, an ordinary `pnpm dev` or `pnpm dev:scripted` Worker records one metadata-only span for each story Activity it runs. In Phoenix the operator sees, for one attempt: which model steps and tools ran, in what order, how long each took, how each ended, whether a request was sent, how its money settled, token counts and the settled charge. No story text, prompts, tool input or output, or error text.

Off by default. Missing, wrong or unreachable tracing never changes what the story does.

## What the operator will not see

- **No connected tree.** Each span is its own trace. They are grouped by attempt (`session.id`, `offscreen.attempt_id`).
- **No workflow spans and no API spans.**
- No span for `recordNotInvoked`, or for a reconcile pass that changed nothing.
- Lost spans are possible and are not retried. The database and Usage stay the record of what happened.

## Decided

| Decision | Why |
| --- | --- |
| The Temporal OpenTelemetry plugin is **not** registered in ordinary runs | Its spans cannot pass the closed admission: other names, scopes and attributes; workflow spans copy the whole `WorkflowInfo` into attributes; failures carry the error message and an exception event. Without its workflow spans, activity spans point at parents that were never sent. Details in [SOURCE-MAP](SOURCE-MAP.md#temporal-plugin-1240). This follows §8.2 (omit a producer that is not safe, label coverage partial) |
| So no context propagation, no context manager, no workflow bundle change, no Client change, no API change | Nothing is left to propagate. Every span is started with `root: true`, so ordinary tracing behaves the same with general telemetry on or off. No AI SDK integration is registered, so there is nothing to suppress. OBS-06 still runs it with general telemetry off |
| No new dependency and no lockfile change in T01–T04 | Story Play stays free of OpenTelemetry: it hands the host a plain record |
| Story Play says **what happened**; Observability **writes the span** and drops anything not on its list; the Worker only connects them | One place owns the attribute list |
| A separate `traceActivity` callback, not extra fields on `ActivityReport` | Every `ActivityReport` field is written to the logs |
| The operator creates the Phoenix system key in the Phoenix UI and saves it in an ignored private file | No script handles the admin password and no admin bearer is added. Phoenix storage is lost on stop or restart, so the key must be made again each time. Automating this is a later convenience |
| The connected synthetic tree is built here as a Story Play durable test (T05), not as a separate fixture program | It reuses the durable test setup and needs no second Phoenix to run. OBS-06 reads the same spans in a disposable Phoenix |
| Tracing is enabled by `OFFSCREEN_DEPLOYMENT=development-poc` | Not `DEPLOYMENT_ENVIRONMENT`, which belongs to the Grafana export |

A connected tree in ordinary runs would need the closed admission rule of §8.2 to be changed. That is an owner decision and is not proposed here. The connected native tree with synthetic content stays a fixture-only result (T05).

## Spans

| Activity | Span | `offscreen.outcome` |
| --- | --- | --- |
| `bind` | `story.bind` | `bound`, `refused` |
| `generateStep` | `story.generate` | `answer`, `proposals`, `refused`, `failed`, `unknown`, `cancelled` |
| `invokeTool`, `seal` | `story.tool`, `story.seal` | `ok`, `recoverable`, `denied`, `failed`, `cancelled`, `unknown` |
| `recoverStep` | `story.recover` | a `terminal` step's status; `unknown`; otherwise `completed` |
| `releaseStep` | `story.release` | `released` → `ok`; `dispatched` → `unknown` |
| `closeFinance` | `story.close` | `sealed`, `published`, `failed_known`, `held` (with the hold reason) |
| `publish` | `story.publish` | `published`, `refused`; `blocked` → `held` |
| `abandon` | `story.abandon` | the close result's kind when the Activity returns one, else `completed` |
| `admitOpening` | `story.opening` | `blocked` → `held`; `refused`; otherwise `completed` |
| `reconcile` | `story.reconcile` | `completed`, only when a count is above zero |

A thrown Activity: cancellation is `cancelled`; `generateStep`, `invokeTool` and `seal` are `unknown` (the effect may have happened); the others are `failed`. A thrown span has error status with no description.

Token counts use `llm.token_count.*` so Phoenix counts them. Phoenix may then show its own price estimate; the settled charge is `offscreen.cost_usd`, set only for a `compatible` settlement. `offscreen.transport` tells a scripted send from a paid one.

## Coordination

| Other work | Shared files | Rule |
| --- | --- | --- |
| OBS-02 (joined) | `agent-tracing.ts` | T01 extends it |
| OBS-01 (joined) | `config.mjs`, `dev-actions.sh` | T04 calls `phoenix_state` |
| TEMPORAL-OPS-01 (unjoined) | `create-activities.ts`, `types.ts`, `generate-step.ts`, `dev-actions.sh`, Story Play and Worker READMEs | Not a prerequisite. Whichever joins second reconciles. If it joins first, reuse its step-number parser and its settlement disposition |
| DWB-E3-01 (unjoined) | `config.mjs`, `dev-actions.sh` | T04 rechecks both |
| GAME-OBS-08A (on `main`) | `observability/src/startup.ts` | It has a drop-only span filter (`dropUnadmitted`) shaped like the agent tracer's processor. Sharing it is optional; not a reason to rebuild the tracer |
| GAME-OBS-08B (on `main`) | API tracing, development Collector | No shared code. Other spans on the API's global provider are dropped; OBS-03 makes no API spans and T05 uses its own provider |

## Proof left to OBS-06 (NOT RUN)

A provider-free scripted story with a held and a published attempt: spans in Phoenix match the stored steps, effects and settlement; no sentinel text anywhere; Phoenix stopped, hung or refusing changes no story result; worker restart and shutdown; span loss under load; whether the Phoenix 22.1.0 Sessions view groups these spans usefully.

## Still blocks readiness

1. Independent readiness review. Please check in particular: the T05 fixture custody (disposable database, synthetic seed, keys, endpoint, no real content or provider, nothing shared with other exporters); that reasoning is absent there only because the scripted completion has none; the ambient header guard in T01 step 8; the single overall time limit in T04 step 3; and the source mappings.
2. A named owner commission.

Not a readiness blocker, but unproven: the Phoenix sign-in and key creation screens in a browser. Through the API on 2026-12-09 Phoenix 22.1.0 marked the initial password for reset, issued a system key, and accepted ingest with it (200) and not without (401).

Estimate: ~150–250 source lines, ~150–250 test lines, ~40 documentation lines. Replaces only the two unused `offscreen.*_tokens` attributes. Notes M02 and M04 go into the Worker and Story Play READMEs with T02 and T03.
