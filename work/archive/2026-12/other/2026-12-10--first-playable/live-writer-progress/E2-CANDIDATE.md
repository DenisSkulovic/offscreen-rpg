# LWP-D01 | Live Writer Progress: current candidate

**Standing:** current candidate, 2026-12-06, independently defended (review C, [record](../reviews/2026-12-06-independent-review.md)); ratified by the owner 2026-12-06 at `7aa286d42` (scope: design and canon promotion and construction planning). Source facts inspected at `main` `678d3a522`. Not commissioned or implemented. No source change, deployment or provider call is authorized by this file.

**Shared contracts (linked, not restated):** the [central convergence](../CONVERGENCE.md) owns lifecycle (§1), commands (§2), working revisions and the historical checkpoint (§3), the evidence records, capture points, data classes, storage and retention (§4), the POC spoiler deferral (§6), decisions (§8) and proof (§10). The developer inspection surface and its authority are in the [DWB candidate](../story-workbench/E2-CANDIDATE.md).

## 1. Outcome and boundary

While a real writer turn is outstanding, show honest, timely progress.

- A **player** sees safe coarse milestones, not the writer's private activity.
- A **developer** with inspection authority (DWB) sees admitted tools, outcomes and provisional text.
- A disconnected browser recovers durable progress. Previews are deliberately lossy.

Neither SSE nor an LLM stream authorizes anything, commits story state, settles usage or decides whether a retry is safe. The GET of committed owner state is authoritative. The terminal `submit_proposal` seal semantics and the Wave V safety gates are unchanged. This is not a general event bus, workflow engine or logging platform.

## 2. Truth and the three streams

