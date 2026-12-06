# DUR-D01 | Durable writer and funded execution: current candidate

**Standing:** current candidate, 2026-12-06, central Wave VI design coordinator. Basis `main` `678d3a522`.

- **Not** frozen, defended, ratified, commissioned or activated. No paid call, namespace or Worker activation.
- **Not ratifiable yet:** the Temporal content boundary and payload handling (§9) remain under investigation **DUR-INV-1**.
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
| `…/converter/extstore.js:21–22`; `data-converter.d.ts` | `externalStorage` is `@experimental`; default threshold 256 KiB; the retrieve context has no workflow identity | Native offload is not yet a stable dependency |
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
- **Lock handle:** every function takes a `FinanceLock` handle that only `lockFinance(tx)` can mint (a module-private class checked by `instanceof`). Nothing can run outside a finance-locked transaction.
- **Functions:** `lockActorAndPayer`, `checkCombinedAffordability`, `openOperation`, `reserveAttempt`, `observeAttempt`, `inspectOperation` and `publicationClearance`, each in its transaction-scoped form.
- **Importers:** a lint dependency rule allows only `@offscreen/story-play` to import the subpath.
- **Permits:** stay process-local inside the Models/Usage step path and are never returned, logged or placed in history.
- **Unchanged:** the standalone self-transacting operations keep their current behavior as thin wrappers.

This needs Usage owner review. It is the "trusted composition, not arbitrary caller callback" boundary the Usage design requires. **Finding (Medium):** the single global advisory lock serializes all financial work platform-wide. Measure contention before multi-tenant scale.

## 6. Start, reconciliation and Run binding

**Start:**
- SQL cannot commit atomically with a Temporal start. The committed attempt row (`start_state = pending`) is the start intent.
- After commit the API calls `client.workflow.start`:
  - with workflow id `story-play-attempt-<attemptId>`, which carries no narrative;
  - with no Workflow retry and duplicate rejection;
  - treating "already started" as success after verifying the existing execution against the database intent.
- A Temporal Schedule invokes the Story Play `reconcile` function every 60 s, batching at most 50 rows each of:
  - attempts that are pending for more than 30 s;
  - foundations with `opening_policy = continue`, no opening admission and no `opening_block`.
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

1. **Transaction A:** finance lock → Run and fence check → `reserveAttempt` (T1) for a physical-try key derived from the logical step. Then `authorizeDispatch` (T2) mints the one-use permit, which is consumed on the actual bytes by exactly one send outside SQL.
2. **Physical path (Models-owned):**
   - fixed endpoint, method and route;
   - SDK `maxRetries: 0`; no implicit downloads; `redirect: 'error'`;
   - strict provider allowlist with fallback disabled; zero data retention and data-collection deny;
   - bounded body, response, deadline and cancellation;
   - every unexpected redirect, retry, fallback, model, price or missing usage is refused.
   - These are pin behaviors to prove (C01, H01, H02).
3. **Transaction B:** finance lock → fence → `observeAttempt` with the final charge, **and** insert the normalized result and content into `story_play_step` / `story_play_content` (shared contracts §4) **in the same transaction**. Only then does the Activity return.
4. Known expense is recorded even when the output is invalid. Nothing is ever recorded as zero or as an invented generation id.

### 7.2 Failure windows

| Window | Behavior |
| --- | --- |
| Transaction B committed, Activity acknowledgement lost | `recover-step` reads the `story_play_step` row and returns it. No provider call |
| Provider answered, worker died before transaction B | The bytes are lost. The Usage physical attempt stays `dispatch_committed`/unknown with the reserved maximum **held**. It is never released as zero, and nothing is resent until Usage affirmatively resolves the attempt. The mission attempt becomes `held` |
| Activity timed out while the original still runs, in the same Run | Run identity alone cannot tell the two apart, so the step row carries a **fence epoch** claimed at T1. `recover-step` may only read and classify `unknown`. It cannot release liability or authorize a new physical try while a T2-permitted try is unsettled. A late original commit of transaction B is accepted, because it is the only send |
| T2 never committed (Usage proves `definitelyUnsent`, L05) | Fenced release of the reservation. A new physical try needs a new key under the remaining cap, deadline and authority |

### 7.3 Tool effects

