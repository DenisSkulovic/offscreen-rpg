# DUR-D01 | Durable writer and funded execution: current candidate

**Standing:** current candidate, 2026-12-06, central Wave VI design coordinator. Source facts inspected at `main` `678d3a522`.

- Independently defended (review B, [record](../../committee/first-playable/reviews/2026-12-06-independent-review.md)). Counterpart reviews by Usage, Models and Agents accepted it with conditions applied here (2026-12-06). Ratified by the owner 2026-12-06 at `7aa286d42` (scope: design and canon promotion and construction planning). OD-W6-10 is deferred to the Usage lane-concurrency selection (§7.2). **Not** commissioned or activated. No paid call, namespace or Worker activation.
- **DUR-INV-1 concluded** (§9) with native provider-free evidence.
- **Owner direction** (D-1, D-1b, H-DUR-04, D-3, D-4, D-7) and inherited constraints are in the [README](README.md).
- **Shared contracts** live in [Wave VI shared contracts](../../committee/first-playable/CONVERGENCE.md): lifecycle §1, commands and launch T0 §2, publication §3, evidence records §4.
- **Prior drafts** are kept in Git for provenance: [E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/durable-agent-execution/E1-DRAFT.md), [round 1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/durable-agent-execution/E1-CONVERGENCE.md) and [round 2](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/durable-agent-execution/E1-EVIDENCE.md).

## 1. What this design delivers

Story Play writer missions (initialization, opening, continuation) run as durable, restart-safe executions:
- One Begin drives initialization and then the opening automatically.
- Each later choice drives a continuation.
- Every model call is funded through Usage's existing custody (T0 admission, T1 reservation, T2 one-use dispatch permit, settlement).
- A paid result or committed tool effect is never repeated.
- An unknown outcome holds the attempt; it is never treated as failure or success.
- Recovery never regenerates a sealed result.

The development hold, the scripted transport (D-4) and the explicit retry after a known failure (H-DUR-04) are part of the same design.

## 2. Source facts

Inspected on `main` `678d3a522` unless noted.

| Anchor | Fact | Consequence |
| --- | --- | --- |
| `packages/ai/agents/src/turn/ports.ts`, `run-turn.ts` ~:148–256 | `runTurn` builds `StepRequest{instructions, messages}` itself. It inspects answer text and structured output, validates complete tool proposals, sizes tool results, accumulates the message window and resends it on every step | The ratified core **consumes content**. A Workflow running it must receive content |
| `packages/ai/models/test/integration/durable/agent-turn.workflow.ts`, `activities.ts`, `worker.ts` | The tested specimen runs `runTurn` in the Workflow. Generation and tools are Activities with `maximumAttempts: 1` and `WAIT_CANCELLATION_COMPLETED`. Each Activity derives the exact Run from `Context.current().info`. A step is refused above an admitted history budget (default 1 MiB). There is no codec, no Worker Versioning and no plugin | The proven execution shape; content currently travels in plain history |
| `node_modules/@temporalio/common@1.24.0/lib/internal-non-workflow/codec-helpers.js:155–160` | `encodeFailure` passes `encodedAttributes` through the payload codecs | `encodeCommonAttributes` plus a codec encrypts failure message and stack. Failure `type` and the `cause` chain stay visible |
| `…/converter/extstore.js:21–22`; `data-converter.d.ts` | `externalStorage` is `@experimental`; default threshold 256 KiB; the retrieve context has no workflow identity; the claim is stored unencrypted (E3) | Not selected; codec claim check instead (§9) |
| `packages/commerce/usage/src/index.ts` | The root exports only `inspectOperation`. "Trusted mutation, permits and operator commands stay package-local" | Composition needs a Usage-owned trusted boundary (§5) |
| `usage/src/operations.ts`, `dispatch.ts`, `settlement.ts`, `db/queries.ts` | Every operation opens its own transaction. The first statement is the global advisory lock `714092631` (1 s lock timeout). The permit is in-process, minted only after an acknowledged COMMIT. Lanes are `synthetic_only`. The admission binds an HTTP execution invocation, not a Temporal Run | Tx-scoped cores and a Run binding are additions |
| `packages/ai/models/src/execution/*` | `stepOperation` (bind → reserve → authorize → one `invokeNative` → settle) exists but is not exported | A production step adapter is a Models addition |
| `packages/commerce/entitlements` | `fundingMode: sponsored \| prepaid \| on-demand`; pure eligibility; no real account association | D-3 funding needs ENT composition (§10) |
| `apps/worker/src/main.ts` | Exits 1 | The generic host is new composition |
| `packages/foundation/object-storage/src/object-storage.ts` | `putIfAbsent`/`get` only | Any object-storage use for private payloads needs delete and lifecycle added |

## 3. Selected shape and alternatives

**Selected:** a native Temporal Workflow per Story Play attempt runs the ratified `runTurn`. Generation steps, tool calls and control operations are ordinary Activities. This is the specimen shape promoted to source, matching FND-E2-D3.