| Stream                | Audience                   | Content                                                                                                                                                                                                                 | Identity and replay                                                                                                                                                                                                 |
| --------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Player progress**   | story reader               | safe current phase, then hints that prompt a refetch of the owner GET. Derived from public owner state: preparation, writing or research (only where disclosure is safe), awaiting publication, held, failed, completed | no private cursor. On connect it sends the current safe phase. No tool names or counts, private paths, raw text, provider cost, cursor gaps or worker errors. A separate DTO and endpoint, never a filtered dev DTO |
| **Dev timeline**      | designated developer (DWB) | durable `story_play_step` and `story_play_tool_effect` rows, replayed from the [CONVERGENCE §4.1](../CONVERGENCE.md#41-records-story-play) records                                                                      | SSE `id` and `Last-Event-ID` = `<attemptId>:<ordinal>`; `ordinal` is the per-attempt commit order, not a causal order across research children                                                                      |
| **Ephemeral preview** | designated developer       | provisional model text and provisional tool-proposal metadata                                                                                                                                                           | no SSE `id`; never advances the durable cursor; never replayed                                                                                                                                                      |

Truth routes are `GET /api/stories/:id` (player) and `GET /api/dev/stories/:id/workbench` (dev, DWB). The stream routes are `GET /api/stories/:id/events` and `GET /api/dev/stories/:id/events`, same-origin cookie auth with the existing owner/session-incarnation tag (redacted in logs, not a bearer grant). Credentials and actor ids are never accepted from query parameters, and there is no fallback to another endpoint when denied.

Preview rules:

- never used for execution, finalization or committed text;
- no raw reasoning and no partially assembled tool arguments in player events;
- the dev stream may show provisional proposal metadata, and partial input is never executed;
- final story content comes only from GET.

## 3. Transport

- **Nest `@Sse()` + browser `EventSource`.** It is ordinary one-way same-origin delivery with automatic reconnect and `Last-Event-ID`. `EventSource` cannot set custom headers, hence cookie auth.
- **Cross-process fanout: Redis Pub/Sub** on a **dedicated `duplicate()` subscriber connection**.
  - It overrides the cache client's 100 ms command timeout and 30 s socket timeout, which are unsuitable for a long-lived subscriber.
  - It uses a **dedicated ACL user** (environment-isolated publisher and subscriber).
  - Channels are `story:{id}:hint` (opaque dirty hints, no story content) and `story:{id}:dev` (dev previews and timeline hints).
  - **Publish-time authorization:** the preview sink is installed only when `OFFSCREEN_DEPLOYMENT=development-poc` and the story has a live designation ([DWB §4](../story-workbench/E2-CANDIDATE.md#4-authority-owner-direction-od-w6-3)). The publisher evaluates the designation-aware `canDisclose` per batch from a cache of at most 2 s, and publishes nothing when it is absent or its check fails. After a revocation, at most 2 s of preview text may still reach the development Redis channel; this window is accepted because it is non-production only, and read-time authorization still protects the browser. In production no preview text ever reaches Redis. Read-time authorization in the API still applies.
  - Existing cache credentials are not reused to carry private content. If ACL isolation is not proven, preview transport is disabled and reported unavailable.
- **Heartbeat:** 15 s. Traefik's idle timeout is 180 s and its write timeout 0.
- At-most-once delivery with no broker replay is acceptable because every durable fact is recovered from PostgreSQL by cursor.

## 4. Ordering and reconcile

Connection order: **subscribe → read an authorized snapshot → replay durable rows after the cursor → drain the coalesced dirty flag**. This closes the subscription startup race. The initial cursor is sent only after the authorized snapshot.

Reconcile (re-read the owner state or replay after the cursor) happens:

- on every connect and reconnect;
- on Redis subscriber reconnect, for all local streams;
- through a cheap `status_ordinal` check with each 15 s heartbeat.

There is **no 2 s per-connection reconcile**. Any number of hints coalesce into a single dirty bit.

Cursors:

- A malformed or foreign `Last-Event-ID` is treated like an unknown one, without leaking existence.
- An expired, future, mismatched or unavailable cursor resets the client to a fresh authoritative snapshot.
- Switching attempts resets rather than appends.
- On a gap, duplicate or stale attempt in the preview, the client clears the affected provisional part and marks the preview interrupted. A complete observed result may replace it if authorized.

## 5. Client fallback

Only when SSE is unavailable, the browser polls the owner GET every 2 s (foreground tab only, jittered, with backoff on failure), and only for **acknowledged admitted work**. A launch, Start, choice or retry that was not acknowledged gets exactly one status GET for the same operation and then an explicit "Check status" control. There is no automatic polling or SSE-triggered resend in that state. Polling needs no Redis and shows no preview. Load is 0.5 reads/s per viewer (20 viewers about 10 reads/s before backoff).

## 6. Limits

Initial values, to be validated by proof:

| Limit                      | Value                                                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Streams per user per story | 2 (a reconnect or second tab); the player UI opens one                                                               |
| Streams per API replica    | 20                                                                                                                   |
| Replay page                | 100 rows and 256 KiB, whichever first                                                                                |
| Queue per connection       | 64 events or 256 KiB; a slow client is closed or reset, with no unbounded RxJS buffer or per-subscriber queue        |
| Preview batch              | at most 5/s and 4 KiB each. The Models caps are preview caps: reaching them turns preview off, never generation (§8) |
| Heartbeat                  | 15 s                                                                                                                 |

No browser listener or broker failure may launch, retry, settle or cancel paid work.

## 7. Errors and reauthorization

- **Before headers:** 401 absent session, concealed 404 for a missing or out-of-scope resource, 403 only for a prohibited action on a known authorized resource, 503 authority unavailable, 429 cap.
- **After headers:** close on revocation, authority failure or owner/session mismatch, with no diagnostic payload on close. The client clears sensitive caches and rechecks its session.
- **Reauthorize** at each snapshot or detail read, **at least every 15 s** on an idle connection, and **before each sensitive batch**. Dev reads additionally need the DWB designation and audit (DWB). No claim of SQL-to-network atomicity: bytes already disclosed cannot be recalled, and private content is never queued for later disclosure without a check.

## 8. Models preview sink (amendment, owner: Models)

The single native stream consumer offers deltas to a **non-blocking, bounded local handoff**.

- A full buffer, broker failure or downstream loss drops the preview and marks it interrupted. It **never stops or retries generation**.
- Every preview stop condition in today's `execute-generation.ts` `emit()` (L349–413) becomes **preview off, generation continues**: the cumulative `maxPreviewCount`/`maxPreviewBytes` cap (`limit`, L370), `canDisclose` false (`denied`, L374, including a designation revoked mid-step), and `sink-stalled`/`sink-failed` (one statement at L411). Deadline and cleanup stops keep their current meaning, because they stop generation for reasons unrelated to preview.
- `emit()` returns `true` whenever generation may continue, including after preview has been switched off. It returns `false` only for deadline, caller abort or cleanup stops; the native consumer loop treats `false` as refusal and cancels the reader.
- Revocation or denial turns preview off; the funded step finishes and is paid as usual. This is deliberate: stopping a paid send because a viewer lost access would waste the expense and change the story outcome.
- `emit()` stops awaiting: it offers the chunk to the bounded handoff and returns. `canDisclose` is evaluated by the handoff's publisher, not on the native consumer path. The amendment therefore removes the stop paths at L370, L374 and L411. Publisher drain is excluded from `sinks`, from `cleanupUnconfirmed` (today set at L502 when a sink is still pending after `cleanupMs`) and from `terminal`: drain is bounded at 1 s and the remainder dropped, and `cleanupUnconfirmed` derives only from the generation's own `result.cleanup`. A slow publisher can therefore never quarantine or fail a funded step.
- `previewAttempted` stays sticky and keeps today's meaning (L657, L680): once a preview chunk has been **offered** to the handoff (the flag is set on offer, as today at L379), that step is not regenerated and a transient error is not retried, because a regenerated step could contradict text a developer saw. Setting it on offer is the simple, safe rule, even when the publisher later dropped or denied the chunk. This is a deliberate, development-only outcome difference: preview exists only in the development POC deployment (§3), so production behavior is never affected. It is stated in the workbench.
- A Models-owner-accepted test covers preview denied, capped, stalled and failed, each letting generation finish with an unchanged result, and asserts that `emit()` is O(1) and never awaits the publisher, and that a second stream reader still throws (single native consumer, LLM-PF-H01). The workbench labels `previewAttempted` as "preview offered", not delivered.
- No second native consumer, tee, SDK tool execution or SDK retries. `streamText` runs with `maxRetries: 0` under the exact admitted invocation.
- Today the proposal lane returns complete native results and exposes no sink, and its existing sink stall/failure/cap semantics stop the lane. The amendment needs Models owner acceptance and **exact-pin proof (AI SDK `7.0.183`) before any paid streaming is enabled**.
- Raw preview text appears in no OTel span, HTTP access log or Temporal history, and is discarded on exit.

## 9. Retention

Replay has **no window of its own**: the dev stream replays the story-lifetime evidence rows ([CONVERGENCE §4.3–4.4](../CONVERGENCE.md#43-data-classes-and-storage), OD-W6-5). The E1 figures (30/60-day replay metadata, 4,096 rows per attempt) are not a retention schedule and are not adopted. Only the per-connection and per-page limits of §6 remain, as transport sizing. The preview has no retained log. Expiry of the delivery buffer never implies that evidence is deleted.

## 10. Source facts

Read at `main` `e17001ae3` (E1 baseline, reconciled at `f310273bb`). Nothing here is a local execution.

| Owner        | Anchor                                                                      | Fact                                                                                                                                                                                                                                                       |
| ------------ | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agents       | `packages/ai/agents/src/turn/outcome.ts`, `ports.ts`, `run-turn.ts`         | The outcome recorder is in memory: it counts reserved steps and attempted tools. Step identity and the tool effect key already cross the ports. Reserved is not completed. Not a durable ordered trace, so the typed records of CONVERGENCE §4.1 supply it |
| Models       | `packages/ai/models/src/execution/execute-generation.ts`, `stream-guard.ts` | Single-step streaming exists with one native consumer, bounded preview handoff and cleanup. The proposal lane exposes no sink. Sink stall, cap and disclosure denial can stop the lane                                                                     |
| Models       | `packages/ai/models/package.json`                                           | AI SDK `7.0.183`, Temporal `1.24.0`                                                                                                                                                                                                                        |
| Usage        | `packages/commerce/usage/src/db/tables.ts`                                  | Admission, physical attempt and settlement own money and unknown outcomes. Quantities and allowance are never inferred from expense                                                                                                                        |
| Temporal     | `packages/ai/models/test/integration/agent-turn-durable.test.ts`            | A provider-free specimen. History is recovery authority, not a browser event feed                                                                                                                                                                          |
| Cache        | `packages/foundation/cache/src/client.ts`                                   | RESP2 Redis client with a bounded queue, no offline queue, a 100 ms command timeout and a 30 s socket timeout, reconnect. No pub/sub facility yet                                                                                                          |
| API / worker | `apps/api/src/modules/auth/auth.guard.ts`, `apps/worker/src/main.ts`        | A session guard that authenticates only, and a worker stub                                                                                                                                                                                                 |
| Edge         | Traefik                                                                     | Idle timeout 180 s, write timeout 0                                                                                                                                                                                                                        |

Each step's Run, physical attempt and effect identity come from the Usage and DUR records. A provider call id is correlation only, never effect identity. Research children and root attempts have distinct ordinals, and no wall-clock total order is claimed between children. A missing row is shown as not recorded, never invented. A replayed row whose body reads erased, corrupt or busy is shown as that gap; the row and its ordinal stay. A body that reads `busy` in a replay page is sent as a `busy` gap and can be fetched later through the authorized detail read; it never stalls the stream.

## 11. Rejected alternatives

| Mechanism                                           | Why not                                                                                                                                                                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WebSockets / a custom protocol                      | Bidirectional and custom-framed for one-way delivery. EventSource gives reconnect and `Last-Event-ID` natively                                                                                                      |
| Polling only                                        | Reliable but not smooth in-step preview, and load scales with viewers. Kept as the fallback                                                                                                                         |
| Native AI SDK UI message stream                     | Designed for the AI chat protocol, not the story contract; raw reasoning is not an authorized summary. Provides no durable cross-process replay or admission                                                        |
| PostgreSQL LISTEN/NOTIFY                            | Hints only: no replay, a listener startup race, a small payload visible to listeners. A second delivery mechanism beside Redis for little benefit. Preferred only if the owner narrows the live-preview requirement |
| Redis Streams                                       | A second durable retention and cursor system duplicating the owner facts                                                                                                                                            |
| Temporal Query                                      | Needs a serving worker, is not durable inspection across attempts and is not an in-Activity token feed. Workflow handles and History are never exposed to the browser                                               |
| A generic `story_play_attempt_observation` relation | Replaced by the typed step and effect records, which paid-result custody needs anyway (CONVERGENCE §4.1). A second step-result ledger or read-observation table adds nothing                                        |

## 12. Physical footprint (proposed, none exists)

```text
apps/api/src/modules/stories/events.controller.ts           NEW player stream (thin)
apps/api/src/modules/dev-stories/dev-events.controller.ts   NEW dev stream (thin)
packages/domain/story-play/src/progress/**                  NEW projections, hint publisher, reconcile
packages/foundation/cache/src/subscriber.ts                 NEW duplicate() subscriber with long-lived options
packages/web/story-play/src/live/**                         NEW EventSource hook and 2 s fallback
```

No generic debugger or event package, no new service, queue or database. Redis is already running; this design adds Pub/Sub use with a dedicated ACL user and a subscriber connection, and the dev preview only in the development POC deployment. The heartbeat's `status_ordinal` check and the 15 s reauthorization are one query per stream.

## 13. Proof (all NOT RUN, provider-free)

- Native pinned stream-part capture with one invocation and one consumer, and partial tool input cannot execute.
- A dropped subscriber or broker neither changes a paid step's outcome nor creates a dispatch, and the sink semantics are not silently weakened.
- Stream cap, cleanup and graceful unsubscribe on shutdown.
- Native PostgreSQL replay with two concurrent writers: a committed receipt is observed once, rollback is invisible, a same-key replay and post-seal receipt recovery work, a missing receipt while running is not reported as no effect, publication replay is not a second effect, a stale Run is rejected and unknown is never reported successful.
- Redis loss and restart, API restart, the subscription startup race and a missing hint.
- A bounded slow client, no cursor advancement by preview, reconnect gap and reset, 429 and the polling fallback.
- Browser two-user and two-tab tests: cross-tier data, a stale session, revoked membership or designation, a stale cursor and no cache leakage. Audit proof belongs to DWB.
- Proxy buffering and timeouts against the real host, when authorized.

## 14. Open gates

- Models owner acceptance of §8 and its exact-pin proof, before any paid streaming.
- Redis ACL isolation proof, or preview transport stays disabled.
- Counterpart agreement (DUR record placement, FSX player phase names and client reconciliation, AUTHZ cutoff, DWB designation). None is claimed.
- Measured volumes for any later limit (CONVERGENCE §4.4).
- The canonical `/api` route placement follows CONVERGENCE §11.

Provenance: [E1 draft](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/agent-streaming/E1-DRAFT.md) (maintained-mechanism comparison, source inventory, the E1 limits and proof plan).