- An `invoke-tool` Activity commits the working-provider receipt and the `story_play_tool_effect` row in one transaction.
- An unknown mutation is resolved by fenced owner readback (WVW-07 `resolveWorkingEffect`). A missing receipt while the attempt is running is **not** proof of non-execution.
- A refused mixed batch must be observable as `not_invoked`. This needs a small deterministic batch/control fact from the Agents core in the existing Activity result, which is an Agents review item.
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
| Known expense, result lost or rejected | record full expense; `failed_known` only after Usage closure, all effects resolved and the old owner permanently fenced | explicit retry only (shared contracts §2.3) |
| Seal exists, publication ACK lost | seal is the recovery candidate | publication readback or publication only; never regenerate |
| Cancelled, deadline or limit | sticky stop | settle old effects; no automatic retry |
| Turn complete with a valid seal | not yet published | clearance, then publication |

**Clearance and publication (CAM-Q6, seam C):**
1. `close-finance` closes the Usage operation to new effects.
2. `publish` takes the finance lock and runs `publicationClearance` over the exact operation: closed to new; no unresolved incident or hold; nothing pending, uncertain or conflicting; every physical outcome settled-compatible or `definitelyUnsent`; `pendingMicrousd = 0`. `disposition === 'settled'` alone never suffices.
3. Then the publication body (shared contracts §3.2). Publication makes no financial write.
4. A valid seal survives blocked finance.

**Retry (H-DUR-04):**
- **Financial task identity is the attempt:** `task_namespace = 'story-play'`, `task_id = attemptId`.
- Proposed text for `spending-and-entitlements.md`, which needs Usage review: *"A funded task is one explicitly consented creative execution attempt within an immutable business admission; Temporal retries, replays, steps, Runs and physical sends never create a task."*
- Within a task, no new envelope is ever created. Historical expense stays counted.

## 9. Temporal history content, versioning and run transfer (DUR-INV-1)

**Selected so far:**
- Content crosses the Activity boundary, so history carries private content. It is protected as follows:
  - an authenticated-encryption **PayloadCodec** (AES-256-GCM, key id and version, rotation with old keys kept for authorized replay) on Client and Worker;
  - a failure converter with `encodeCommonAttributes: true`;
  - **fixed, sanitized** `ApplicationFailure` types;
  - no content in failure type or cause, heartbeat details, memo, search attributes, workflow ids or logs;
  - no secrets or permits even in encrypted payloads.
- Decoding is internal only. There is no public codec server and no development role that implies raw history access; production raw history access is not authorized.

**Open, to resolve before ratification:**

| Question | Options and evidence needed |
| --- | --- |
| Payloads above the size threshold | (a) native `externalStorage` (experimental in 1.24.0; retrieve lacks workflow identity); (b) codec-level claim-check into object storage. Either needs delete and lifecycle in the object-storage abstraction, tied to namespace retention. Measure actual payload sizes first |
| History growth | The core resends the whole message window each step. Measure events and bytes for representative turns against the admitted history budget and server limits before choosing caps |
| Erasure of content in history | Content persists until namespace retention after close. Evaluate per-story data keys (key destruction on story erasure) against retention alone |
| Versioning | Compare native Worker Versioning (server compatibility and the TS 1.24.0 API) with `patched()`. Replay recorded histories before promotion; keep compatible workers until drained; no reset on deploy |
| Continue-as-new, reset, replacement Run (H-DUR-03) | Only through the **Usage-owned two-stage transfer**: the old exact Run freezes dispatch and records successor intent, checkpoint, counters, deadline and manifest; Usage transfers the binding only on authenticated server evidence of the exact successor; no overlap and no transfer over unresolved effects. Reset and terminate-restart need an authorized operator and a verified checkpoint, and never rewind a committed effect into regeneration. Until transfer is proven, reset, CAN and replacement stay denied for real operations. Attempts are bounded by admitted steps and the history budget, so the first activation does not need CAN to operate |

## 10. Funding and the scripted environment

