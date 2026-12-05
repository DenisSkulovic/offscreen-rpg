# CAM-D01 E1 | First playable: Stories and Story Play

**Standing:** author candidate, 2026-12-05, by the Wave V central owner (Claude Code), who now holds CAM-D01. Baseline `main` `f1c68148d`. Built on the [central convergence](../../committee/domain-wave-v/portfolio-convergence.md), the [ownership map](../game-domain-decomposition/OWNERSHIP-MAP.md), the [Stories/Story Play direction](STORIES-DIRECTION.md) and the guarantees in [E1-DRAFT checkpoint 02](E1-DRAFT.md#checkpoint-02--convergence-and-concrete-authority-contract-2026-12-05). The detailed reasoning (exact request codec, start relay, unknown-commit readback, lock cases) stays there and is reused, not repeated. **Not frozen, defended, ratified or commissioned.** No source, schema, migration or provider call.

## 1. What the player can do

One signed-in user, narrative-only, one built-in Storyteller.

1. **Create a story** from a Story Prompt of up to 24,000 UTF-16 units, kept exact, with an optional title and a choice of built-in Storyteller. They land on the story page right away; it shows *"The story is being written"* (an honest status, not fiction).
2. **Read the opening** when it is published: the passage paragraphs in full, then the offered options as one group.
3. **Choose an option.** The choice shows *"Received"* and the options disable at once. The next passage appears when it is published.
4. **Leave and come back.** Reloading or returning later shows the same state. Work that was already admitted keeps running without the browser open.
5. **Read history:** every earlier passage in order, together with the option that was chosen. Historical options are never clickable.
6. **See my stories:** a bounded list ordered by most recent publication.
7. **When a turn fails:** *"The storyteller couldn't finish this passage."* **Try again** reruns the same choice after confirmation and shows any extra cost (owner O2). While the outcome is still unknown, the page says so and offers nothing.

Story creative settings (canon-invention permission, initiative and the other [profile/settings controls](../../../../docs/product/storyteller/profiles-and-settings.md)) are fixed to one product default in E1. `story_configurations` adds typed columns when the settings editor arrives. Out of this E1: custom or shared profiles, profile switching, metadata editing, archive and finish, attachments, document browsing, recency and Home, sharing, co-op, prepared starts, forks, mechanics, streaming. These are the later horizons in the [user-story map](STORIES-DIRECTION.md#2-user-journey-and-product-requirements-map).

## 2. Central refinement: notes live in the story collection, not a Workspace

Convergence C6 placed the writer's retained notes in a long-lived per-story Workspace. This E1 **refines** that (and the convergence record is amended to match): **the writer's notes are private documents in the managed story collection.** Every publication commits passage and note changes as **one collection edition**, so:

- the exact notes at any historical checkpoint are reconstructable (needed for forks, and honest history);
- the first slice needs no Workspace, desk table or extra lifetime policy;
- C2 still holds: notes are story-owned content.

Workspace enters with the **tool-using writer (W2, §6)**, for drafts and scratch in a bounded task workspace. The desk's open-reference inventory remains a backlog evolution.

## 3. Packages

```text
packages/domain/stories/            @offscreen/stories
  src/index.ts                      curated server exports
  src/stories.ts                    create (SQL-only, called by Story Play), list, get, authorizeAndLock
  src/configuration.ts              immutable configuration revisions
  src/schemas.ts                    request/response validation (browser-safe subpath ./schemas)
  src/db/tables.ts                  stories, story_members, story_configurations
  test/
packages/domain/story-play/         @offscreen/story-play
  src/index.ts
  src/opening.ts                    startStory: create story + admit opening
  src/decisions.ts                  choose: admit a decision; tryAgain
  src/publication.ts                publish sealed proposal (one transaction)
  src/history.ts                    current + history projections
  src/request-codec.ts              exact canonical request text + digest (CAM checkpoint 02 §3)
  src/writer/                       W1 definition: instructions.md, output schema, context assembly, validation
  src/workflows/narrative-turn.workflow.ts   deterministic, ids only (no SQL/network imports)
  src/activities/narrative-turn.ts  the single mission Activity (C8)
  src/relay.ts                      bounded start reconciliation of admitted attempts
  src/db/tables.ts                  story_operations, story_attempts, story_publications
  test/
```

The API (`apps/api`) adds thin story routes, and the Worker (`apps/worker`) registers the workflow, activity and relay. Neither contains business logic. The web UI is a later `packages/web/story-play` + `packages/web/stories`, composed in `apps/web` routes. Rough size: 25–35 source, config and test files across both packages, excluding generated migrations and UI.

**Dependencies:**
- `story-play → stories, document-collections, storyteller (exact profile read), agents, FND generation seam, usage/entitlements (via FND)`.
- `stories → db, authn (user FK), storyteller (verify pin exists and is usable)`.

`stories` never imports `story-play`.

## 4. Data

Candidate DDL shape. Final names, types and indexes are settled at construction; the constraints shown are the point.

```sql
-- Stories
CREATE TABLE stories (
  id uuid PRIMARY KEY,
  title text,                                   -- nullable until set by user or opening
  current_configuration int NOT NULL,           -- scoped FK below (set in creation tx)
  created_at timestamptz NOT NULL DEFAULT now(),
  last_published_at timestamptz                 -- for "my stories" order; written only by Play's publication via Stories function
);
CREATE TABLE story_members (
  id uuid PRIMARY KEY,
  story_id uuid NOT NULL REFERENCES stories(id),
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (role IN ('owner','member')),
  can_play boolean NOT NULL,
  UNIQUE (story_id, user_id), UNIQUE (story_id, id)
);
CREATE TABLE story_configurations (
  story_id uuid NOT NULL REFERENCES stories(id),
  revision int NOT NULL CHECK (revision > 0),
  mode text NOT NULL CHECK (mode = 'narrative-v1'),
  profile_id uuid NOT NULL, profile_revision_id uuid NOT NULL,  -- exact Storyteller pin
  story_collection_id uuid NOT NULL,                             -- managed collection (C10)
  PRIMARY KEY (story_id, revision)
);

-- Story Play
CREATE TABLE story_operations (            -- one admitted opening or decision = one consumed slot
  id uuid PRIMARY KEY,
  story_id uuid NOT NULL, member_id uuid NOT NULL,   -- scoped FK (story_id, member_id)
  actor_user_id text NOT NULL, client_command_id uuid NOT NULL,
  base_sequence int NOT NULL,                        -- 0 = opening
  option_id text,                                    -- null for opening
  configuration_revision int NOT NULL,               -- captured
  request_text text NOT NULL, request_sha256 bytea NOT NULL,   -- exact canonical tuple (codec)
  result_publication_id uuid NOT NULL UNIQUE,        -- reserved at admission
  status text NOT NULL CHECK (status IN ('pending','published','failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (actor_user_id, client_command_id),
  UNIQUE (story_id, base_sequence)                   -- one admitted operation per boundary, forever
);
CREATE TABLE story_attempts (              -- one execution of an operation; Try again adds the next
  operation_id uuid NOT NULL REFERENCES story_operations(id),
  attempt int NOT NULL CHECK (attempt > 0),
  workflow_id text NOT NULL UNIQUE,                  -- derived from (operation, attempt)
  start_deadline timestamptz NOT NULL,
  run_id text,                                       -- bound once by the Activity
  status text NOT NULL CHECK (status IN ('admitted','running','sealed','failed','unknown')),
  failure_code text,
  sealed_proposal_ref text,                          -- immutable text ref of the validated proposal
  retry_client_command_id uuid,                      -- Try again command key (attempt > 1)
  PRIMARY KEY (operation_id, attempt)
);
CREATE TABLE story_publications (
  story_id uuid NOT NULL, sequence int NOT NULL CHECK (sequence > 0),
  id uuid NOT NULL UNIQUE,
  operation_id uuid NOT NULL UNIQUE, attempt int NOT NULL,     -- FK to story_attempts
  collection_edition int NOT NULL,                   -- exact edition holding passage + notes
  passage_document_id uuid NOT NULL,                 -- manuscript doc in that edition
  options jsonb NOT NULL,                            -- [{id, text}], NUL-free validated, 1..8
  addressed_member_id uuid NOT NULL,                 -- the sole member in E1
  committed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, sequence)
);
```

- **Current head** = highest `sequence` for the story, read under the story root lock. There is no mutable pointer.
- **Passage text exists once**, as the manuscript document in the collection edition (CAM §6). There is no second copy in SQL.
- **Options** are short, model-generated and validated NUL-free, so `jsonb` is fine. The user's prompt is not, which is why it uses the text codec.
- **Try again keeps the slot:** the operation stays unique per base, and only attempts multiply. There is at most one non-failed attempt per operation (enforced under the story lock, plus a partial unique index on `operation_id WHERE status <> 'failed'`).

## 5. Operations and transactions

All of these follow the [global lock order](../game-domain-decomposition/OWNERSHIP-MAP.md#transactions-and-lock-order). The verified `userId` always comes from AuthN, never from the request body. Foreign or missing stories return a concealed 404.

| Operation | Owner | Transaction |
| --- | --- | --- |
| `startStory(actor, {clientCommandId, prompt, title?, profile})` | Story Play | Replay check on `(actor, clientCommandId)` first: an exact match returns the prior receipt, and a mismatch conflicts. Otherwise: `stories.createInTransaction` (root, owner+player member, configuration r1 with the exact profile pin), `collections.createManagedCollection` (genesis edition 0), operation `base_sequence=0`, attempt 1 `admitted`. Commit, read back, return the receipt. A key collision rolls everything back and returns the winner. |
| `choose(actor, {clientCommandId, storyId, expectedPublicationId, optionId})` | Story Play | Replay check. `stories.authorizeAndLock(tx, actor, storyId, 'play')` → member. Verify the head equals `expectedPublicationId`, the option exists in it, the member is addressed, and no operation exists on that base. Insert the operation (captured config revision) and attempt 1. |
| `tryAgain(actor, {clientCommandId, operationId, acceptCost: true})` | Story Play | Replay check on the retry key. Lock the story, then verify: the operation is `failed`; the latest attempt is `failed` with Usage settled (FND); the actor is the addressed member; no newer publication exists. Insert attempt n+1 `admitted`. Cost visibility comes from ENT/Usage quotation via FND; no charge happens at admission. |
| `getStory(actor, storyId)` / `listHistory(...)` / `listMyStories(actor, cursor)` | Story Play / Stories | Read-only. Returns the current passage (read from the collection edition outside SQL, after an authorization check), the options, `canChoose`, and the latest attempt's projected status: *writing*, *failed (Try again)* or *unknown (please wait)*. **No GET writes, starts or generates.** |
| Start relay | Story Play | A native Temporal Schedule runs `reconcileStarts` every minute ([FND §4](../foundation-integration/FIRST-CONSUMER.md#4-durable-execution-c8--o2)): a bounded query over `admitted` attempts past their commit, oldest first, capped batch. For each: start Workflow `story-turn:<operation>:<attempt>` outside SQL with native duplicate refusal, until the attempt's deadline. Also called right after commit for latency. This is checkpoint 02 §5 unchanged. |
| `publish(sealed)` | Story Play | The single publication transaction (below). |

**Publication transaction** (called by the Activity after sealing):

1. Lock the story root, then the member and configuration.
2. Recheck: the operation is `pending`, the attempt is this one and `sealed` with the bound Run, the head still equals the base, and the actor's membership is current. The Storyteller pin needs no current-access check: an adopted revision stays usable by the story (C11).
3. `collections.commitManagedEdition(tx, manager, prepared)`: the manuscript document plus note changes, prepared as immutable text **outside** the transaction.
4. Insert the publication (`sequence = base + 1`); set the operation to `published`; call `stories.recordPublication(tx, storyId, at)`, which sets the title if it is null and `last_published_at`.
5. Commit. A lost acknowledgement is resolved by reading the publication by `operation_id` (checkpoint 02 readback), never by publishing again.

## 6. The writer

**W1: single structured step (this E1).** The model makes one call with no tools. Story Play assembles its context through the existing `assembleModelContext` / `runTurn` with `maxSteps: 1` and an object terminal:

- **Trusted instructions** (code-owned `writer/instructions.md`, versioned): how to write, how to treat the profile and the player's prompt (as *labeled data*), and the output contract.
- **Labeled data:**
  - the exact Story Prompt (opening only, or always: the prompt is the story's premise);
  - the profile's creative Markdown at the pinned revision;
  - the last N passages in full, plus every earlier passage's first paragraph as an outline;
  - all writer notes documents;
  - the chosen option text.

  All of it is bounded, and an over-limit request refuses: there is no silent truncation. Selecting what fits (N, outline) is a deterministic Story Play policy, sized with FND (§8).

**Output schema** (strict, validated twice: in the Activity, then semantically at publish):

```ts
type WriterOutput = {
  title?: string;                         // opening only; ≤ 120 UTF-16 units
  paragraphs: string[];                   // 1..40, nonblank, exact, no NUL
  options: { text: string }[];            // 1..8 distinct nonblank, ≤ 300 units each
  notes: (                                // writer-private continuity, whole-document replacement
    | { op: 'create'; name: string; markdown: string }
    | { op: 'replace'; noteId: string; markdown: string }
  )[];                                    // ≤ 8 changes; all notes of the story ≤ 32 KiB total (W1)
};
```

- Option IDs are assigned by the server when sealing, never by the model.
- Note names and IDs map to collection documents through a trusted mapping; the model never sees document UUIDs or paths.
- The manuscript document for each passage is created by the server, never the model.
- No game-state, mechanics, clock, payment or authority fields exist, so none can be proposed.
- The opening requires a nonempty `options`. A story "ending" is not part of E1.

**W2: tool-using writer (next evolution, same package).** This adds bounded tools: `list_documents`, `read_document_range`, and `edit_note`/`write_draft` against a bounded **task Workspace** (WSP-D01). Only exactly selected bytes are sealed. It also adds retrieval `search` once RET-D01 lands. It uses the same publication transaction. W2 waits for FND's effect-key and context-capacity work and for the WSP native specimen; it is not on the first-playable path.

## 7. Execution and failure (C8 + O2)

```text
attempt admitted ──relay──> Workflow story-turn:<op>:<n> ──> Activity runNarrativeTurn(ref)  [maximumAttempts: 1]
   Activity: bind Run once ─> load capture (SQL) ─> read sources (collection, profile) ─> FND generation seam
             ─> validate ─> prepare immutable texts ─> seal (attempt.sealed + proposal ref) ─> publish tx
   returns: ids + status only. No prompt, prose or notes in Workflow input, result, heartbeat or history.
```

| What happened | Attempt status | Player sees | Next |
| --- | --- | --- | --- |
| Published | `sealed` → operation `published` | New passage | — |
| Model refused, output invalid, or source access lost (known, no seal) | `failed` once Usage settles | Failed + **Try again** | Explicit retry → attempt n+1 |
| Activity lost mid-flight (worker death, timeout) | `unknown` | "Still resolving" | Readback: Usage operation, sealed ref. If a seal exists → publish it. If no seal and expense is settled → `failed`. If expense is unresolved → hold. Never regenerate automatically. |
| Sealed but publish acknowledgement lost | `sealed` | "Writing" | Readback by `operation_id`; publish once if absent under lock |
| Start never happened before the deadline | `failed` (known: no Run bound, no expense) | Failed + Try again | — |

Every failed attempt's actual expense stays charged: no refund is inferred. Try again needs a fresh ENT/Usage admission, so the retry is a new, visible, consented cost.

## 8. Counterpart contracts this E1 needs

| Counterpart | Needed function (illustrative names) | Status |
| --- | --- | --- |
| **LIB-D01** managed mode | `createManagedCollection(tx, manager, op)`; `prepareManagedEdition(db, tv, manager, base, changes)`; `commitManagedEdition(tx, manager, prepared, requiredSources)`; `readManagedDocument(db, manager, edition, docId)`; document `kind` metadata `manuscript` / `note` (the full managed classes come later with STR-08) | **Confirmed** in [LIB E1-MANAGED](../library/E1-MANAGED.md) |
| **STO-D01** | `resolveProfileForUse(actor, pin) → { markdown, name }` for platform-owned public built-ins; a custodial built-in publish exists before the first story | **Confirmed** in [STO E1-PROFILES](../storyteller/E1-PROFILES.md#3-built-ins-slice-first-playable) |
| **FND-D01** | Generation seam for one structured step, bound to definition and schema digests; ENT admission and Usage reservation/settlement per attempt; cost quote for Try again; context capacity for the 24k prompt + 8 KiB profile + passages + notes; option-C Activity defense | **Confirmed** in [FND FIRST-CONSUMER](../foundation-integration/FIRST-CONSUMER.md) (256 KiB context, envelope per attempt, Schedule-driven start reconciliation) |
| **Stories ↔ Story Play** | `createInTransaction`, `authorizeAndLock(tx, actor, storyId, action)`, `recordPublication(tx, …)`, `getConfiguration(tx, storyId, revision)` | Internal to CAM-D01; defined here |
| **AuthN** | Verified `userId`; `user.id` FK | Existing |

## 9. Proof cases (provider-free; NOT RUN)

| Case | Expected |
| --- | --- |
| 24,000-unit prompt with NUL, astral characters, CRLF; and max+1 | Exact roundtrip through codec, capture and context; max+1 refused before admission |
| Same `startStory` key twice in parallel | One story, one collection, one operation; the loser reads the winner's receipt |
| Two different options on one head in parallel | One operation; the other gets a conflict; an exact replay returns the receipt |
| Stale `expectedPublicationId` | Refused; nothing admitted |
| GET story, history and list during pending | No writes, no Workflow start, no model call |
| Publication rollback (fault injected after collection commit, before insert) | Neither the edition nor the publication is visible; head unchanged |
| Lost publish acknowledgement | Readback finds the publication; no second edition |
| Activity killed before seal / after seal | Before: `unknown` → `failed` after settlement, Try again offered. After: published exactly once |
| Try again while `unknown`, twice in parallel, by a foreign user | Refused / one attempt / concealed 404 |
| Try again then success | Same operation slot; the publication links attempt 2; history shows one passage |
| Workflow history inspection | No prompt, prose, notes or profile text sentinel present |
| Model output with extra fields, NUL, 0 or 9 options, model-supplied IDs | Validation failure → `failed`; nothing published |
| Writer notes across turns | Turn n+1 context contains the notes from edition n exactly; the edition at sequence k reproduces the notes as of k |
| Foreign story ID on every route | Concealed 404 |

Native PostgreSQL proof covers constraints, locks and readback, and the Temporal specimen covers the IDs-only history. Both run under a later assigned construction, together with the existing AuthN, OBJ/DOC, C01/H01/H02 and Usage gates.

## 10. Remaining decisions before freeze

- LIB confirms the managed API and `kind`-based projection (§8).
- Shape of the Try again cost display: an ENT/Usage quote, or "may cost one turn". Product detail for the web owner; it does not affect the backend contract.
- Independent review of this E1 together with the LIB-managed, STO-built-in and FND first-consumer candidates; then the owner's visual briefing.