| Alternative | Why not selected |
| --- | --- |
| Long Nest request | Does not survive restart |
| Database-polled whole-mission job | Reimplements durable continuation, timers and step history |
| Whole `runTurn` inside one long Activity, resumed from PostgreSQL | Weaker per-step durability and cancellation. A Temporal retry is indistinguishable by Run identity alone. Rebuilds what Temporal already provides |
| Reference-based ports, or one Activity per step that rebuilds context from PostgreSQL with only ids in history | Incompatible with the unchanged ratified core, which consumes content (§2). It needs a resumable-core redesign and Agents re-ratification for no proven gain over encrypted payloads |
| `@temporalio/vercel-ai-sdk` model Activity | Bypasses LLM/Usage custody; unlimited default retries; ambient downloader |
| SDK-owned multi-step loop | Does not expose the per-effect admission and physical-send custody |

## 4. Placement

```text
packages/domain/story-play/src/
  workflows/attempt.workflow.ts        deterministic host over runTurn (./workflows bundle)
  activities/{bind,generate-step,invoke-tool,seal,publish,admit-opening,close-finance,recover-step,reconcile}.ts
  admission/{launch,decision,opening-start,retry}.ts    T0 composers (shared contracts §2)
  execution/{composition-digest,quote-token}.ts
  worker.ts                            exports { workflowsPath, createActivities(deps) }
apps/worker/src/main.ts                generic host: NativeConnection + Worker.create(story-play worker); configuration only
packages/commerce/usage/src/composition/**   trusted tx-scoped composition (§5); standalone operations unchanged
packages/ai/models/src/execution/**    production step adapter over stepOperation; scripted transport (§10); preview sink (LWP)
```

- `@temporalio/*` moves into the pnpm catalog at the specimen-proven 1.24.0.
- Namespace, task queue and concurrency are deployment configuration proposals; nothing is provisioned here.
- `maximumAttempts: 1` for paid or mutating Activities. Bounded native retry only for read-only receipt readback.
- No lock is ever held across external I/O.

## 5. Usage composition

The T0 composers (shared contracts §2) and the step Activities need Usage operations inside a caller transaction. Usage keeps its trust boundary as follows:

- **Subpath:** a Usage-owned subpath `@offscreen/usage/composition`, not root exports.
- **Lock handle:** every function takes a `FinanceLock` handle that only Usage's `financeTransaction(db, body)` can mint (a module-private class checked by `instanceof`). Usage opens the transaction, takes the finance lock, sets the lock timeout, runs the caller's composed body with the handle, and classifies a failure after the body as `commitUnknown`, exactly as its own `runTransaction` does today. No importer can mint a handle on a transaction it opened itself. The handle is bound to its originating transaction object and is invalidated when the body returns or throws; every composed function checks both the brand and that the handle is active on the transaction it receives, so a retained or leaked handle refuses.
- **Functions:** transaction-scoped forms of the existing `openOperation`, `reserveAttempt`, `observeAttempt` and `inspectOperation` (today each takes `db` and opens its own transaction), plus the new `lockActorAndPayer`, `discoverMonetaryPolicy` (the current platform and account revisions and the account rules), `checkCombinedAffordability` (one or two proposed envelopes, each with its operation facts and cap) and `publicationClearance`. `publicationClearance` is a read over existing `inspectOperation` facts: operation closed to new effects, no held, pending, uncertain or conflicting attempt, and zero pending expense.
- **Importers:** a lint dependency rule allows only `@offscreen/story-play` to import the subpath, and within it only the step module may import `observeAttempt`. An import-boundary test enforces both. The handle is checked by a module-private brand; a duplicate module copy fails closed (refusal, not bypass).
- **Lock timeout:** the finance lock sets `lock_timeout = 1s` for the rest of the composed transaction, deliberately. Every later lock in a composed transaction is a short row or advisory lock, and a timeout rolls back before commit with no effect.
- **Alternative for Usage review:** coarse Usage service calls (`admitAndReserve`, `reserveStep`, `settleStep`, `closeAndClear`) instead of a handle-plus-functions subpath. This is not selected because T0 must run Stories and Story Play writes between Usage steps in one transaction, and the Usage design forbids arbitrary caller callbacks inside Usage. Usage decides at its review.
- **Permits:** stay process-local inside the Models/Usage step path and are never returned, logged or placed in history.
- **Unchanged:** the standalone self-transacting operations keep their current behavior as thin wrappers.