- **Product path (D-3):** each user's own Usage account with verified `owner_user_id`. The payer is never inferred from story ownership. Supplier expense, customer money and product allowance remain distinct, and there are no invented credits.
- **Sponsored product allowance (owner direction OD-W6-6).** Canon keeps payments, future service credits and supplier expense separate, and places all money, allowance and settlement in Usage ([spending and entitlements](../../../../docs/technical/platform/spending-and-entitlements.md) L15, L27). With no credits implemented, and none to be invented, the allowance is defined as follows:
  - **Grant:** an operator command through the existing Usage admin path creates an immutable **account cap rule revision** on the user's own Usage account. It is a non-renewing lifetime cap in supplier-expense micro-USD, tagged `funding_source = sponsored` with the granting operator and a reason. Entitlements records `fundingMode: sponsored` for the account and interprets it as an admission predicate only. It holds no money.
  - **Enforcement:** unchanged T1. Every reservation must fit the sponsored account cap and the platform lifetime and daily caps together.
  - **Settlement:** actual supplier expense is settled against that account, exactly as for any operation. There are no customer-money, payment or billing entries, and no conversion into credits.
  - **Presentation:** "Sponsored usage: up to $X of model cost", with the remaining amount from Usage inspection. It is never called credits, balance or price.
  - **Exhaustion:** the account cap refuses new reservations. The player sees an honest funding refusal; for an opening, that is the `opening_block` recovery.
  - **Future:** real service credits or payments, when designed, become a different `funding_source` and rule. This allowance never silently converts into one.
- **Internal diagnostic budget:** a separate account (`internal-diagnostic:<environment>`) with its own lane and policy. It never debits a user's allowance.
- **Scripted transport (D-4):** a non-production setting `MODELS_TRANSPORT=scripted`, refused at startup in production, with `synthetic_only` lanes and synthetic accounts. Authentication, admission, Workflow, Activities, T1/T2, settlement and publication are all real. The script consumes the exact wire bytes after `consumePermit`. Nothing proven with the script carries over to live supplier behavior or creative quality.
- **First activation:** scripted environment only. Real provider calls need a separate owner permission.

## 11. Counterpart obligations

| Owner | Needed |
| --- | --- |
| Usage | composition subpath (§5); Run binding field; `publicationClearance`; attempt-granular task wording; two-stage transfer (§9); native lock-order and race proof |
| Entitlements | trusted current composition for sponsored funding; real account association |
| Models | exported production step adapter; scripted transport; preview sink (LWP); exact-pin wire proofs C01, H01, H02 |
| Agents | bounded batch/control fact for refused batches (§7.3); no other core change |
| FND | generic Worker host; FND-Q3/Q5; codec and key custody (§9) |
| DEL | research child within the same Run and envelope only (DEL-Q1) |
| WRK-D01 (Wave VII Worker hosting) | builds on this first Temporal host as its predecessor; DUR owns the Story Play composition and its pins, and WRK reuses its lifecycle, configuration and probes. No parallel implementation |
| Story Play (WVW-07/08) | attempt execution columns, step and effect records (shared contracts §4), publication predicates |

## 12. Proof (all NOT RUN)

1. ACK loss after transaction B: recovery returns the stored step with zero additional sends.
2. Kill after the provider response and before transaction B: liability stays held unknown, no resend, attempt `held`.
3. Timeout with the original still running in the same Run: the fence epoch stops recovery from releasing or resending, and the late original commit is accepted.
4. Raw-history canary grep for planted strings across Activity inputs, results, failure messages, causes and heartbeats: no plaintext.
5. Codec round trip across key rotation and replay; failure `type` and `cause.type` sanitized.
6. History event and byte count for a 10-step turn with 30 KiB messages, against the budget.
7. H-DUR-05 matrix: generation unknown with locally settled cleanup; settled-held incident; valid seal versus `failed_known`; publication ACK loss.
8. CAM-Q6 and seam C lock races in both orders; lock-timeout rollback.
9. Run binding: same Run idempotent; replacement, reset or standalone refused; wrong namespace or manifest refused before dispatch.
10. Start reconciliation: crash between commit and start, duplicate start, a blocked foundation never auto-admitted.
11. Scripted environment: production startup refuses the script; synthetic lanes only.
12. Replay of recorded histories after a code change (versioning choice).

## 13. Next milestone

Finish DUR-INV-1 (§9) with the measurements in proof 4–6 designed provider-free. Then get Usage and Agents counterpart reviews of §5 and §7.3. Then submit this candidate for independent review.
