# CAM-D01 E1 | First playable: Stories and Story Play

**Standing:** author candidate **revision 3** (review 02: N1, N2, N4, N5), 2026-12-05, by the Wave V central owner (Claude Code), who now holds CAM-D01. Revised after [independent review 01](../../committee/domain-wave-v/first-playable-review-01.md) (NOT DEFENDED: H1, M1–M8). Built on the [central convergence](../../committee/domain-wave-v/portfolio-convergence.md), the [ownership map](../game-domain-decomposition/OWNERSHIP-MAP.md), the [Stories/Story Play direction](STORIES-DIRECTION.md) and the guarantees in [E1-DRAFT checkpoint 02](E1-DRAFT.md#checkpoint-02--convergence-and-concrete-authority-contract-2026-12-05): the exact request codec, start-recovery reasoning and unknown-commit readback, all reused rather than repeated. **Not frozen, defended, ratified or commissioned.** No source, schema, migration or provider call.

## 1. What the player can do

One signed-in user, narrative-only, one built-in Storyteller.

1. **Create a story** from a Story Prompt of up to 24,000 UTF-16 units, kept exact, with an optional title and a choice of built-in Storyteller. They land on the story page at once; it shows *"The story is being written"* (an honest status, not fiction).
2. **Read the opening** when it is published: the passage paragraphs in full, then the offered options as one group.
3. **Choose an option.** It shows *"Received"* and the options disable at once.
4. **Leave and come back.** The same state returns. Admitted work continues without the browser open.
5. **Read history:** earlier passages in order, each with the option that was chosen. Historical options are never clickable.
6. **See my stories:** a bounded list, ordered by most recent publication.
7. **When a turn fails, the page explains why:**
   - *"The storyteller couldn't finish this passage."* **Try again** reruns the same choice after confirming a shown maximum cost (owner O2).
   - *"Not enough credits"*: Try again is offered only once eligible.
   - *"This Storyteller is no longer available"*: no retry; the story stays readable.
   - *"This story's prompt is too large for the Storyteller"*: no retry. Defensive only: creation already rejects such prompts (FND §3).
   - *Still resolving*: shown while the outcome is unknown, with nothing offered.

Story creative settings (canon-invention permission, initiative and the other [profile/settings controls](../../../../docs/product/storyteller/profiles-and-settings.md)) are fixed to one product default in E1. Out of this E1:
- custom or shared profiles, profile switching, a settings editor;
- metadata editing, archive or finish, attachments, document browsing, recency and Home;
- sharing, co-op, prepared starts, forks, mechanics, streaming.

These are the later horizons in the [user-story map](STORIES-DIRECTION.md#2-user-journey-and-product-requirements-map).

**Accepted E1 limitation (for the owner):** a story whose built-in Storyteller is withdrawn by the platform cannot continue until profile switching exists. The story stays fully readable.

## 2. Storage of story text (review M8)

Passage text and the writer's notes are **immutable Text Versioning revisions referenced from the publication row**. One passage revision and at most one notes revision are created per publication, outside SQL, and committed atomically by the publication insert. A historical checkpoint's notes are that row's own `notes_ref`, so exact history and later forks reconstruct exactly (C2, C6).

The **managed story collection leaves the first playable.** When a later evolution needs it (document browsing, reference attachments, forks), Document Collections can backfill document versions that point at **the same** text revisions: no text migrates. The [LIB managed slice](../library/E1-MANAGED.md) remains that later design.

## 3. Packages

```text
packages/domain/stories/            @offscreen/stories
  src/index.ts
  src/stories.ts                    createInTransaction, authorizeAndLock, list, get, recordPublication
  src/schemas.ts                    browser-safe subpath ./schemas
  src/db/tables.ts                  stories, story_members
  test/
packages/domain/story-play/         @offscreen/story-play
  src/index.ts
  src/opening.ts                    startStory
  src/decisions.ts                  choose, tryAgain
  src/attempts.ts                   attempt state machine + fenced transitions (§5)
  src/publication.ts                publish (one transaction)
  src/history.ts                    current + history projections
  src/request-codec.ts              exact canonical request text + digest (checkpoint 02 §3)
  src/writer/                       instructions.md, output schema, validateProposal, story packet assembly
  src/workflows/narrative-turn.workflow.ts   ids only; no SQL/network imports
  src/workflows/reconcile.workflow.ts
  src/activities/                   runNarrativeTurn, resolveAttempt, reconcile
  src/db/tables.ts                  story_operations, story_attempts, story_publications
  test/
```

The API adds thin routes, and the Worker registers workflows, activities and the Schedule. Neither contains business logic. Rough size: 22–30 files across both packages, excluding migrations and UI.

**Dependencies:** `story-play → stories, storyteller, text-versioning, agents, FND generation and Usage seams`; `stories → db, authn, storyteller`. Document Collections and Workspace are not dependencies in E1.

## 4. Data

```sql
-- Stories
CREATE TABLE stories (
  id uuid PRIMARY KEY,
  title text,                                    -- user-supplied, or the opening's title
  profile_id uuid NOT NULL, profile_revision_id uuid NOT NULL,  -- current Storyteller pin (switching later)
  created_at timestamptz NOT NULL DEFAULT now(),
  last_published_at timestamptz
);
CREATE TABLE story_members (                     -- explicit participation from day one (owner direction)
  id uuid PRIMARY KEY,
  story_id uuid NOT NULL REFERENCES stories(id),
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (role IN ('owner','member')),
  can_play boolean NOT NULL,
  UNIQUE (story_id, user_id), UNIQUE (story_id, id)
);

-- Story Play
CREATE TABLE story_operations (                  -- one admitted opening/decision = one consumed slot, forever
  id uuid PRIMARY KEY,
  story_id uuid NOT NULL, member_id uuid NOT NULL,          -- scoped FK
  actor_user_id text NOT NULL, client_command_id uuid NOT NULL,
  base_sequence int NOT NULL,                                -- 0 = opening
  option_id text,                                            -- null for opening
  profile_revision_id uuid NOT NULL,                         -- captured pin
  request_text text NOT NULL, request_sha256 bytea NOT NULL, -- exact canonical tuple (codec)
  status text NOT NULL CHECK (status IN ('pending','published')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (actor_user_id, client_command_id),
  UNIQUE (story_id, base_sequence)
);
CREATE TABLE story_attempts (
  operation_id uuid NOT NULL REFERENCES story_operations(id),
  attempt int NOT NULL CHECK (attempt > 0),
  status text NOT NULL CHECK (status IN ('admitted','running','sealed','published','unknown','failed')),
  failure_code text CHECK (failure_code IN ('generation_failed','output_invalid','publish_rejected',
                           'start_expired','insufficient_funds','profile_unavailable','context_too_large','abandoned')),
  start_deadline timestamptz NOT NULL,                       -- admission + 15 min
  workflow_id text NOT NULL UNIQUE,                          -- story-turn:<operation>:<attempt>
  run_id text,                                               -- bound once at admitted → running
  running_since timestamptz,
  sealed_proposal_ref text,                                  -- immutable text ref of the validated proposal
  accepted_max_credits numeric, price_revision text,         -- O2 consent (attempt > 1)
  retry_client_command_id uuid UNIQUE, retry_request_sha256 bytea,
  PRIMARY KEY (operation_id, attempt),
  CHECK ((status = 'failed') = (failure_code IS NOT NULL))
);
CREATE UNIQUE INDEX ON story_attempts (operation_id) WHERE status <> 'failed';   -- at most one live or successful attempt
CREATE TABLE story_publications (
  story_id uuid NOT NULL, sequence int NOT NULL CHECK (sequence > 0),
  id uuid NOT NULL UNIQUE,
  operation_id uuid NOT NULL UNIQUE, attempt int NOT NULL,   -- FK story_attempts
  passage_ref text NOT NULL,                                 -- TextRevisionRef of the exact passage
  notes_ref text,                                            -- notes as of this checkpoint (null = none yet)
  outline text NOT NULL,                                     -- ≤ 1 KiB summary line for later context (L1)
  options jsonb NOT NULL,                                    -- [{id, text}], validated NUL-free, 1..8
  addressed_member_id uuid NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, sequence)
);
```

- **Current head** is the highest `sequence`. The only mutable fields are `stories.title`, `stories.last_published_at`, the operation status and the attempt status, each changed under the story lock.
- **Notes carry forward:** a publication whose proposal does not change notes copies the previous `notes_ref`.
- The **operation** is a consumed slot: it is `pending` until published, and failure is a property of attempts (review M1).

## 5. Attempt state machine and fencing (review H1, M2, M5)

```text
admitted ──bind Run (deadline ok)──> running ──seal (CAS)──> sealed ──publish tx──> published
   │                                   │                       │
   └─ deadline passed, no Run ─> failed(start_expired)         └─ publish rejects ─> failed(publish_rejected)
                                       │
                 recovery fence (Activity lost or timed out) ─> unknown ──Usage settled──> failed(abandoned | …)
                 known failure inside the Activity (Usage settled first) ───────────────> failed(code)
```

**Fence rule:** every effect re-checks `status = 'running' AND run_id = <own Run>` in the same transaction as the effect:
- the Run bind (story lock);
- T0 and T2 (Usage's finance-first transaction, which locks finance, then runs Story Play's SQL-only `checkAttemptLive`, reading the attempt row **`FOR SHARE`**, so a fence waits for T0 or T2 to commit; review 02 N1);
- seal (story lock + compare-and-set);
- the Activity's own `running → failed(code)` write (story lock + compare-and-set on `running` and own Run; review 02 N5).

The **fence transaction** takes only the story lock and the attempt row (`UPDATE … SET status='unknown' WHERE status='running'`). It never touches Usage tables, so no lock cycle with finance-first transactions is possible.

Recovery **first** moves `running → unknown` under the story lock. From then on, a slow, not dead, Activity cannot open T0, get T2 authorized or seal. If its T2 committed before the fence, Usage settles that spend; its result is discarded because sealing refuses. Because the liveness check holds a share lock until T0/T2 commit, Usage readback after the fence is conclusive: no envelope means none can appear. A T2 committed but still in flight stays *unresolved* in Usage, so the attempt stays `unknown` and Try again cannot overlap it.

| Transition | Who | Condition |
| --- | --- | --- |
| `admitted → running` | `runNarrativeTurn`, first statement | Story lock, `now() < start_deadline`, no Run bound |
| `admitted → failed(start_expired)` | reconcile | Deadline passed, no Run bound |
| `running → sealed` | Activity | Fence, validated proposal persisted |
| `sealed → published` (+ operation `published`) | publication transaction | §6 |
| `sealed → failed(publish_rejected)` | publication transaction | Fails authority or the head check. Content validation is the same `validateProposal` as at seal, so content never fails here |
| `running → failed(code)` | Activity, known failure | Usage envelope settled first (known no-send or settled charge) |
| `running → unknown` | `resolveAttempt` (Workflow catch path) **or** reconcile (Run closed per Temporal describe, or `running_since` older than `TURN_ACTIVITY_TIMEOUT` + 2 min) | Story lock |
| `unknown → failed(abandoned)` | `resolveAttempt` / reconcile | Usage readback settled (an `unknown` attempt can never hold a seal, because seal is a compare-and-set on `running`) |
| `sealed → published` after the Activity died before publishing | `resolveAttempt` / reconcile scan of `sealed` attempts older than 1 min (review 02 N2) | The same idempotent `publish(attempt)`: checks `sealed`, head and authority. It does not require its own Run |
| `unknown` stays | — | Usage unresolved; operator path via existing Usage recovery |

**`tryAgain`** reads only attempt state: the latest attempt is `failed` with a retryable code (`generation_failed`, `output_invalid`, `publish_rejected`, `abandoned`, `start_expired`, or `insufficient_funds` once eligible again). It never reads Usage tables under the story lock (lock rule 1, AUTHZ-M02). `profile_unavailable` and `context_too_large` are never retryable (FND §3).

## 6. Operations

All of these follow the [global lock order](../game-domain-decomposition/OWNERSHIP-MAP.md#transactions-and-lock-order). The verified `userId` comes from AuthN, never the body. Foreign or missing stories return a concealed 404. **No GET writes, starts or generates.**

| Operation | Transaction |
| --- | --- |
| `startStory(actor, {clientCommandId, prompt, title?, profileRevisionId})` | Replay check on the key first: an exact match returns the receipt; a mismatch conflicts. Before any insert, run [`checkWriterContext`](../foundation-integration/FIRST-CONSUMER.md#3-context-capacity-for-w1-closing-sto-f01); failure is a validation error and creates nothing. `storyteller.checkProfileUsable` → `stories.createInTransaction` (root + owner/player member) → operation `base 0` + attempt 1 `admitted`. A key collision rolls back and returns the winner |
| `choose(actor, {clientCommandId, storyId, expectedPublicationId, optionId})` | Replay check. `stories.authorizeAndLock(tx, actor, storyId, 'play')`. Verify: the head equals `expectedPublicationId`, the option exists, the member is addressed, and no operation exists on that base. Insert the operation (capturing the current profile pin) + attempt 1 |
| `tryAgain(actor, {clientCommandId, operationId, acceptedMaxCredits, priceRevision})` | Replay on `retry_client_command_id` + digest. Story lock; check the addressed member and the §5 retry rule; insert attempt n+1 `admitted` with the consented maximum (review M4) |
| `getStory` / `listHistory` / `listMyStories` | Read-only projections. Passage text is read from Text Versioning outside SQL, after the scoped check |
| Reconciliation | Native Temporal Schedule, every minute, overlap SKIP, catch-up one interval. A bounded batch: start turn Workflows for `admitted` attempts (duplicate refusal); fence stale `running` attempts; resolve `unknown` attempts; **publish stale `sealed` attempts**; expire deadlines. Every non-terminal state (`admitted`, `running`, `sealed`, `unknown`) therefore has a driver |
| `publish(attempt)` | Called by the Activity, `resolveAttempt` or reconcile (idempotent). Lock the story → recheck: attempt `sealed`; operation `pending`; head = base; member current. The profile pin needs no recheck (C11, built-ins). Insert the publication (`sequence = base + 1`) with refs prepared earlier outside SQL; set attempt and operation `published`; `stories.recordPublication`. A lost acknowledgement → readback by `operation_id`; never publish twice |

## 7. The writer (W1: single structured step)

Story Play assembles one **story packet** and runs `runTurn` with one step and an object terminal. The exact mapping onto Agents is in [FND §3](../foundation-integration/FIRST-CONSUMER.md#3-context-capacity-for-w1-closing-sto-f01):
- trusted instructions: code-owned `writer/instructions.md`;
- labeled data: the Story Prompt (**always**), the pinned profile Markdown, the current notes, the newest passages in full, and older passages' `outline` lines, oldest first;
- the chosen option.

```ts
type WriterOutput = {
  title?: string;                  // opening only; ≤ 120 UTF-16 units
  paragraphs: string[];            // 1..40; each ≤ 4,000 UTF-16 units; total ≤ 24,000; nonblank; no control chars except \n
  options: { text: string }[];     // 1..8 distinct, nonblank, ≤ 300 units each, no control characters
  outline: string;                 // ≤ 300 units; one-line summary of this passage for future context
  notes?: string;                  // full replacement of the private notes; ≤ 16 KiB UTF-8; no control chars except \n \t; must pass checkWriterContext (FND §3)
};
```

- `validateProposal` is **one** function, run before seal. Publication adds only authority and head checks (review M2).
- The server assigns option IDs. No authority, state, clock or payment fields exist.
- Notes are one private Markdown document per story, replaced whole. That is enough for W1. **W2** (the tool-using writer with a task Workspace, multi-document notes and retrieval) is a later evolution with its own design.

## 8. Failure handling and privacy

- **Codes only (review M6):** Activities throw only `ApplicationFailure` with a closed code and no message text, cause chain, model output or stack-derived detail. Workflow inputs, results, heartbeats and failures carry IDs and codes only.
- **Expense:** every failed attempt's actual incurred expense stays settled; no refund is inferred. Try again opens a new envelope bounded by the consented maximum.

## 9. Counterpart contracts

| Counterpart | Needed | Status |
| --- | --- | --- |
| **STO-D01** | `checkProfileUsable(tx, actor, pin)` at story creation; `resolveProfileForUse(db, tv, story-authorized pin)`; custodial built-in publish | Confirmed in [E1-PROFILES §3](../storyteller/E1-PROFILES.md#3-built-ins-slice-first-playable) |
| **FND-D01** | Generation seam; per-attempt Usage envelope with `checkAttemptLive` in T0/T2; consented maximum; context packet; Schedule | Confirmed in [FIRST-CONSUMER](../foundation-integration/FIRST-CONSUMER.md) |
| **Agents** (required change) | Trusted writer context ceiling, `finalOutputTokens`, no wrap-up instruction for single-step definitions | Listed in FND §5 as required |
| Text Versioning, AuthN | Existing `create`/`read`; verified `userId` and `user.id` FK | Existing |
| LIB-D01, WSP-D01 | Not needed in E1 | — |

## 10. Proof cases (provider-free; NOT RUN)

| Case | Expected |
| --- | --- |
| 24,000-unit prompt with NUL, astral characters, CRLF; and max+1 | Exact roundtrip; max+1 refused before admission |
| Parallel identical `startStory` keys | One story, one operation; the loser reads the winner's receipt |
| Two options on one head in parallel; stale `expectedPublicationId` | One operation; the other conflicts; the stale one is refused |
| **Slow attempt fenced:** bind the Run, pause before T0; reconcile marks `unknown`; resume | T0 refuses; settles to `failed(abandoned)`; Try again → attempt 2. Attempt 1 can never seal or publish |
| **Fence after T2:** pause after T2 before seal; fence; resume | The spend settles, the seal refuses, failed; exactly one publication ever |
| **Fence during T0:** hold T0 open after `checkAttemptLive`; run the fence | The fence waits; readback sees the envelope; `unknown` until settled; attempt 2 cannot overlap |
| **Sealed, then worker dies** | Reconcile publishes once; a second reconcile is a no-op |
| Run closed after a timeout with no catch path (worker killed) | Reconcile detects it → `unknown` → resolved |
| Proposal fails at publish (head changed is impossible; inject an authority loss) | `failed(publish_rejected)`, retryable |
| Try again: twice in parallel; while `unknown`; foreign user; replay with the same key and different consent | One attempt / refused / 404 / conflict |
| T0 sized above the consented maximum | T0 refuses; `failed(generation_failed)`; nothing spent |
| GET during pending | No writes, starts or model calls |
| Publication rollback injected after the insert | No publication; head unchanged; text refs unreachable but harmless |
| History sentinel scan over success, validation failure, timeout and lost-Activity paths | No prompt, profile, passage, notes or proposal text |
| Notes at sequence k | Equal to `notes_ref` of publication k, exactly |