Usage counterpart review (2026-12-06) accepted this boundary with the `financeTransaction` correction above. Canon describes T0/T1/T2 as Usage-owned transactions; the composed form is therefore a canon amendment to [spending and entitlements](../../../../docs/technical/platform/spending-and-entitlements.md#selected-authority-and-dispatch-boundary), ratified with this design.

**Capacity (estimates, not measurements).** Finance-lock hold per transaction is expected to be about 30–80 ms for the composed T0 (20–40 statements including Stories and Story Play writes) and about 10–20 ms each for T1, T2, transaction B and settlement: about 30–50 ms per generation step, so the global lock alone allows roughly 20–30 steps per second platform-wide. It is not the binding limit today (see the lane rule in §7.2). The real risk is T0 latency under queueing, because `lock_timeout = 1s` refuses a T0 that waits. T0 lock-hold p99 is a construction measurement gate, alongside the canon's aggregate-performance obligation (M02). The growth route, if measurement demands it, is a Usage selection to shard the finance lock by payer.

## 6. Start, reconciliation and Run binding

**Start:**
- SQL cannot commit atomically with a Temporal start. The committed attempt row (`start_state = pending`) is the start intent.
- After commit the API calls `client.workflow.start`:
  - with workflow id `story-play-attempt-<attemptId>`, which carries no narrative;
  - with no Workflow retry and duplicate rejection;
  - treating "already started" as success after verifying the existing execution against the database intent.
- A Temporal Schedule invokes the Story Play `reconcile` function every 60 s, batching at most 50 rows each of:
  - attempts that are pending for more than 30 s;
  - foundations with `opening_policy = continue`, no opening admission and no `opening_block`;
  - `sealed` attempts bound to a Run that has ended, requested more than 30 s ago: `close-finance` then `publish` under the stored `executor_ref` (§8). Blocked finance or a refused publication leaves the attempt `sealed` for a later pass; nothing is regenerated;
  - `running` attempts bound to a Run that has ended, requested more than 30 s ago: `close-finance` only, which classifies the attempt `held` or `failed_known` (§7.2). No send, no new attempt and no automatic retry;
  - `held` attempts (§7.2) and attempts marked for erasure (§9).
- A bound Run has ended only when the server reports that exact Run completed, failed, cancelled, terminated or timed out, or does not know it and the 24-hour run timeout has passed since the start was requested. Any other status, or a failed lookup, leaves the attempt untouched. The two ended-Run classes share one batch and run before erasure, which deletes the Run they ask about.
- A cancellation does not revoke a valid seal: a cancelled attempt that sealed is published under the ordinary publication checks (finance clearance, current participant, content liveness), as the Workflow itself does.
- Deterministic identity plus the atomic bind make competing reconcilers safe.
- An unbound attempt past its start deadline may be terminalized only under a protected fence with no-effect proof. An unknown start never releases money.

**Binding (M05, M06, WIV-H01):**
- The `bind` Activity reads `{namespace, workflowId, runId}` from `Context.current().info`. There is no input fallback and chain identities are never used.
- Under the finance lock and the attempt lock, binding records the exact Run in **Usage**: a new versioned nullable Run binding on the operation, with the admission digest unchanged. It records the same Run in the Story Play attempt `executor_ref` atomically.
- The same Run binding again is idempotent (M05). A different Run is refused.
- Every later Activity has Usage verify the exact Run against its recorded binding, and Story Play verify the attempt.
- **Manifest integrity (M06):** the admission stores `sha256(canonical{profileRevisionId, skillVersionIds, toolBindingVersion, writerPolicyVersion, routeId, routeVersion, caps})`. `bind` recomputes it from the captured configuration and code constants and refuses any mismatch before dispatch.

## 7. Steps, paid-result custody and fencing

### 7.1 Generation step

0. **Input capture (before the send):** the step's input bodies (instructions, messages, exposed tool schemas not already stored) are encoded outside any transaction, then inserted into `story_play_content` as class `optional` in their own short transaction under the shared story content scope lock, without the finance lock.
1. **Transaction A = T1** (Usage `financeTransaction`, then the shared story content scope lock, then the attempt row): Run binding check; verify every input digest is live (`erased_at IS NULL`; an erased input ends the step `failed_known` with reason `content-erased` and no reservation); `reserveAttempt` for a physical-try key derived from the logical step; insert the `story_play_step` row with `status = reserved`, the `input_manifest` digests and the Usage attempt id. The model input is therefore durably recorded before any byte can be sent.
2. **T2, a separate transaction** (Usage `financeTransaction`, then the attempt row): `authorizeDispatch` moves the Usage attempt `reserved → dispatch_committed` and the step row `reserved → dispatched` in the same transaction. Usage mints the one-use permit only after that commit is acknowledged durable, as its source requires, and returns it outside SQL; exactly one send consumes it on the actual bytes. A crash between T1 and T2 leaves both `reserved`, which is the fenced `definitelyUnsent` case (`release_reserved`, L05); a failure after T2's body is commit-unknown and is treated as possibly dispatched.
3. **Physical path (Models-owned):**
   - fixed endpoint, method and route;
   - SDK `maxRetries: 0`; no implicit downloads; `redirect: 'error'`;
   - strict provider allowlist with fallback disabled; zero data retention and data-collection deny;
   - bounded body, response, deadline and cancellation;
   - every unexpected redirect, retry, fallback, model, price or missing usage is refused.
   - These are pin behaviors to prove (C01, H01, H02).
4. **Result bytes first:** the result body is encoded and inserted into `story_play_content` (digest-deduplicated per story) as class `optional` in its own short transaction under the shared story content scope lock, **without** the finance lock. It has no financial meaning on its own; if transaction B never commits, it stays an unreferenced optional row, removable only through the erasure procedure and gone with the story. If the digest is already an erased tombstone, the insert is refused `content-erased` and writes nothing; that refusal never stops settlement: the step proceeds straight to transaction B, which settles the charge and records the step `failed` with reason `content-erased`.
5. **Transaction B** (Usage `financeTransaction`, then the shared story content scope lock, then the attempt row, then the result content row `FOR NO KEY UPDATE`): `observeAttempt` with the final charge; then, if the result row is live, promote it to `authoritative` and set the step row's `status` and `result_digest`; all **in the same transaction**. Promotion, settlement and the recovery reference therefore commit atomically, and only then does the Activity return. Megabyte bodies never run under the platform-wide lock; transaction B only updates one small row's class.
   - **Erasure race.** Erasure takes the exclusive story content scope lock, so it serializes with B. If erasure committed first, B still settles the charge (settlement never depends on body bytes), records the step `failed` with reason `content-erased` and its digest, and the step is never recovered, returned or published. If erasure commits after B, the authoritative result reads as erased everywhere: `recover-step` returns `content-erased`, the attempt can only end `failed_known`, and publication refuses through the sealed-digest liveness re-check (WVW-08). A foreign key proves only that a row exists; every consumer of a result checks liveness under the shared scope lock.
6. Known expense is recorded even when the output is invalid. Nothing is ever recorded as zero or as an invented generation id.

### 7.2 Failure windows and the Usage attempt as the fence

The fence is **Usage's own physical-attempt state machine** (`packages/commerce/usage/src/settlement.ts`), not a separate epoch:
- `reserved` → `dispatch_committed` at T2.
- An observation from `dispatch_committed` or `uncertain` (settlement.ts:855) either books the charge (`settled`) or, for retained non-final or id-less final evidence (settlement.ts:827), moves the attempt to `uncertain`. Conflicting evidence leaves the state unchanged and appends a hold.
- Only a `reserved` attempt can be released (`release_reserved`, settlement.ts:723); that is the `definitelyUnsent` case (L05). After T2, non-execution closes only through an operator zero-charge with a `verified_pre_send_abort` and the operation closed to new effects.
- A repeated equal observation on a `settled` attempt is idempotent. A different amount or effect id appends a sticky hold (`amount_conflict`, `effect_conflict`). Booked money is therefore settled exactly once, and conflicting evidence becomes an incident, never a second charge.
- Canon ([spending and entitlements](../../../../docs/technical/platform/spending-and-entitlements.md) L47): an unknown effect, id, cost or finality holds the original reservation; there is no automatic release, no expiry-as-zero and no replacement permit.

`recover-step` and `close-finance` **never write an observation**: they only read. Only transaction B, a late compatible observation, or an operator `reconcile_attempt` changes a physical attempt.

| Window | Behavior |
| --- | --- |
| Transaction B committed, Activity acknowledgement lost | `recover-step` reads the `story_play_step` row. A terminal row (`answer`, `proposals`, `refused`, `failed`, `cancelled`) is returned; a row still `dispatched` is classified `unknown` (next rows); a row still `reserved` was never dispatched and follows the T2-never-committed row. No provider call and no write |
| Activity timed out while the original still runs, same Run | `recover-step` reads only and classifies the step `unknown`; the step row stays `dispatched`. The mission attempt becomes `held` and the Workflow completes. A late transaction B from the original is accepted whenever the physical attempt is `dispatch_committed` or `uncertain`: it books the expense and records the step. The result is not resumed into a finished Workflow |
| Provider answered, worker died before transaction B (bytes lost) | The physical attempt stays `dispatch_committed` (or `uncertain`) with the original reservation held, never released as zero. The mission attempt becomes `held` |
| T2 never committed | `release_reserved` from `reserved`. A new physical try needs a new key under the remaining cap, deadline and authority |

**Provider effect id as early as possible (Models amendment; no Usage change).** The physical path records the provider's generation id the moment it is available: from the response headers where the pinned route provides it, otherwise from the first streamed chunk. It is recorded as an `uncertain` observation with the effect id in a small finance-locked transaction (`planNonFinal`, settlement.ts:282, assigns the id once and appends no hold). Models adds this: today the generation id is read only from final `providerMetadata`. A `fetch` wrapper in the provider factory (the same seam the fixtures use) reads the response headers at the first byte and the first `response-metadata` stream part, and calls a new effect-id port. That write runs off the native consumer path, like preview: it never blocks or delays the consumer, and its failure leaves the attempt `dispatch_committed`. This narrows the id-less window to the time between the first response byte (or the first SSE chunk if the header is absent) and the commit of that small write. It does not close it there: the asynchronous write can be delayed, fail or be interrupted by a crash, and until it commits the attempt is id-less. Whether the pinned OpenRouter route sends the id in a header is unknown from source and is a construction proof in streaming and non-streaming modes; if the id arrives only with the full body, the id-less window is wider. After a crash, an operator can then settle the exact charge from the provider's usage record through the existing `reconcile_attempt` admin command (admin.ts:647). Lost bytes with a recorded id are therefore resolvable, subject to the C01/H01/H02 wire proof.

**Resolving `held`.** `held` is a database state with a reconciler, not a resident Workflow, so pinned builds still drain. The Story Play reconciler moves a `held` attempt to `failed_known` only when every one of its physical attempts is `settled` or `released`, the Usage operation has no open incident (`inspectOperation`), and all tool effects are resolved. Only then is the ordinary retry offered.
- **With an effect id:** a late transaction B, or operator settlement from the provider record, resolves it.
- **Without an effect id** (the crash came before the headers): under canon the reservation stays held indefinitely. The mission attempt stays `held` and the reservation keeps counting against the account and sponsored allowance. **The lane is blocked too:** Usage permits one potentially sent physical attempt per lane (canon L31; unique index `usage_attempt_lane_possibly_sent_unique`), and `laneEligible` refuses every new open, reserve and dispatch on that lane with `unresolved_effect` while a `dispatch_committed` or `uncertain` attempt exists. Until an operator settles it through `reconcile_attempt` (admin.ts:647), using a unique matching generation id from the provider's activity record, no user can send on that lane. If that record yields no unique matching id and no affirmative nonexecution proof (activity can lag or expire, several generations can share the window, zero-retention routes keep none), canon L47 leaves no automated or ordinary operator release, and the lane stays held for every user indefinitely; acknowledge and resume do not clear it. Funded activation therefore requires a named operator runbook for this case: a provider-side proof of nonexecution, or an explicitly authorized replacement of the synthetic or funded lane. Lane concurrency narrows the blast radius but does not remove this exposure. Whether the player may start a fresh funded attempt while that reservation stays held is owner decision **OD-W6-10** (shared contracts §8); under the single-flight lane rule a fresh attempt cannot dispatch anyway until the lane is resolved. The owner's H-DUR-04 direction stands: a fresh attempt only after a conclusively resolved failure.

**Lane concurrency.** Single-flight per lane is the first-playable selection and the binding throughput limit: one paid send of seconds to tens of seconds per lane, about 0.05–0.5 sends per second. It is adequate for the development POC and not for multi-user funded production. Per-lane concurrency or more lanes is a separate Usage selection required before multi-user funded activation; it is raised to the owner and not adopted here.

**Shutdown.** The Worker's `shutdownGraceTime` exceeds the provider deadline, so a deploy drain or SIGTERM lets an in-flight send reach transaction B. Only a crash or a forced kill produces lost bytes. This is coordinated with WRK-D01's lifecycle.

### 7.3 Tool effects

- An `invoke-tool` Activity commits the working-provider receipt and the `story_play_tool_effect` row in one transaction.
- An unknown mutation is resolved by fenced owner readback (WVW-07 `resolveWorkingEffect`). A missing receipt while the attempt is running is **not** proof of non-execution.
- Every reserved tool ordinal that never reaches `invokeTool` must be observable as `not_invoked`: a refused mixed batch, a halted turn and a classified fault all leave such ordinals (`run-turn.ts` L217–239). The Agents core records their `effectKey`s in the turn outcome (`notInvoked: effectKey[]`), deterministically and Workflow-safely. This is additive; `toolAttempts` keeps its meaning (reserved, never refunded). Agents counterpart review accepted it as the only core change.
- Read observations `{scope, document_id, revision, range}` travel with the tool result (FND-Q5).

### 7.4 Cancellation

- Cancellation is checked before every step, tool call and T2.
- On cancellation: stop new sends, drain within a bound, settle late evidence even after revocation, then close.
- Cancellation never means zero expense, and it never discards the working set before settlement.

## 8. Outcomes, clearance, publication and retry

Core `failed`, or a locally `settled` cleanup, is **never** financial or effect clearance (H-DUR-05). At `run-turn.ts:154–172` both thrown and unknown generation map to `failed`, and `cleanup` can be `settled` with financial effects unresolved.

| Fact | Classification | Allowed |
| --- | --- | --- |
| Activity ACK lost, throw, timeout, malformed or unknown settlement | reconcile exact physical key and step custody | hold; no blind retry, new cap or replacement Run |
| Stored valid result, ACK lost | recover the identical result | continue only under a live fence and deadline |
| Known expense, result lost or rejected | record full expense; `failed_known` only when every physical attempt is `settled` or `released`, the operation has no open incident, and all effects are resolved (§7.2) | explicit retry only (shared contracts §2.3) |
| Seal exists, publication ACK lost | seal is the recovery candidate | publication readback or publication only; never regenerate |
| Cancelled, deadline or limit | sticky stop | settle old effects; no automatic retry |
| Turn complete with a valid seal | not yet published | clearance, then publication |

**Clearance and publication (CAM-Q6, seam C):**
1. `close-finance` closes the Usage operation to new effects.
2. `publish` takes the finance lock and runs `publicationClearance` over the exact operation: closed to new; no unresolved incident or hold; nothing pending, uncertain or conflicting; every physical outcome settled-compatible or `definitelyUnsent`; `pendingMicrousd = 0`. `disposition === 'settled'` alone never suffices.
3. Then the publication body (shared contracts §3.2). Publication makes no financial write.
4. A valid seal survives blocked finance.

**Retry (H-DUR-04):**
- **Financial task identity is the attempt:** `task_namespace = 'story-play'`, `task_id = attemptId`. A retry is a new attempt, so it is a new Usage task with its own envelope: its own phase cap, reserved under its own new consent and quote (H-DUR-04). It stays within the account and platform caps. The earlier attempt's expense stays settled and counted against those caps and the sponsored allowance; it is never refunded or moved.
- Canon ([spending and entitlements](../../../../docs/technical/platform/spending-and-entitlements.md) L31): a funded task is one explicitly consented creative execution attempt within an immutable business admission; Temporal retries, replays, steps, Runs and physical sends never create a task.
- Within a task, no new envelope is ever created.
- A `history_budget` or `context_over_budget` stop is a known failure: the retry costs again, and the retry quote says so.

## 9. Temporal history content, payloads, versioning and run transfer (DUR-INV-1, concluded)

**Basis.** Established practice for production AI agents on Temporal, read 2026-12-06: the [platform-hub AI reference architecture](https://github.com/temporalio/platform-hub/blob/main/docs/ai-engineering/reference-architecture.md), the [AI cookbook](https://docs.temporal.io/ai/cookbook) and its [claim-check recipe](https://docs.temporal.io/ai/cookbook/claim-check-pattern-python), [worker best practices](https://docs.temporal.io/best-practices/worker), and the data-encryption, external-storage, versioning, continue-as-new and retention documentation. The [Grid Dynamics case](https://temporal.io/blog/prototype-to-prod-ready-agentic-ai-grid-dynamics) is the only documented production deployment found, and it does not cover encryption, history size, versioning or continue-as-new. The reference architecture and documentation are official recommendations. The cookbook recipes and samples are examples. Every selection below was checked against the pinned SDK 1.24.0 and the server bundled in Temporal CLI 1.10.1 (server 1.32.2) by provider-free, network-isolated native experiments E1–E6 (§12).

**Agreement with practice.** The agent loop runs in the Workflow, and every model call and tool call is an Activity with its own timeout. Content crosses the Activity boundary as ordinary payloads. Physically excluding narrative from Temporal is not a requirement; confidentiality, lifecycle and size are, and they are met as follows.

| Concern | Selection | Native evidence |
| --- | --- | --- |
| Confidentiality | AES-256-GCM `PayloadCodec` on Client and Worker, with key id and version in payload metadata. Old keys are kept for authorized replay. A failure converter with `encodeCommonAttributes: true` is supplied through **`failureConverterPath`** on both the Worker data converter and `bundleWorkflowCode`. In 1.24.0 a failure converter passed as an object is silently ignored. Failure types are fixed sanitized codes. There is no public codec server, and production raw history access is not authorized | E1: zero canary hits in raw history, CLI `show` and `describe`, including the pending heartbeat. Visible metadata: failure type, `nonRetryable`, activity and workflow type names, ids, worker identity and cause depth. The control without the codec leaked in seven events |
| Large payloads | A **codec-level claim check**, chained as `[encrypt, claim]`. Payloads over **128 KiB** after encryption are written to object storage under `temporal/<namespace>/<sha256>` and replaced by a reference of about 90 bytes (`{sha256, size}`, no content); loads verify the hash. A `PayloadCodec` receives no workflow identity in 1.24.0, so keys carry no story id. Each attempt Workflow has a 24-hour run timeout (`held` is a database state, so no Workflow stays open longer). Blobs expire by a bucket lifecycle rule of **10 days** from creation. A blob can be referenced at most for the run (24 h) plus the namespace retention after close (7 days), so 8 days; the 2-day margin covers retention-timer and deletion lag and a delayed `held` reconciliation, so no open or replayable history can reference an expired blob. The local and test adapters emulate the rule with a sweep. If object storage is unavailable, decoding fails before any Activity code runs, so no reservation or send happens; Workflow tasks retry until storage recovers. This is the documented route and uses only the stable `PayloadCodec` interface. SDK `externalStorage` is `@experimental` in 1.24.0, and its claim is stored unencrypted, so it is reconsidered when it is stable | E3: native external storage works, but is experimental. E4: round trip, Worker restart and `runReplayHistory` pass; blobs encrypted; history holds only references |
| Payload ceiling | The SDK core warns at 512 KiB and refuses above 2 MiB. An oversized Activity **input** makes the Workflow task fail and retry until the run timeout (the attempt is stuck). The claim check keeps every payload far below this. The Workflow also sizes each step input before scheduling, and above the admitted route's input budget ends the attempt `failed_known` (`context_over_budget`) without a send | E2: 2.5 MiB and 5 MiB inputs fail with `PAYLOADS_TOO_LARGE` and retry; oversized results fail the Activity |
| History growth | The core resends the whole message window each step, so inline history grows quadratically: 10 steps of 30 KiB reached 3.4 MB. The reference architecture trims to a rolling window. Here the window is bounded by the admitted route's input budget and CTX policy (not changed by this design), and the claim check moves large inputs out of history. Each attempt is bounded by its admitted step cap. The targets are under 2,000 events and 10 MB, with Temporal's 10,240 events and 10 MB as warning lines. If `continueAsNewSuggested` or the attempt's own byte budget is reached, the attempt stops at the next step boundary as `failed_known` (`history_budget`), offering the ordinary retry; continue-as-new is not used in v1 | E2 measurements; `continueAsNewSuggested` first turned true at 4.2 MB and 249 events |
| Versioning | **Worker Deployments** with `PINNED` as the default behavior. Each attempt finishes on the build that started it, and old builds drain before they are retired. `patched()` is used only if an auto-upgrade Workflow is ever introduced. CI replays recorded histories against the new bundle before promotion | E5: deployment, current-version switch and pinning on the bundled server; the old build drains; a `patched()` replay passes and an unpatched change fails with `DeterminismViolationError` |
| Retention and erasure | Temporal history is operational only. Permanent state is in PostgreSQL (§7, shared contracts §4). Namespace retention is short (7 days, configurable). On story erasure, or on partial erasure of content in that story (shared contracts §3.3), the Story Play owner calls `DeleteWorkflowExecution` for each closed execution recorded on the story's attempts. An open attempt is not terminated while a paid effect may be in flight: it is marked `erasure_pending`, cancellation is requested, and its execution is deleted once it closes or becomes `held` (shared contracts §3.3). History then holds no reference to the story's claim blobs, but deleting a reference does not destroy the ciphertext or the key: until the lifecycle rule removes them, the blobs remain decryptable by a principal holding both bucket read access and the codec key. This bounded residual is at most the 10-day lifecycle plus the store's own lifecycle processing delay (typically up to a day) from blob creation. It is restricted: the bucket and the codec key are readable only by the Worker and API service identities, no human or operator role in production has bucket read, and keys live in the deployment secret store. Story erasure is therefore immediate in PostgreSQL and Temporal visibility, and bounded, access-restricted and time-limited for claim blobs; it is not instant physical deletion. The `ObjectStorage` abstraction needs only the lifecycle rule, not a new delete operation. Per-story encryption keys are not selected; they go beyond documented practice and deletion already covers erasure | Documentation; lifecycle and deletion proof pending (§12 proof 13) |
| Retries | Paid generation and mutating Activities have `maximumAttempts: 1`, because Usage custody owns ambiguous provider effects (§7). This deliberately deviates from the documented bounded retry with `nextRetryDelay`; the provider SDK's own retries are also off, as practice requires. Read-only readback and control Activities use bounded Temporal retry, with non-retryable sanitized types for 4xx and policy refusals | Specimen `maximumAttempts: 1` |
| Continue-as-new, reset, replacement Run (H-DUR-03) | Not used in v1: attempts are bounded. The **Usage-owned two-stage transfer** remains the only future route. The old exact Run freezes dispatch and records successor intent, checkpoint, counters, deadline and manifest. Usage transfers the binding only on authenticated server evidence of the exact successor, with no overlap and no transfer over unresolved effects. Until it is proven, reset, continue-as-new and replacement stay denied for real operations | E6: continue-as-new keeps the workflow id, changes the run id, and carries counters; `firstExecutionRunId` links the chain. This confirms that chain identity is not Run identity |

**Deviations from practice, stated:** single-attempt paid Activities, and the full window resent each step (bounded by budget and the claim check rather than trimmed). The sanctioned TS AI integration (`@temporalio/vercel-ai-sdk`) is not used, for the custody reasons in §3.

## 10. Funding and the scripted environment

- **Product path (D-3):** each user's own Usage account with verified `owner_user_id`. The payer is never inferred from story ownership. Supplier expense, customer money and product allowance remain distinct, and there are no invented credits.
- **Sponsored product allowance (owner direction OD-W6-6).** Canon keeps payments, future service credits and supplier expense separate, and places all money, allowance and settlement in Usage ([spending and entitlements](../../../../docs/technical/platform/spending-and-entitlements.md) L15, L27). With no credits implemented, and none to be invented, the allowance is defined as follows:
  - **Grant:** an ordinary account-scope lifetime money rule (key `sponsored-lifetime`, no selector) published by an operator through the existing `publish_policy` admin command, which already writes immutable revisions with operator, reason and evidence (admin.ts:592). No new rule type, Usage schema or admin command is needed. Entitlements records `fundingMode: sponsored` for the account and interprets it as an admission predicate only. It holds no money.
  - **Enforcement:** every envelope (T0) and every reservation (T1) must fit the sponsored account cap and the platform lifetime and daily caps together. The allowance is shared by all of the account's stories; there is no story allowance.
  - **Settlement:** actual supplier expense is settled against that account, exactly as for any operation. There are no customer-money, payment or billing entries, and no conversion into credits.
  - **Presentation:** "Sponsored usage: up to $X of model cost", with the remaining amount from Usage inspection. It is never called credits, balance or price.
  - **Rule semantics (existing Usage rules, confirmed by Usage counterpart review):** each revision states an absolute lifetime amount, not an increment; rule keys stay stable (`checkRuleContinuity`). Lowering the amount below settled plus held expense denies future admission and never alters settlement (canon L39). Held-unknown reservations consume the allowance until resolved. If Entitlements `sponsored` and the Usage rule disagree, admission refuses. The immutable revisions with operator and reason are the audit trail. The cap restricts spend, and the sponsorship is the operator's decision to pay up to it; a balance is never permission. A distinct `funding_source` tag is a later selection when real credits exist.
  - **Exhaustion:** the account cap refuses new reservations. The player sees an honest funding refusal; for an opening, that is the `opening_block` recovery.
  - **Future:** real service credits or payments, when designed, become a different `funding_source` and rule. This allowance never silently converts into one.
- **Internal diagnostic budget:** a separate account (`internal-diagnostic:<environment>`) with its own lane and policy. It never debits a user's allowance.
- **Scripted transport (D-4):** Models exposes a closed transport factory, `createTransport({kind: 'live'} | {kind: 'scripted', script})`; the scripted module is unreachable for `live`. The composition root parses the non-production setting `MODELS_TRANSPORT=scripted` and refuses it at startup in production (a startup test proves it); Models receives an already-validated value. Lanes are `synthetic_only` with synthetic accounts. Authentication, admission, Workflow, Activities, T1/T2, settlement and publication are all real. The script consumes the exact wire bytes after `consumePermit`. Nothing proven with the script carries over to live supplier behavior or creative quality.
- **First activation:** scripted environment only. Real provider calls need a separate owner permission.

## 11. Counterpart obligations

| Owner | Needed |
| --- | --- |
| Usage | `./composition` subpath with `financeTransaction` and transaction-scoped operations (§5); a write-once Run binding column (the admission digest stays unchanged), with the same Run idempotent and any other Run refused; `publicationClearance`; two-stage transfer (§9); native lock-order, race and commit-ambiguity proof and T0 lock-hold measurement. No schema change for the sponsored allowance |
| Entitlements | `fundingMode: sponsored` as a pure admission predicate holding no money; trusted current composition; real account association |
| Models | a **new** exported production step adapter (today only test fixtures exist, in `test/integration/durable/activities.ts`), promoted with `ai` and the provider moved to dependencies and the fixture copies retired; early effect-id capture (§7.2); closed `live \| scripted` transport factory (§10); preview sink (LWP §8); exact-pin wire proofs C01, H01, H02 |
| Agents | `notInvoked` effect keys for every reserved but uninvoked ordinal (§7.3), tested on the mixed, halted and fault paths; no other core change |
| FND | generic Worker host; FND-Q3/Q5; codec and key custody (§9) |
| DEL | research child within the same Run and envelope only (DEL-Q1) |
| `packages/foundation/object-storage` | claim-check bucket with a 10-day lifecycle rule and service-identity-only read (§9); no new interface operation |
| WRK-D01 (Wave VII Worker hosting) | builds on this first Temporal host as its predecessor; DUR owns the Story Play composition and its pins, and WRK reuses its lifecycle, configuration and probes. No parallel implementation |
| Story Play (WVW-07/08) | attempt execution columns, step and effect records (shared contracts §4), publication predicates |

## 12. Proof

**Run 2026-12-06 (provider-free, `unshare --net`, CLI 1.10.1 with server 1.32.2 and digest verified, SDK 1.24.0, Node 24.19.0).** These are scratch design experiments outside the repository, not construction tests. Scripts and raw outputs are kept with the coordinator's session; construction re-creates them as repository tests.
- E1 encryption canary: PASS (results in §9).
- E2 history growth and payload ceilings: PASS (measured).
- E3 SDK external storage: works, experimental, claim unencrypted.
- E4 codec claim check: PASS, including restart and replay.
- E5 Worker Deployments pinning and `patched()` replay: PASS.
- E6 continue-as-new Run identity: PASS.

**Construction and qualification (NOT RUN):**
1. ACK loss after transaction B: recovery returns the stored step with zero additional sends.
2. Kill after the provider response and before transaction B: liability stays held unknown, no resend, attempt `held`.
3. Timeout with the original still running in the same Run: the Usage attempt state stops recovery from releasing or resending, and the late original commit is accepted.
4. Repository canary test (E1) with the production converter module, including key rotation and replay.
5. Claim check (E4) against the real `ObjectStorage` adapter, the lifecycle rule, and an outage (no reservation or send while decode fails).
6. A step input over the route budget ends `context_over_budget` with no send; a history-budget stop ends `history_budget` at a step boundary.
7. H-DUR-05 matrix: generation unknown with locally settled cleanup; settled-held incident; valid seal versus `failed_known`; publication ACK loss.
8. CAM-Q6 and seam C lock races in both orders; lock-timeout rollback.
9. Run binding: same Run idempotent; replacement, reset or standalone refused; wrong namespace or manifest refused before dispatch.
10. Start reconciliation: crash between commit and start, duplicate start, a blocked foundation never auto-admitted.
11. Scripted environment: production startup refuses the script; synthetic lanes only.
12. Pinned deployment rollout and CI replay of recorded histories against a new bundle.
13. Story and partial erasure: an open attempt is cancelled and deleted only after it closes, closed executions deleted, no history references the story's blobs, PostgreSQL erasure unaffected.
14. Late transaction B racing `recover-step` and `close-finance` in both orders: one booked charge; a conflicting second observation becomes a sticky incident, not a charge; `failed_known` only after `settled` or `released` with no open incident.
17. Effect id recorded at the first header or chunk on the pinned route (streaming and non-streaming), before the body is read; a crash afterwards is settled from the provider record by `reconcile_attempt`; a crash before the headers leaves the reservation held.
15. SIGTERM during a send drains to transaction B; a forced kill leaves `held`, and operator resolution reaches `failed_known` and a retry offer.
16. `held` attempts do not keep a pinned build alive.

## 13. Next milestone

Dependency-gated construction planning (W6 packets). The Usage lane-concurrency selection, with OD-W6-10, precedes multi-user funded activation.
