# Wave VI | Central design convergence

**Standing:** central design coordination by Claude Code (Opus 5.5) under the owner assignment of 2026-12-06 ("Wave VI central design convergence, evolution and finalization"). Inspected `main` `5b257e62dbfbb9e1b899db9092f4d987c9b7439e`, `implementation/domain-wave-v` `c9e0bc0df71cce6b5261b14e18e390c5e55e1154`; WVW-04 builder worktree `change/wvw-04-stories` at `b14689a70` **plus its uncommitted delta observed read-only on 2026-12-06** (21 files; the builder session is active and was not touched). This record is the authoritative convergence table for FSX-D01, SCP-D01, DUR-D01, LWP-D01, DWB-D01 and PLIB-D01. Everything here is a **proposed** design or packet amendment unless a row cites owner approval. Nothing is ratified, commissioned or run by this record.

## 1. CF-2 | Stories creation and launch identity (construction-facing, WVW-04)

### 1.1 What the builder already has (accepted as the basis)

Observed in the builder tree (committed `b14689a70` + uncommitted delta), matching the ChatGPT construction clarification:

| Property | Source | Disposition |
| --- | --- | --- |
| Transaction-composable creation `createStoryInTransaction(tx, actor, input)`; `createStory(db, …)` is a thin wrapper | `src/stories/create-story.ts` | Keep; signature amended in §1.3 |
| Every refusal after a provisional write **throws** `StoryCreationRefused`; the wrapper converts it to a value | `create-story.ts`, `results.ts` | Keep (a caller-owned transaction cannot commit a partial story) |
| Receipt PK `(actor_user_id, action, key)`; canonical intent TEXT compared exactly, SHA-256 digest as fast path only | `src/db/tables.ts`, `receipts.ts`, `identity.ts` | Keep |
| Stable resource identities: `storyId = derive(label, actor, key)`, managed-collection operation id under its own label | `identity.ts` | Keep |
| Lossless premise: `story_configuration.direction` stores `JSON.stringify(direction)` in TEXT (NUL and every scalar round-trip; lone surrogates rejected); readers use `decodeDirection` | `write-configuration.ts`, `capture.ts`, `schemas.ts` | Keep. This is the CAM E1-DRAFT §193 selected encoding (escaped JSON text, not raw TEXT or `jsonb`, which rejects `\u0000`) |
| No nested or independently committed transaction; LIB `createManagedCollection(tx)` and STO `requireSelectableProfileInTransaction(tx)` are tx-scoped | `create-story.ts` | Keep |

### 1.2 Findings against the builder tree

| ID | Severity | Finding | Evidence | Required correction |
| --- | --- | --- | --- | --- |
| CF2-F1 | **High** (contradicts accepted product contract) | The premise bound is **4,000** UTF-16 units. The accepted contract is the verbatim **24,000** UTF-16-unit Story Prompt. No WVW packet names 4,000. | `schemas.ts` `STORY_LIMITS.directionUnits: 4000`; `tables.ts` `MAX_DIRECTION_UNITS = 4000`. Contract: `docs/product/experience/entry-and-onboarding.md:57`; CAM E1-STORIES-PLAY §1, §2 ("full supported 24,000 UTF-16-unit prompt"); CAM E1-DRAFT; FSX E1 §3 | `directionUnits = 24000`; `MAX_ENCODED_DIRECTION_CHARS = 24000 × 6 + 2 = 144002`; message text. Downstream context packing of the full premise stays the FND/STO gate (CAM E1 §106); it is not a reason to lower storage or admission. |
| CF2-F2 | **High for composition** (correct standalone) | Concurrent same-key requests serialize on the **managed-collection unique key**, and the loser then **returns** `{created, replayed:true}`. Standalone that is correct. In the future finance-first launch T0 (Usage reservation **before** Stories writes, CAM E1 §54/§165), the loser would first wait on the payer's finance lock, then reserve again (or be refused for insufficient funds instead of replaying), and a returned replay would let the caller commit a duplicate reservation. | `create-story.ts` steps 1–2 (`replayCreate` read, then `createManagedCollection` as the serialization point) | Claim the receipt **first**, before finance and before any owner write (§1.3). |
| CF2-F3 | Low | On a receipt hit, the intent is compared **before** current authority, so a removed member learns `operation-conflict` rather than `not-available`. Only the actor's own key is disclosed, but the contract is "current authority before receipt disclosure". | `replayCreate` | Check story root + member (share) first; absent → `not-available`; then compare intent. |
| CF2-F4 | Medium | No exported read for launch-status recovery by the same identity. | `index.ts` | Export `readStoryCreation` (§1.3). |

### 1.3 Proposed Stories owner interface (amendment WVW-04 R4, for the construction coordinator)

> **Superseded by §16 C5 (R1, 2026-12-06):** the claim-then-complete export is withdrawn; see the lock-then-read composition.

All functions are SQL-only, transaction-scoped and open no transaction of their own, except the standalone wrapper.

```ts
// packages/domain/stories/src/stories/create-story.ts (exported from the package root)

/** Opaque proof that this transaction holds the (actor, 'create-story', key) receipt claim. */
export interface StoryCreationClaim { readonly storyId: string; /* branded; carries the parsed input */ }

export type ClaimStoryCreationResult =
  | { kind: 'claimed'; claim: StoryCreationClaim }
  | { kind: 'created'; storyId: string; configurationRevision: number; replayed: true }
  | NotAvailable | OperationConflict | InvalidInput;

/**
 * FIRST statement of any creating transaction. Inserts the receipt row
 * (story_id and result_configuration_revision NULL) ON CONFLICT DO NOTHING.
 * Conflict: re-read the committed receipt (READ COMMITTED: the insert waited for the
 * winner), check current authority (story root, member; share), then compare the exact
 * intent. Returns replay / conflict / not-available WITHOUT any write.
 * `boundIntent` is an optional caller-owned canonical JSON object (e.g. the Story Play
 * launch fields: openingPolicy, quote, consent). Stories stores it inside the receipt
 * intent for exact equality only and never interprets it. No second launch ledger.
 */
export function claimStoryCreation(tx: Tx, actor: Actor, input: unknown,
  boundIntent?: Readonly<Record<string, unknown>>): Promise<ClaimStoryCreationResult>;

/**
 * Completes a claimed creation: managed collection (LIB) → story root → owner member →
 * profile selection (STO) → references (LIB adoption, sorted roots) → configuration 1 →
 * UPDATE receipt result WHERE pk AND story_id IS NULL (exactly one row).
 * THROWS StoryCreationRefused on every refusal (all after a write).
 */
export function createStoryInTransaction(tx: Tx, actor: Actor, claim: StoryCreationClaim)
  : Promise<{ kind: 'created'; storyId: string; configurationRevision: 1; replayed: false }>;

/** Standalone: db.transaction(claim → createStoryInTransaction); converts StoryCreationRefused. */
export function createStory(db: Db, actor: Actor, input: unknown): Promise<CreateStoryResult>;

/** Launch status recovery by the same identity: authority first, identical not-available for missing/foreign. */
export function readStoryCreation(tx: Tx, actor: Actor, key: string)
  : Promise<{ kind: 'created'; storyId: string; configurationRevision: number } | NotAvailable>;
```

**Receipt result.** `story_id` + `result_configuration_revision`. Stories never references Story Play; the launch's initialization admission is found by Story Play through its own unique business slot on `story_id` (§2). A committed claim with a NULL result is impossible through the exported functions (the claim is only obtainable inside the transaction that must complete or throw); the native suite asserts it after every refusal path.

### 1.4 Joint launch T0 (future; Story Play owner, step 5 / WVW-07 composition)

```text
launchStory(tx, actor, launch):                      -- one native db.transaction, READ COMMITTED
 1  Stories.claimStoryCreation(tx, actor, storyInput, boundIntent)   -- replay/conflict/not-available → return, nothing touched
 2  Usage: finance lock + quote/consent check + initialization reservation   -- refusal → throw → whole tx rolls back (claim discarded)
 3  Stories.createStoryInTransaction(tx, actor, claim)  -- LIB managed collection, story root, member, profile roots, collection roots
 4  Story Play: initialization admission (unique slot) + attempt + financial association
 commit → 202 only after commit acknowledgement or exact primary readback
```

- **Lock-order argument.** The claim is a unique-index insert on a key that only an identical `(actor, 'create-story', key)` transaction contends for, and every launch takes it as its first statement while holding nothing. A waiter therefore holds no finance or root lock, so placing the claim before finance cannot form a cycle with the ratified order finance → story root → member/config → profile roots → collection roots → Play rows (CAM E1 §54). No root-to-finance upgrade; no nested commit.
- **Replay before fresh checks.** A committed same-key launch is answered at step 1, before quote expiry, price, profile selectability or adoptability are re-evaluated.
- **Provider-free path (WVW-07 until step 5)** is steps 1, 3, 4: database uniqueness alone guarantees one story.
- **Recovery.** `GET /api/stories/launches/:launchId` → `readStoryCreation` → Story Play admission by story; never resubmission. Same-key transport duplicates replay the original receipt.

### 1.5 Discriminating proof to add to WVW-04 T03 (native, NOT RUN)

1. Two connections, same key, same intent: one story/collection/member/configuration; the second blocks on the receipt key and returns `replayed:true`.
2. Same key, different intent, concurrent: one `created`, one `operation-conflict`; no second collection.
3. Refusal after each write (`copy-first` profile, non-adoptable reference): no row in any of the five Stories tables nor `document_collection`.
4. In-package composed test: claim → fixture "finance" write → `createStoryInTransaction` → throw → nothing committed; claim → replay path performs no write.
5. 24,000-unit premise with NUL, non-BMP, CRLF, literal `\u0000` text: exact round-trip through `readCaptureForAdmission`; 24,001 units and lone surrogates refused.
6. Removed member, same key with a different intent → `not-available`.
7. After all paths, `count(*) where story_id is null` on `story_receipt` = 0.

**Release implication.** F1 is a correction to accepted intent, not a scope change. F2–F4 are an interface amendment that is cheapest now (the package is in construction and not joined). If the construction coordinator prefers to join WVW-04 first, F2–F4 move to a successor amendment before WVW-07 composes the launch; F1 must not join as 4,000.

### 1.6 Construction coordinator response (2026-12-06)

The WVW-04 construction coordinator verified and **applied F1** (24,000 units, encoded CHECK 144,002, native boundary 24,000/24,001 including all-NUL) and **F3** (authority before intent comparison). **F2 and F4 are not applied**: they change creation-transaction semantics beyond the owner's construction clarification and need owner approval or a successor commission. They are carried as owner decision **OD-W6-1** (§12). Until resolved, the future launch composer must not place any finance write before `createStoryInTransaction`'s serialization point, and WVW-04 joins with the standalone-correct path.

## 2. CF-1 | Initialization, opening and continuation (WVW-07/08/09)

**Basis:** owner direction D-1, D-1b, D-7 (DUR README, 2026-12-05) and the converged FSX §3 / DUR E1-CONVERGENCE §1 / SCP §11.3 offer. Source fact (packet extraction 2026-12-06): none of genesis, foundation, opening, playable ordinal, kind or provenance exists in WVW-07/08/09; every item below is an **addition** to planned packets.

### 2.1 Sequence model

```text
genesis (no row) base 0
  ├─ generated:  initialization admission (base 0) → attempt(s) → foundation publication seq 1 (kind=foundation, not playable)
  │                opening admission (base 1)        → attempt(s) → passage publication seq 2 (kind=passage, passage_ordinal 1)
  │                continuation admission (base 2)   → …          → passage seq 3 (ordinal 2) …
  └─ authored:   prepared-opening admission (base 0), NO attempt → passage publication seq 1 (kind=passage, ordinal 1, provenance=authored)
```

- `publication.sequence = admission.base_sequence + 1`; `UNIQUE(story_id, sequence)`; `UNIQUE(admission_id)`. One permanent slot per base: `UNIQUE(story_id, base_sequence)` on admission (unchanged).
- **Passage ordinal** is a separate column, `NULL` iff `kind = foundation`, `UNIQUE(story_id, passage_ordinal)`. Readers, Journal and "first scene" use the ordinal; nothing hardcodes sequence 1 or 2.
- The current playable head is the latest `kind = passage` publication. A foundation is never an offered decision.

### 2.2 Admission (WVW-07 T01 amendment)

| Column | Rule |
| --- | --- |
| `purpose` | `initialization \| opening \| continuation \| prepared-opening` |
| `base_sequence` | CHECK `purpose in ('initialization','prepared-opening') = (base_sequence = 0)` |
| `opening_policy` | `continue \| hold`; non-null iff `purpose = initialization`. `hold` requires the dev designation (§8.4) at launch |
| `opening_block` | `NULL \| funding_unavailable \| consent_expired`, initialization only: the durable, truthful "foundation ready, opening not admitted" state (DUR E1-CONVERGENCE §2.1 step 3) |
| `chosen_option_ordinal` | non-null iff `continuation`: the exact offered intention of the base publication |
| `actor_user_id`, `command_key`, `intent` (escaped canonical TEXT) | `UNIQUE(actor_user_id, command_key)` for Story Play-owned commands (decision, dev Start, retry). The launch's root receipt stays in Stories (§1); the initialization admission records `command_key = launchId` for correlation only |
| `configuration_revision` | the Stories revision captured at admission (unchanged) |

Base-kind integrity: opening requires `base` publication `kind = foundation`; continuation requires `kind = passage`. Enforced in the admitting transaction under the story root lock **and** by a composite FK `(story_id, base_sequence, base_kind) → story_publication(story_id, sequence, kind)` added by WVW-08 (publication table exists there; `base_kind` NULL for base 0).

### 2.3 Attempt (WVW-07 T01 amendment)

Add `sealed_digest` (packet gap: required by R1-12/WVW-08 but absent), `status` adds **`held`** (unknown outcome; OD-3 "unknown holds the attempt" had no state), `recovery_ref`, `started_at`, `terminal_at`. Step 5 adds the financial and native-execution columns (§6). Authored prepared openings have **no attempt row** (owner D-7).

### 2.4 Terminal proposal and publication (WVW-08 T01–T05 amendment)

- `submit_proposal` schema is chosen **by mission purpose** when the host binds the terminal tool (WVW-06 already supports a named terminal tool):
  - `initialization`: `{ changes, privateRetain, releaseDrafts }`. **No passage, no intentions.**
  - `opening` / `continuation`: `{ passage, changes, offeredIntentions (1..4), privateRetain, releaseDrafts }` (existing).
  - No `disclosure` field in either (§4).
- Mission context: initialization receives premise, effective settings and references, no "last passage"; opening receives the committed foundation edition and premise, no chosen intention; continuation receives the last passage and the exact chosen intention (fixes the unaddressed initialization case in WVW-08 CHANGE L18).
- `story_publication` adds `kind (foundation|passage)`, `provenance (generated|authored)`, `passage_ordinal`, `effective_configuration_revision` (§3), `prepared_release` (key, version, digest; non-null iff authored). CHECKs: `kind = foundation ⇒ passage columns, offered_intentions, passage_ordinal NULL`; `kind = passage ⇒ all non-null`; `provenance = generated ⇔ attempt_id NOT NULL`.
- **One private SQL write boundary, two admission predicates.** `commitPublication(tx, …)` stays the single internal body; its callers are `publishAttempt` (generated: sealed attempt, exact executor, digest, clearance, step 5) and `publishPreparedOpening` (authored: server-verified release bytes, base 0 slot, no attempt, no Usage operation, no fabricated Run/seal/settlement). Neither is reachable through `exports` before its own gate (PD-2 unchanged).

### 2.5 `commitPublication` order (resolves three conflicting packet orders)

The packet has CHANGE L60–67 (edition, then attempt), README L104 (attempt before edition) and PD-14 (attempt after edition), with steps 4–6 missing. The ratified global lock order (story root → member → collection roots → Play attempt → working set; CHANGE L78, CAM E1 §54) decides:

1. story root `FOR SHARE`, then `requireCurrentParticipant` (member row `FOR SHARE`)
2. publication replay: existing `story_publication` for `admission_id` → return it (before stale-base, R3-07)
3. read `story.current_configuration_revision` → `effective_configuration_revision`
4. `commitManagedEdition(tx, …)` (managed collection root)
5. attempt `FOR UPDATE`: `sealed`, exact executor, `sealed_digest` = prepared (generated only)
6. `story_publication` + `story_publication_document`
7. at-hand checkpoint rows (§3)
8. retained drafts: create from `privateRetain`, set `released_at_sequence` for `releaseDrafts` (§3)
9. attempt `published`; working set `settled`

README L104 and PD-14 are corrected to this order. Step 5 (generated) prefixes a finance-first clearance read (§6.6).

### 2.6 Automatic advance, dev hold and Start

> **Corrected by §16 C6 (R1):** `opening-start` serves development **and** production funding-hold recovery (FSX E1 L102), not development only.

- **Production:** after the foundation publication commits, the initialization Workflow's next Activity `admitOpening` runs a finance-first T0 for the opening (sequential reservation, owner D-1b) under the original still-valid consent. Success → opening admission + attempt + start intent; refusal → `opening_block` set, foundation retained. A bounded reconciler (§6.4) repairs process death between the two. GET/SSE never admit.
- **Dev hold:** `opening_policy = hold` stops after the foundation; `PUT /api/stories/:id/opening-start/:operationId` with a fresh quote and consent admits the same unique opening slot. Duplicate same key → receipt replay; distinct keys → one wins the slot, loser reads state, never pays.
- **Authored prepared opening:** no hold (owner D-7: hold applies to creative initialization).

### 2.7 WVW-09 scenario amendment

Replace "initialization plus three continuations" with: **initialization (foundation, no passage, no intentions; seq 1) → opening (first passage, ordinal 1; seq 2) → continuations 1–2 (seq 3–4)**, keeping every existing continuation assertion (CAS stale edit, rename, retained draft, protected passage, mixed batch, lost seal ACK, competing edition replay). Add: foundation proposal with a passage is refused; opening proposal without intentions is refused; opening slot uniqueness; a fixture prepared-opening publication at seq 1 with no attempt; `failed_known`/`held` distinct. Remove spoiler assertions (§4).

## 3. H-DWB-01 / CF-5 | Complete historical checkpoint

Principle: **reference immutable owner state; record only what would otherwise be lost.** No per-scene corpus copy, no event sourcing.

| Historical fact at publication *p* | Source of truth | Change |
| --- | --- | --- |
| Manuscript passage, supporting versions, edition | LIB immutable bodies + membership intervals; `story_publication_document` | none (kept; §4) |
| Lineage, base, admission, attempt, provenance | `story_publication`, admission, attempt | §2 columns |
| Offered intentions and the choice made from them | `offered_intentions` on *p*; `chosen_option_ordinal` on the next admission | §2.2 |
| Configuration **used to create** *p* | admission `configuration_revision` (immutable Stories revision → profile revision → skill versions; reference editions) | none |
| **Effective** configuration at the boundary (may differ if edited during the mission) | `story_publication.effective_configuration_revision`, read under the story root lock in step 3 | new column |
| Documents at hand after *p* | **`story_publication_at_hand(publication_id, ordinal, scope, document_id, version_id)`**, ≤20 immutable rows, written in step 7 | **replaces** mutable `story_at_hand`: at-hand changes only at publication (R1-3), so the latest publication's rows are the current set. One authority instead of two |
| Retained private drafts after *p* | `story_retained_draft(id, story_id, path, body, body_sha256, created_at_sequence, released_at_sequence NULL, erased_at NULL)`; membership at *p* = created ≤ *p* < released | defines the unspecified columns; **release no longer deletes bytes** |
| Future rule/clock/mechanics state | owner checkpoint references when those mechanics exist | none now |

**Lifecycle semantics (proposed, owner decision OD-W6-4):**

- *Release* (writer `releaseDrafts`) unmounts a draft from future missions; bytes stay for history and fork.
- *Erase* (lawful/security withdrawal) is a separate owner operation that nulls `body`, sets `erased_at` and leaves an honest gap: historical read and future fork report "erased", never substitute.
- Capacity (32 drafts / 8 MiB) counts **active** (unreleased) drafts only, unchanged in effect.

**Fork prerequisite:** a fork takes `(story_id, sequence)` as input and creates new story/member/collection/receipts, re-acquires references under current authority and inherits no reservation, attempt, grant or executable choice. Historical navigation never admits anything.

**Working-set cleanup (WSP-E2-D3).** Source fact: the packets only mark the set `settled`; no deletion is planned, and `resolveWorkingEffect` needs receipts after settlement (WVW-09 L29). Amendment to WVW-07:

- Store every committed working body revision once in an append-only **`story_play_working_revision(working_file_id, revision_seq, state, body, body_sha256)`**. `working_file` points at its current revision instead of holding the body. This is ordinary CAS history: it preserves intermediate writer revisions exactly, at their commit, without a later diagnostic copy, and makes DWB diffs plain SQL.
- Settlement keeps receipts and revisions. What "cleanup" removes after affirmative settlement is the **live mount** (no further reads or writes), not evidence. Purging of revision bodies is governed by the evidence retention policy (§7.4), never by settlement.
- This changes WSP-E2-D3's selected "remove working bodies after settlement" → owner decision **OD-W6-4**.

## 4. Spoiler deferral (owner-approved for the developer POC, 2026-12-05)

Apply consistently; production spoiler intent preserved for a later evolution.

| Owner | Remove for the POC | Keep |
| --- | --- | --- |
| WVW-08 | `story_publication_document.disclosure` column and CHECK; `src/publication/disclosure.ts` and its unit tests; proposal `disclosure?` field; `showSpoilers` parameter; `{hidden:true}` archive shape | `story_publication_document(publication_id, document_id, version_id, role)` — exact publication identity, document association, immutable passage protection (`role = passage`) |
| WVW-09 | `c.md` as `spoiler` (L17) and the disclosure assertion row (L36) | all other corpus assertions |
| PLIB | already narrowed (E1 §1) | exact archive, history (M3) |
| FSX | CF-6 / PD-11 preference persistence, `show_spoilers` member column, reveal UX | archive route without reveal |
| SCP | `develop-corpus` sentence "Mark unrevealed material spoiler-sensitive using the actual permitted publication metadata…" | everything else in the skill |
| CAM canon | record that CAM E2 §1b disclosure is deferred for the developer POC | historical rule text as future intent |

**Activation boundary:** the unfiltered archive is restricted to the development POC deployment. A later evolution adds a nullable class column additively and must decide how unclassified POC history is treated before any production archive activation.

## 5. Exact WVW packet amendments (proposed, not applied)

These need the existing re-review and owner approval before dispatch. WVW-07/08/09 are uncommissioned, so nothing in flight is changed. WVW-04's open items are §1.6.

| Packet | Task | Amendment | Release implication |
| --- | --- | --- | --- |
| WVW-04 | — | F2 claim-then-complete, F4 `readStoryCreation` (OD-W6-1); successor **WVW-04S** adds `story_configuration.creative_settings` (§9) and template provenance columns (§10) | WVW-04 joins as built; WVW-04S is a small additive migration |
| WVW-07 | T01 | Admission columns §2.2; attempt columns §2.3; `story_play_working_revision` and `working_file.current_revision_seq` §3 | before migration generation |
| WVW-07 | T03/T04 | Working mutations insert a revision row in the same transaction; no body deletion on settle | — |
| WVW-07 | T06 | fixture rows for all four purposes | — |
| WVW-08 | T01 | publication columns/CHECKs §2.4; composite base FK; `story_publication_at_hand` replaces `story_at_hand`; `story_retained_draft` columns §3; drop `disclosure` | before migration |
| WVW-08 | T02 | purpose-specific terminal schema and mission context §2.4 | — |
| WVW-08 | T03 | seal validates by purpose; `sealed_digest` stored on the attempt | — |
| WVW-08 | T04 | `commitPublication` order §2.5; at-hand and draft interval writes; remove `disclosure.ts` | — |
| WVW-08 | T05 | `readArchive(storyId, publicationId?)` with no spoiler parameter; add `readDocumentHistory` (PLIB-M3); `readPublication(storyId, sequence)` historical read over §3 | — |
| WVW-08 | — | `publishPreparedOpening` internal (unexported) body + test-only fixture path | authored release source arrives with SCP (§10) |
| WVW-09 | T01 | scenario §2.7; remove spoiler rows; add historical checkpoint assertions: after a later config save, at-hand eviction and draft release, `readPublication(p)` returns *p*'s exact config, at-hand and drafts | — |

## 6. DUR | Durable funded execution (H-DUR-01–05, CF-11, CAM-Q6)

### 6.1 Source facts that shape the design (main `d55b89ac9`)

- **Usage** exports only `inspectOperation` and `./db`. Every operation (`openOperation`, `reserveAttempt`, `authorizeDispatch`, `observeAttempt`, `closeOperation`, `inspectOperation`, `executeAdminCommand`) takes `db` and **opens its own transaction**. The first statement is `lockFinance(tx)`, **one global** `pg_advisory_xact_lock` with a 1 s lock timeout. Internal cores `applyObservation(tx)`, `loadAttemptContext(tx)` and `releaseReservedAttempt(tx)` are already tx-scoped. Usage has **no** Temporal Run binding: `executionBindingSchema` binds the HTTP request (`executionInvocationId`, method, endpoint, header/bytes digests). Payer = `usage_account`; lanes have `mode ∈ {disabled, synthetic_only}`. A wire `quoteSchema` exists; there is no internal/diagnostic budget concept.
- **Models** exports nothing. `stepOperation(operationId, executor, request, policy, ports, signal)` performs bind → reserve → authorize → exactly one `invokeNative` → settle, with `LaneExecutor {namespace, workflowId, runId}` and a `bindStep` port described as executor-fenced. No database.
- **Agents** `runTurn(definition, admitted, ports)`; `StepRequest`/`StepObservation`/`ToolOutcome`; effect key `${turnId}:e${n}`; the outcome recorder holds counts only.
- **Temporal** is pinned at 1.24.0 in Models devDependencies only (no catalog entry); the test-only host already derives the executor from `Context.current().info` and uses `maximumAttempts: 1`. `apps/worker` exits 1. No codec or external payload storage anywhere.

### 6.2 Placement (no new runtime, framework or package)

```text
packages/domain/story-play/src/
  workflows/attempt.workflow.ts      one Workflow per attempt; ids and digests only in history
  activities/{bind,generate-step,invoke-tool,seal,publish,admit-opening,close-finance,recover-step}.ts
  admission/{launch,decision,start,retry}.ts   SQL-only T0 composers (finance first)
  execution/{reconcile.ts, composition-digest.ts, quote-token.ts}
  worker.ts                           exports { workflowsPath, createActivities(deps) } for apps/worker
apps/worker/src/main.ts               generic host: NativeConnection + Worker.create(story-play/worker); config only
packages/commerce/usage/src/          extract tx-scoped cores (below); existing db wrappers kept
packages/ai/models/src/               export a production step adapter over stepOperation + scripted transport for D-4
```

`@temporalio/*` moves to the pnpm catalog at the pinned, specimen-proven **1.24.0** (the exact-version evidence is the existing `test:agent-durable` specimen). Upgrades are a separate change.

### 6.3 Usage tx-scoped cores (CF-11 / H-DUR-01)

> **Corrected by §16 C3 (R1):** these are not root exports; they need a Usage-owned trusted composition boundary.

Extract, keeping the current self-transacting wrappers as thin `runTransaction` callers:

```ts
lockFinance(tx): Promise<void>                                     // exported for composers
openOperationInTransaction(tx, ctx, admission): Promise<OpenResult>
reserveAttemptInTransaction(tx, ctx, operationId, binding, quote)
observeAttemptInTransaction(tx, source, attemptId, correlation, observation)
inspectOperationInTransaction(tx, locator, scope)                  // no finance write
checkCombinedAffordabilityInTransaction(tx, { accountId, storyId, laneId, caps: bigint[] })  // non-reserving preflight at Begin
```

No nested transaction and no root → finance upgrade: every composer calls `lockFinance` before any story root. **Finding (Medium, recorded not changed):** the single global advisory lock serializes all financial work platform-wide; adequate for the POC, a capacity item before multi-tenant scale.

### 6.4 Admission, quote, consent and start

- **Quote/consent token.** The user quote is a server HMAC-signed compact token `{v, actorId, commandKey, purpose, selectionDigest, phaseCaps, priceDigest, route, expiresAt}`. It is one-use because it is bound to the command key, whose receipt makes reuse a replay. Different keys cannot share it. No quote table. It is distinct from Usage's physical wire quote.
- **Launch T0** (§1.4): claim → `lockFinance` → verify token → `checkCombinedAffordabilityInTransaction(init + opening caps)` → `openOperationInTransaction(init cap)` → Stories create → initialization admission + attempt (`workflow_id = "story-play-attempt-" + attemptId`, `start_state = pending`) → commit → `202`.
- **Financial task identity = the attempt** (`task_namespace = 'story-play'`, `task_id = attemptId`), per owner direction H-DUR-04. Within a task the no-new-envelope rule is absolute. Canonical amendment text for `spending-and-entitlements.md`: *"A funded task is one explicitly consented creative execution attempt within an immutable business admission; Temporal retries, replays, steps, Runs and physical sends never create a task."*
- **Start delivery.** After commit the API calls `client.workflow.start` (`workflowIdReusePolicy: REJECT_DUPLICATE`; *already started* = success). A Temporal **Schedule** runs `reconcileWorkflow` every 60 s. It finds, through narrow partial indexes, at most 50 rows each of: attempts `start_state = pending` older than 30 s, and foundations with `opening_policy = continue`, no opening admission and no `opening_block`. It starts or advances them. Workflow-ID uniqueness is never used as dedupe; the SQL slot is.
- **Opening auto-advance:** the `admitOpening` Activity under the original consent (§2.6). **Dev Start** and **retry** are Story Play command receipts (§2.2) running the same finance-first T0 with a fresh token.

### 6.5 Run binding and manifest integrity (M05, M06)

> **Corrected by §16 C2 (R1):** Usage keeps verifying the exact Run against its own recorded binding; Story Play records it as well.

- `bind` Activity: read `{namespace, workflowId, runId}` from `Context.current().info`, then under attempt `FOR UPDATE`: `workflow_id` must equal the attempt's; executor NULL → set; equal → idempotent (M05, same Run only); different → refuse. Every later Activity re-verifies in its own transaction. This implements Models' `bindStep` port. Executor identity is never accepted from input.
- **Composition digest:** the admission stores `sha256(canonical{profileRevisionId, skillVersionIds, toolBindingVersion, writerPolicyVersion, routeId, routeVersion, caps})`; `bind` recomputes it from captured configuration and code constants, and refuses a mismatch before any dispatch (M06).

### 6.6 Step, paid-result custody and recovery (H-DUR-02, H-DUR-05)

> **Made precise by §16 C4 (R1):** three failure windows and same-Run fencing.

1. `generate-step` Activity (`maximumAttempts: 1`): tx A `lockFinance` → attempt fence → `reserveAttemptInTransaction`; `authorizeDispatch` (T2) → one-use permit; `consumePermit` + physical send outside SQL.
2. On response, tx B: `lockFinance` → fence → `observeAttemptInTransaction(final_charge…)` **and** insert the normalized result into `story_play_step` (§7.1) **in the same transaction**, then return only `{stepId, digest}`. Paid-result custody therefore commits before the Activity can be acknowledged.
3. ACK loss or Activity failure → the Workflow calls retryable, non-paid `recover-step`: a `story_play_step` row exists → return it (no resend). Otherwise Usage state: `reserved` → fenced `releaseReservedAttempt` (L05 definitely unsent) then proceed; `dispatch_committed`/`uncertain` → attempt `held` with `recovery_ref`. Never a blind retry.
4. Tool effects: `invoke-tool` Activity commits the working-provider receipt and the `story_play_tool_effect` row in one transaction (§7.1).
5. Close and publish: `close-finance` (`closeOperation`, closed to new) → `publish` Activity: `lockFinance` → `inspectOperationInTransaction` requires closed-to-new, no hold, final disposition (CAM-Q6) → §2.5 steps 1–9. No financial write in publication.

**H-DUR-05 outcome mapping** (adopted from DUR E1-EVIDENCE §4): core `failed` or `cleanup: settled` is never financial or effect clearance. `failed_known` requires Usage closure with every physical attempt settled/released, no unacknowledged hold, no unresolved tool effect, fenced executor and no valid seal. Otherwise → `held`. A valid seal with lost publication ACK → publication readback only.

### 6.7 Explicit retry after known failure (owner-approved direction H-DUR-04)

`PUT /api/stories/:id/retries/:operationId {expectedAttemptId, quoteToken, consent}` → finance-first: the predecessor must be `failed_known` with all §6.6 predicates re-verified under lock. Then a new attempt (ordinal + 1, new task, new reservation) on the **same** admission, original capture and configuration revision. Previously incurred expense stays counted. Never automatic; `held` never qualifies.

### 6.8 Temporal history, payloads, versioning, continue-as-new

> **Withdrawn by §16 C1–C2 (R1):** the "ids and digests only" claim is not established. The tested specimen passes prompts, model output and tool output through Activities. The DUR E1 §9 direction (codec, external storage, versioning comparison, transfer) is restored pending investigation DUR-INV-1.

- **History carries identifiers and digests only** (attempt, step, effect, content digests). Bodies, prompts, results, secrets and permits never enter it. Consequently **no external payload storage and no payload codec are needed** for this consumer. This narrows the inherited DUR "payload codec encryption" capability → owner decision **OD-W6-7** (recommend: not built now; required before any Workflow carries content).
- **Versioning:** `patched()` for in-flight changes. Attempts are minutes long; deployments drain. Worker Versioning is not needed at first activation.
- **Continue-as-new / reset / successor-Run transfer (H-DUR-03):** an attempt has bounded steps and the existing history-size refusal. Continue-as-new is not needed. Reset and transfer stay **explicitly gated, not deleted**: until the Usage-owned transfer exists, operational recovery is "attempt → `held` → resolve → explicit retry".

### 6.9 Funding sources and the scripted environment (owner D-3, D-4)

- **Product path:** each user's own `usage_account` (verified `owner_user_id`). For the POC the funding mode is **operator-sponsored supplier-expense cap** (Entitlements `fundingMode: sponsored`), shown as "sponsored usage, up to $X supplier cost" — never "credits". Payer is never inferred from story ownership.
- **Internal diagnostic budget:** a separate `usage_account` (`internal-diagnostic:<environment>`) with its own lane and policy, used only for sandbox/diagnostic runs and never debiting a user account.
- **Scripted transport (D-4):** a non-production environment sets `MODELS_TRANSPORT=scripted`; startup refuses it in a production deployment. Lanes are `synthetic_only`, accounts are synthetic, and permits, T1/T2, settlement, publication and authority are real. The scripted transport consumes the exact wire bytes after `consumePermit`, so no alternate authorization, finance or publication path exists.
- **Initial activation scope:** scripted environment first. Real provider calls need a separate owner permission.

## 7. CF-4 / CF-5 | Evidence, retention and live progress (LWP)

### 7.1 Durable records: the step record *is* the chronology

> **Corrected by §16 C10 (R1):** content rows are scoped per story, not global.

Paid-result custody (§6.6) and recovery already require a durable per-step result and per-effect receipt. Making those two typed Story Play records complete satisfies CF-4 without a generic observation table or a second ledger:

| Relation (Story Play, step 5) | Key / ordering | Content |
| --- | --- | --- |
| `story_play_step` | PK `(attempt_id, step_id, logical_attempt_id)`; `ordinal` from `attempt.next_event_ordinal` under the attempt lock; `turn_id`, `parent_effect_key` (research child) | `status (answer \| proposals \| refused \| failed \| unknown \| cancelled)`, `usage_attempt_id` (physical send; reserved ≠ dispatched comes from Usage state), `input_manifest` (ordered content digests of instructions, messages and exposed tools, plus route/options), `result_digest`, provider-supplied summary digest if returned, token/expense summary copied from Usage observation ids, `started_at`, `completed_at` |
| `story_play_tool_effect` | PK `(attempt_id, effect_key)`; `ordinal` | `tool_name`, `tool_version`, `input_digest`, `effective_input_digest`, `status (reserved \| not_invoked \| invoked \| ok \| recoverable \| denied \| failed \| unknown \| cancelled)`, `receipt_ref` (working receipt / publication / research child), `served_observations` (`{scope, document_id, revision, range}`, FND Q5), `result_digest`, timestamps |
| `story_play_content` | PK `digest` (SHA-256) | `media_type`, `byte_length`, `body` (TOAST, `lz4` column compression). Content-addressed so repeated messages across steps are stored once |
| attempt | `status`, `started_at`, `terminal_at`, `status_ordinal` | phase transitions |

- Research children use the same rows: child `turn_id = parent effect_key + ':c'`, same attempt, same Usage operation (DEL).
- `reserved` vs `invoked`, `proposals` vs executed effects, `failed_known` vs financially cleared, and a recovered receipt vs a second invocation are distinct values, never inferred.
- A missing row is shown as **not recorded**, never as no effect.

### 7.2 Capture points

| Fact | Captured by | When |
| --- | --- | --- |
| Model input actually supplied | `generate-step` | tx A, before send: content rows + `input_manifest` (normalized, labelled "normalized, not byte-exact wire") |
| Model output, usage | `generate-step` | tx B with Usage settlement (§6.6) |
| Tool proposal / batch refusal | `generate-step` result + core batch fact | tx B (proposals); a refused mixed batch → effects `not_invoked` |
| Tool input/result, served versions | `invoke-tool` | same tx as the working receipt |
| Intermediate file revisions | WVW-07 `story_play_working_revision` (§3) | each committed working mutation |
| Committed / adopted documents read | `served_observations` reference LIB versions | no byte copy |
| Research child | child step/effect rows | as above |
| Seal, publication, selected changes | attempt `sealed_digest`, publication rows | existing transactions |
| Explicit plans / scratch | working revisions (scratch area) | as above; never hidden reasoning |

### 7.3 Five classes

> **Corrected by §16 C11 (R1):** the object-storage rationale was misleading; see C11.

| Class | Store | Lifetime |
| --- | --- | --- |
| 1 Historical story checkpoints | §3 | story lifetime |
| 2 Meaningful execution evidence | §7.1 + working revisions | **OD-W6-5** |
| 3 Operational telemetry | OTel, logs, Temporal history | existing ops policy; Temporal namespace retention 30 days; never product evidence |
| 4 Delivery replay | none of its own: SSE replays from class 2 rows by ordinal | while class-2 rows exist |
| 5 Ephemeral preview | in-process handoff + Redis Pub/Sub | none (lost on disconnect by design) |

**Storage selection: PostgreSQL, not object storage**, for classes 1–2 and paid-result custody.

- Custody must commit in the **same transaction** as Usage settlement (§6.6), which object storage cannot join.
- Evidence must be erasable with the story; `ObjectStorage` has **no delete or list** (`putIfAbsent`/`get` only).
- Expected bodies are kilobytes to low megabytes, well inside TOAST, and content-addressing removes the cross-step duplication that dominates model inputs.
- Object storage stays the mechanism for large immutable objects only if measurement later shows a need.

### 7.4 Retention proposal (owner decision OD-W6-5)

> **Withdrawn by §16 C9 (R1):** no numerical cap is proposed before measurement (HISTORY-RETENTION-DIRECTION L35).

The superseded dev-only 7/14-day body proposal is **not** revived.

| Option | Class 2 evidence | Consequence |
| --- | --- | --- |
| **A (recommended)** | Story lifetime in production and development; erased with the story or by lawful erasure; per-attempt cap of **64 MiB distinct content** (a truncation marker is recorded, never silent loss); measured at the first scripted qualification and reviewed at 90 days of real use | Matches owner direction (keep useful intermediates for forking and investigation). Sizing: a writer turn at ~0.25–2 MiB distinct content means 1,000 turns ≈ 0.25–2 GiB before compression. Ample for the POC; revisit before public scale |
| B | Full content for 400 days after the attempt's terminal state, then content purged and metadata/digests kept | Bounded growth; old investigations lose bodies |
| C | 90 days | Cheapest; contradicts "retain as much useful information as reasonable" |

Retention never deletes class 1, unresolved recovery evidence or finance records. Production retention confers no investigator access (§8.4).

### 7.5 Live delivery (LWP, adopted with exact behavior)

> **Corrected by §16 C13 (R1):** no 2 s per-connection reconcile.

- **Truth:** `GET /api/stories/:id` (player) and `GET /api/dev/stories/:id/workbench` (dev). SSE only hints and carries durable progress (dev) or previews (dev).
- **Transport:** Nest `@Sse()` + browser `EventSource`; cross-process via Redis Pub/Sub on a dedicated `duplicate()` subscriber connection. That connection must override the cache client's 100 ms command timeout and 30 s socket timeout, which are unsuitable for a long-lived subscriber. Channels `story:{id}:hint` and `story:{id}:dev` under a dedicated Redis ACL user.
- **Ordering:** subscribe → read snapshot → replay class-2 rows after cursor → drain the coalesced dirty flag. A 2 s reconcile catches lost hints. Heartbeat 15 s (Traefik idle timeout is 180 s; write timeout 0).
- **Cursor:** dev `Last-Event-ID = <attemptId>:<ordinal>`. Player stream has no private cursor: on connect it sends the safe current phase, then hints. Preview events carry no `id`.
- **Limits** (LWP §5, accepted as initial values): 2 streams per user per story, 20 per API replica, 100 rows / 256 KiB per replay page, 64 queued events or 256 KiB per connection (then reset), preview batches ≤5/s and ≤4 KiB.
- **Polling fallback:** 2 s foreground polling of the owner GET for acknowledged admitted work when SSE is unavailable. It is a fallback, not the scope.
- **Preview sink (Models amendment, gate before paid streaming):** the single native stream consumer offers deltas to a bounded non-blocking local buffer. A full buffer or downstream loss drops preview and marks it interrupted; it never stops or retries generation. Only revoked disclosure stops capture. Requires Models owner acceptance and exact-pin proof.
- **Pre-header errors:** 401 / concealed 404 / 429 / 503. After headers: close on revocation or owner change; reauthorize at least every 15 s and before each sensitive batch.

## 8. DWB | Developer Story Workbench and D-2

### 8.1 Experience (retained in full)

`/dev/stories/[storyId]` with attempt selector (current and historical, by publication), file tree (committed edition / working / scratch / retained drafts / adopted references), exact contents per revision, diffs between any two revisions or editions, execution timeline (steps, tool calls with inputs/results/receipts, served versions, research children), model context view (normalized input manifest), usage/expense, selected publication changes, coverage labels (not recorded / truncated / erased / not applicable for authored). Live follow via dev SSE. The shared read-only document viewer is reused from PLIB (presentational only).

### 8.2 Reads (Story Play-owned, dev projections)

`GET /api/dev/stories/:id/workbench?attempt=` (manifest), `…/attempts/:attemptId/events?after=` (class-2 rows by ordinal, paged), `…/attempts/:attemptId/steps/:stepId` (input/output content), `…/documents/:documentId?revision=&area=` (exact revision), `…/diff?from=&to=` (computed server-side from two exact revisions), `GET /api/dev/stories/:id/events` (SSE). All are separate DTOs from player routes.

### 8.3 Authorization model (owner decision OD-W6-3)

> **Adjusted by §16 C15 (R1):** audit granularity.

| Option | Grant | Covers |
| --- | --- | --- |
| **A (recommended)** | Non-production only. Server config `DEV_INSPECTORS` (verified user ids, fail-closed when unset). Plus a per-story row `story_diagnostic_designation(story_id, user_id, granted_by, purpose, created_at, expires_at NULL, revoked_at)`, created automatically in launch T0 when an allowlisted creator opts into inspection, and required (with current `can_read`) for every dev read and sensitive SSE batch | The POC loop: a developer inspects stories they create. Simple, auditable, no IAM platform |
| B | A + explicit designation of an existing story by an allowlisted operator, with the owner's consent | Inspecting others' test stories |
| C | Persisted AUTHZ role | Not needed for the POC |

- **Audit:** `story_diagnostic_access(…)` rows for each sensitive detail read and one per preview batch; audit failure closes disclosure, not the writer.
- **No authority beyond reading:** a designation grants no spend, Start, retry, publication or mutation. Dev Start requires designation **and** `can_play` and its own consent.
- **Production:** no raw diagnostic access. Retained evidence is not readable without a future Tier-C investigator capability (not designed here).

## 9. Creative settings (OD-2, SCP-H4; shared FSX/SCP/CAM/STO/FND)

Source fact: no typed settings, invention matrix, ceiling or lock is persisted anywhere (main or WVW-04). Product canon: `docs/product/storyteller/profiles-and-settings.md` L21–118.

### 9.1 Persisted contract (Stories, successor WVW-04S)

> **Corrected by §16 C8 (R1):** profiles contribute typed creative defaults (canon L36–40, L91–98); there are no application taste defaults (canon L7). "Server defaults v1" and "profile selection never changes typed settings" are withdrawn.

`story_configuration` gains `creative_settings jsonb NOT NULL` (closed, NUL-free Zod schema, `settings_schema_version = 1`). It holds **resolved effective values**, plus the recipe labels for display:

```ts
type CreativeSettingsV1 = {
  tone:               { tags: string[/*≤8, ≤40 units*/]; guidance?: string /*≤1000*/ };
  activityEmphasis:   { ordered: string[/*≤6 free tags, world-neutral*/]; guidance?: string /*≤500*/ };
  dramaticRhythm:     { policy: 'quiet' | 'balanced' | 'eventful'; guidance?: string /*≤500*/ };
  narrativeInitiative:{ policy: 'respond' | 'cultivate' | 'directed' | 'none'; guidance?: string /*≤500*/ };
  surpriseCharacter:  { guidance?: string /*≤500*/ };
  invention: Record<'characters'|'places'|'groups'|'worldElements'|'history',
                    'reference-only' | 'compatible-additions' | 'broad'>;
  inventionCeiling: same shape;          // custom world: explicitly recorded at creation; prepared: release maximum
  locks: Array<keyof CreativeSettingsV1>; // prepared releases only
  recipe: { defaults: 'v1'; inventionPreset: 'canon-bound' | 'grounded-expansion' | 'open-world' | 'custom'; overridden: string[] };
};
```

**Rules:**

- **Invariant:** `invention[d] ≤ inventionCeiling[d]` for every domain; a locked field equals the release value.
- **Composition:** versioned server defaults v1 (explicit, shown in Customize, captured verbatim) ← invention preset ← explicit overrides, intersected with ceiling and locks. Typed conflicts are refused (422); nothing is inferred from profile Markdown. Profiles stay creative Markdown (STO E2): selecting a profile never changes typed settings.
- **Changes:** `saveConfiguration` creates a new immutable revision. Each admission captures its revision (unchanged mechanism), so in-flight work keeps its settings (canon L102–106).
- **Context:** the writer instruction includes a labelled `creative-settings` data block (CAM E2 L74) rendering the effective values; skills reference it. **Invention is enforced by instruction, not by a validator,** in v1. That is stated honestly, and the workbench makes adherence inspectable.

### 9.2 Mechanics-dependent controls

`surpriseFrequency` (incident checks), `riskPermissions` (consequence/unattended-decision limits) and `pace` (game-time mapping) depend on mechanics the narrative-only engine does not have. The proposal keeps their canonical semantics and **reserves** them for a later `settings_schema_version`. They are not shown as working controls, and no guidance-text imitation of them is presented as the feature (owner decision **OD-W6-8b**). Surprise *character* is descriptive and is in v1.

### 9.3 Default invention policy for a custom original world (OD-W6-8a)

| Option | Effect |
| --- | --- |
| **Open world (recommended, SCP/FSX)** | broad in all five domains; ceiling recorded = broad. A sparse premise can grow a world |
| Grounded expansion | compatible additions for characters/places/world elements; reference only for groups and history |
| Canon-bound | reference only everywhere; a premise-only story stays thin |

The selection is visible and preselected in Customize, never a mandatory wizard step, and is always captured explicitly.

## 10. SCP | Starter content

- **Catalogue (consolidated):** 4 sensibilities (Novelist — default, Earnest Absurdist, Observer, Chronicler), 5 craft skills (`interpret-premise`, `develop-corpus`, `reconcile-continuity`, `compose-passage`, `offer-intentions`), 5 templates (`lagoon-union`, `apartment-1997`, `last-lighthouse`, `seven-islands`, `microbial-colony`), 1 prepared experience (*The Bell Beneath the Tide*).
- **Content review:** I read the actual texts (CATALOGUE-DRAFT). They are world-neutral and avoid a humanoid protagonist assumption; the microbial and building templates explicitly test it. One required change: `develop-corpus` "Mark unrevealed material spoiler-sensitive…" is removed for the POC (§4).
- **Placement:** `content/storyteller/profiles/<key>/{profile.json, PROFILE.md}`, `content/storyteller/skills/<name>/SKILL.md`, `content/starter/templates/<key>.md` + `templates.json`, `content/starter/experiences/the-bell-beneath-the-tide/{experience.json, START.md, documents/*.md, opening.md}`.
- **Built-in profiles and skills** (DB-owned by Storyteller): the SCP operator publisher, i.e. an immutable `storyteller_builtin_release(profile_id, source_sequence, manifest_digest, revision_id, operator, created_at)` plus `tools/storyteller-publish` (an operator command, not startup seeding). Built-in roots are `uuidV5(['builtin', key])`; the default is the active head of `novelist`, and "unavailable" is reported, never a silent fallback. Copies use existing copy-first.
- **Templates and prepared experiences are release data, not database rows:** reviewed files in Git, bundled into the API build, identified by `{key, version, digest}` with the digest verified at quote and launch. Retirement removes an item from listing (new launches → `409 selection_stale`). Captured stories keep exact provenance, and prepared stories keep their copied bytes. No CMS, no seeding, no table.
- **Provenance:** WVW-04S adds `template_key/version/digest` and `prepared_key/version/digest` (nullable trios) to `story_configuration`. The publication records `prepared_release` (§2.4).
- **Prepared schema (SCP-H1):** a `narrative-start` kind in the pure `content-packages` validator: START.md, ordered supporting documents, `opening {passage, offeredIntentions 1..4}`, `inventionMaximum`, `locks`, `recommendedProfileKey`. It needs no rules or world-package root (narrative-only). It publishes through `publishPreparedOpening` (§2.4) with zero inference.
- **The existing Vvardenfell/Seyda Neen fixtures** remain engineering-only and are not shipped as starter content.

## 11. FSX + PLIB | Browser journey and HTTP contract

### 11.1 Routes and screens (FSX E1 §2 adopted)

`/` → `/sign-in` (callback `/home`, today `/account`) → `/home` → `/stories/new` → `/stories/launches/[launchId]` → `/stories/[storyId]` (Now) → `/stories/[storyId]/history` (Journal) and `/stories/[storyId]/archive` (PLIB); `/dev/stories/[storyId]` (DWB). States per FSX E1 §2 table, including held, known failure, funding hold and explicit **Check status**.

### 11.2 HTTP (all under `/api`, Nest controllers in `apps/api` composing package operations)

> **Corrected by §16 C6, C14 (R1).**

| Method path | Owner | Notes |
| --- | --- | --- |
| `GET /me` | AuthN | adds `ownerTag` (§11.4) |
| `GET /stories/home` | Stories + Play | `{continueStory, recent[≤5], hasMore}` (§11.5) |
| `GET /stories?cursor=&limit=` | Stories | member-scoped, keyset |
| `GET /storyteller/profiles?selectable=true` | STO | `{default, items}` exact head revision ids |
| `GET /starter/templates`, `GET /starter/experiences` | SCP release data | `{key, version, digest, title, summary, text?}` |
| `GET /creative-settings/defaults` | Stories | defaults v1 + presets |
| `GET /collections?usableAsStoryReference=true&cursor=` | LIB via PLIB | exact adoptable edition |
| `POST /stories/launch-quotes` | Story Play + Usage | body = launch selection; returns `{quoteToken, phaseCaps, total, expiresAt, effectiveSelection}` |
| `PUT /stories/launches/:launchId` | Story Play (§1.4) | `202 {launchId, storyId, statusUrl}`; replay identical |
| `GET /stories/launches/:launchId` | Stories receipt + Play | status; 404 for missing and foreign alike |
| `GET /stories/:storyId` | Play + Stories | `StoryView`: phase, head passage, offered intentions, actions offered |
| `PUT /stories/:storyId/decisions/:operationId` | Play | `{expectedPublicationId, optionOrdinal, quoteToken, consent}` |
| `PUT /stories/:storyId/opening-start/:operationId` | Play | dev only (§2.6) |
| `PUT /stories/:storyId/retries/:operationId` | Play | §6.7 |
| `GET /stories/:storyId/operations/:operationId` | Play | same-ID status for decision/Start/retry |
| `GET /stories/:storyId/publications?cursor=` and `/publications/:sequence` | Play | Journal; exact historical publication |
| `GET /stories/:storyId/archive?publicationId=`, `/archive/:publicationId/documents/:documentId?versionId=&start=&end=`, `/…/history` | Play (PLIB) | no spoiler parameter |
| `GET /stories/:storyId/events` | LWP | player SSE |
| `/dev/stories/:storyId/…` | DWB | §8.2 |

Errors follow FSX §5.2 with the canonical precedence (http contract L301).

### 11.3 H2 | Derived launch/quote body bound

> **Corrected by §16 C12 (R1):** the arithmetic omitted one 500-unit field; the limit becomes 256 KiB.

Worst case per field, JSON-escaped (any legal JSON encoding is at most 6 bytes per UTF-16 unit, `\uXXXX`; astral pairs 12 bytes per 2 units):

| Part | Bytes |
| --- | ---: |
| premise 24,000 units × 6 + quotes | 144,002 |
| settings free text (1,000 + 3 × 500 units) × 6 | 15,000 |
| settings tags (14 × 40 units) × 6 | 3,360 |
| settings structure, invention, recipe | ≤ 1,200 |
| pins (profile, template/prepared), 4 references, policy, inspection flag | ≤ 1,100 |
| quote token (≤1,024) + consent + envelope keys | ≤ 1,300 |
| **Maximum valid body** | **≈ 165,962** |

**Route limit: 176 KiB (180,224 bytes)**, on exactly `POST /api/stories/launch-quotes` and `PUT /api/stories/launches/:launchId`.

- Use `express.json({limit:'176kb', strict:true, inflate:false, type:'application/json'})`, registered before the global 64 KiB parser (`configure-http.ts:47`, `bodyParser:false` at `app.ts:46`). body-parser skips an already parsed body.
- `inflate:false` refuses compressed bodies (decompression abuse).
- Traefik has no body limit; its 60 s read timeout suffices.
- A unit test builds the maximal valid body (24,000 × `\u0000`, every settings field at bound) and asserts it parses; one unit over each bound → 422 from the schema, not 413.
- **The illustrative 160 KiB would have refused valid requests.**

### 11.4 H3 / G06 / CF-8 | Session incarnation

- **AuthN:** `resolveSession` already has the native `session.session.id` (`session.ts:36–37`) before projecting. It returns `ownerTag = "v1.player." + hex(HMAC-SHA-256(key, "v1|player|" + userId + "|" + sessionId))`, with the key derived from `BETTER_AUTH_SECRET` via HKDF and label `offscreen.owner-tag.v1` (canonical identities L3).
  - The tag is stable across same-session renewal (`updateAge` 1 day keeps the id) and changes on re-login.
  - `currentUserSchema` gains `ownerTag`.
- **API:** a guard on story routes requires `X-Offscreen-Owner`: missing → 428 `web_owner_required`; unequal → 409 `web_owner_changed`. The check runs before any effect. SSE takes `?owner=` (non-credential, redacted in logs). This implements the canonical contract on plain `/api` paths.
- **CF-8 (central documentation reconciliation):** remove the demolished `/api/web/v1` alias map, staff enter/exit and step-up, the stories `/updates` SSE and "generic dispatcher" text (http L3, L5, L23–39, L108–126, L247–309; identities L26, L40–44). Keep tag derivation, 428/409, error precedence, GET-truth/SSE-hint and operation-UUID principles.
- **Web:**
  - `@tanstack/react-query` v5 is added to the catalog (not installed today).
  - There is one `QueryClient` per `ownerTag`, recreated and cleared on change, and every key includes the tag.
  - Mutations use `retry: false`, and there is no offline queue.
  - SSR loaders call `GET /me` first and pass the tag.
  - An unacknowledged command gets exactly one same-ID status GET, then **Check status**.

### 11.5 D-5 / CF-7 | Home recency (OD-W6-2)

> **Corrected by §16 C7 (R1):** option B is **not** canon-compliant; the canonical rule needs no recency at all.

| Option | Mechanism | Fit |
| --- | --- | --- |
| **B (recommended for the POC)** | Continue = the member's playable story with the most recent **publication or admitted decision** (`max(story_publication.created_at, admission.created_at)` over stories where the user is a member with `can_play`; tie → `story_id`). No new state, no GET writes | Canon-compliant (PX-D01 forbids tracked last-played). For solo narrative stories this equals "last played" except opening without choosing |
| A | `story_member.last_played_at`, set on accepted choice and an explicit enter-play command (FSX §7) | Needed once stories are multi-member; requires a canon amendment and a command |

### 11.6 PLIB

Adopt PLIB E1 §§1, 3–6 (POC scope): reference picker (0–4 exact editions, LIB adoption recheck at T0), archive and document reads in Story Play with `requireCurrentParticipant(read)`, document history (WVW-08 T05 addition), shared presentational viewer (`packages/web/document-viewer`), no spoiler UI, unfiltered archive restricted to the POC deployment.

## 12. Remaining owner decisions (batched; recommendations first)

> **Superseded by §16.3 (R1).** This table is kept as history; do not decide from it.

Already decided and **not** re-asked: D-1, D-1b/CF-11 sequential funding, H-DUR-04 explicit funded retry, D-3 separate ledgers, D-4 scripted transport, D-7 authored opening without inference, historical retention direction, the spoiler deferral and D-6 optional profile selection (owner request).

| ID | Decision | Recommendation | Main alternative |
| --- | --- | --- | --- |
| OD-W6-1 | WVW-04 F2/F4: claim-then-complete receipt and `readStoryCreation` | Successor **WVW-04S** before WVW-07 dispatch (with settings and provenance columns) | Amend WVW-04 now (cheaper, but re-opens the builder's run) |
| OD-W6-2 | Home recency | **B** derived from latest publication/decision, no new state | A per-member `last_played_at` + canon amendment |
| OD-W6-3 | Dev inspection authority (D-2) | **A** non-prod allowlist + automatic per-story designation for own stories, audited | B adds designating others' stories; C persisted AUTHZ role |
| OD-W6-4 | Draft release keeps bytes, erase is separate; WSP-E2-D3 "remove working bodies after settlement" becomes "unmount; revisions retained under evidence policy" | Approve | Keep D3 deletion: intermediate revisions and released drafts lost; fork/history incomplete |
| OD-W6-5 | Evidence retention | **A** story lifetime, 64 MiB distinct content/attempt, review at 90 days of use | B 400 days then metadata-only; C 90 days |
| OD-W6-6 | Product-path funding for the POC | Operator-**sponsored** supplier-expense cap on each user's own Usage account, labelled as such | Diagnostic budget only until a billing product exists (no real product-path testing) |
| OD-W6-7 | Temporal payload codec / external storage | **Not built now**: history carries ids/digests only; required before any Workflow carries content | Build codec now (no data to protect today) |
| OD-W6-8a | Default invention policy, custom original world | **Open world**, visible and preselected | Grounded expansion; Canon-bound |
| OD-W6-8b | Mechanics-dependent controls (surprise frequency, risk, pace) | Reserved for a later schema version; not shown as working controls | Expose now as guidance text (pretends mechanics exist) |
| OD-W6-9 | First catalogue (D-7 content) | Approve 4 profiles, 5 skills, 5 templates and *The Bell Beneath the Tide* for independent editorial review | Ship templates first, prepared experience later |

## 13. Convergence table (authoritative)

> **Rows amended by §16.2 (R1):** CF-2, CF-1 opening recovery, H-DUR-02/03, M05/M06, retention, LWP, OD-2 settings, H2, D-5 and payload custody. Where they differ, §16 controls.

| Issue | Owning contract | Disposition | Affects | Remaining approval / proof |
| --- | --- | --- | --- | --- |
| CF-2 launch identity | Stories receipt | §1; F1/F3 **applied in WVW-04**; F2/F4 proposed | WVW-04, WVW-04S, launch T0 | OD-W6-1; WVW-04 T03 native |
| CF-1 lifecycle | Story Play admission/publication | §2 resolved design | WVW-07/08/09 | re-review; CAM ratification |
| H-DWB-01 / CF-5 checkpoint | Story Play + Stories + LIB | §3 | WVW-07/08/09 | OD-W6-4; native history proof |
| Spoiler deferral | CAM/PLIB/FSX/SCP | §4 applied consistently | WVW-08/09, SCP skill | owner-approved; packet edit |
| packet defects (sealed digest, steps 4–6, order conflict, draft columns, cleanup) | WVW-07/08 | §2.3, §2.5, §3 | WVW-07/08 | re-review |
| H-DUR-01 / CF-11 T0 composition | Usage + Story Play | §6.3–6.4 tx-scoped cores | Usage source, step 5 | native T0 races |
| H-DUR-02 paid-result custody | Story Play step record | §6.6 (PostgreSQL, same tx as settlement) | step 5 | native ACK-loss proof |
| H-DUR-03 successor-Run transfer | Usage | gated, retained (§6.8) | — | future |
| H-DUR-04 retry identity | Usage canon | attempt = funded task (owner direction) | spending canon text | canonical amendment review |
| H-DUR-05 outcome vs clearance | Story Play | §6.6 mapping | step 5, FSX states | native matrix |
| CAM-Q6 clearance | Usage + Story Play | §6.6 step 5 | step 5 | native |
| M05 / M06 | Story Play bind | §6.5 | step 5 | native |
| CF-4 evidence | Story Play | §7.1 typed step/effect records; no generic event table | step 5, WVW-07 revisions | — |
| Retention | Story Play | §7.4 | — | OD-W6-5 |
| LWP transport | API + Story Play | §7.5 | step 5 + web | Models preview-sink amendment; native |
| D-2 | AUTHZ + Story Play | §8.3 | DWB | OD-W6-3 |
| Payload custody | DUR | §6.8 ids only | — | OD-W6-7 |
| D-3 funding | Usage/ENT | §6.9 | — | OD-W6-6 |
| OD-2 settings | Stories | §9 | WVW-04S, writer context | OD-W6-8a/b |
| CF-3/10, SCP-H1 | STO, content-packages, Stories | §10 | successor Changes | OD-W6-9 |
| H2 body bound | API | §11.3 = 176 KiB | API | unit test |
| H3 / G06 / CF-8 | AuthN, API, web, canon | §11.4 | AuthN, API, web, docs | browser proof |
| D-5 / CF-7 | Stories + Play | §11.5 | — | OD-W6-2 |
| CF-6 | — | deferred (§4) | — | — |
| PLIB H1/M3 | Story Play reads | §11.6, WVW-08 T05 | WVW-08 | native P-04 |

## 14. Proof

- **Performed:** read-only source inspection of `main` `d55b89ac9`, `implementation/domain-wave-v` `c9e0bc0df` and the WVW-04 builder tree, with exact anchors cited above. The H2 byte arithmetic is computed. The catalogue text was read in full.
- **NOT RUN:** every native PostgreSQL, Temporal, browser, joint and provider proof named in §§1.5, 2.7, 6, 7, 11. No build or test was run by this coordinator.
- **Blockers:** none for unaffected work. The packets need re-review and owner decisions OD-W6-1/4 before WVW-07 migration generation; step 5 additionally needs the existing Usage/ENT/FND acceptance and paid-call permission.

## 15. Author defense (not independent review)

> **Partly withdrawn (R1):** the "no codec" and "canon-compliant recency" defenses were wrong; see §16.

- *Is the typed step/effect record a disguised event store?* No. Both relations are required for recovery anyway (paid-result custody and the effect receipt link). The only addition for chronology is an `ordinal`. Generic `kind`/payload rows are rejected.
- *Does content-addressing add a framework?* It is one table keyed by SHA-256. Without it, per-step model inputs duplicate the growing conversation, which is the dominant storage term.
- *Does replacing `story_at_hand` change ratified behavior?* No change in effect: at-hand refreshes only at publication (R1-3). One immutable authority replaces a mutable table plus a missing history.
- *Is attempt-granular funding a weakening?* Within a task the no-replenishment rule is absolute. A new task exists only after affirmative closure and explicit new consent (owner direction), with historical expense counted.
- *Is "no codec" a silent narrowing?* It is presented as OD-W6-7. It is safe only while history carries ids and digests, which the design requires.
- *Weakest points:* the global finance advisory lock (capacity) and instruction-only invention enforcement. Both are stated, not hidden.

## 16. R1 | Response to the independent review (2026-12-06)

The independent review was ChatGPT's read-only review of `a86e04ecc` and its change audit over `5b257e62d..a86e04ecc`, as relayed by the owner. Each finding was checked against source before disposition. **Design ratification stays held.** Unaffected Wave V construction continues. The WVW-07/08 schema generation remains held.

### 16.1 Corrections

| ID | Finding | Verified against | Correction |
| --- | --- | --- | --- |
| C1 | **Temporal content boundary (High).** §6.8 claimed history carries only ids and digests while reusing the tested specimen | `packages/ai/agents/src/turn/ports.ts` (`StepRequest.instructions/messages`, `StepObservation.responseMessages`, `ToolOutcome.output`); `packages/ai/models/test/integration/durable/agent-turn.workflow.ts` (runs `runTurn` in the Workflow and passes them to Activities) | **Confirmed. Claim withdrawn.** The current candidate returns to DUR E1 §9: native data converter, authenticated encryption codec, external payload storage evaluation, failure-content control and versioning comparison. Investigation **DUR-INV-1** compares four shapes: specimen + codec; Activity-hosted loop with PostgreSQL recovery; reference-based steps (changes the ratified core); per-step resumable hybrid. Inputs: actual 1.24.0 APIs, failure converter behavior, recovery windows and spending fit. It reports before any DUR ratification. OD-W6-7 is withdrawn because it is an engineering question |
| C2 | Transfer, continue-as-new, reset, Worker Versioning and Usage-owned binding were narrowed without disclosure | DUR E1 §9 L94–98; DUR README L21 | **Confirmed. Restored** as in-scope DUR obligations. Usage keeps verifying the exact Run against the binding it recorded at open; Story Play's attempt copy is additional. Deferring any of them is a separate simplification proposal for the owner, made only after DUR-INV-1, with the lost capability named. None is proposed now |
| C3 | Exporting tx-scoped money functions breaks Usage's trusted boundary | `usage/src/index.ts` (root exports `inspectOperation` only: "trusted mutation, permits and operator commands stay package-local") | **Confirmed.** Proposed shape: a Usage-owned `@offscreen/usage/composition` subpath. Each function requires a finance-lock handle that only `lockFinance(tx)` can mint (a module-private class checked by `instanceof`), so it cannot run outside a finance-locked transaction. A lint dependency rule allows only `@offscreen/story-play` to import it. Permits remain in-process and unexported. Standalone wrappers are unchanged. This needs Usage owner review, matching DUR E1 L57 ("trusted composition, not arbitrary caller callback") |
| C4 | Paid-result custody overstated | spending canon | **Made precise.** (a) *Committed, ack lost:* `recover-step` reads the step row; no new send. (b) *Provider answered, worker died before commit:* bytes are lost; the Usage attempt stays **unknown** with the reserved maximum held; it is never released as zero, and no replacement send happens until Usage affirmatively resolves it. (c) *Timed out while the original still runs (same Run):* the step row carries the Temporal activity attempt and a fencing token claimed at T1. A recovery Activity may only read and mark `unknown`; it never releases liability or authorizes a new physical try while the original try's T2 permit was issued and not settled. A late original commit is still accepted, because it is the only send. Each case needs native proof (§16.4) |
| C5 | Claim-then-complete exposes a partially completed durable receipt | §1.3 | **Accepted; a simpler interface replaces it.** T0 takes the finance lock first, which already serializes the same actor's payer. Then: `readStoryCreation(tx, actor, key)` → replay (intent compared) or `NotAvailable` → reserve → `createStoryInTransaction(tx, actor, input)` inserts receipt and story atomically. Under READ COMMITTED a waiting duplicate's next statement sees the committed receipt and replays; a unique violation (defense in depth) aborts with 409. No claim object or incomplete receipt is ever exported. Standalone `createStory` is unchanged. Needs only F4 plus a tx-scoped create. The builder tree is local; the reviewer could not see it, and F1/F3 remain as the coordinator reported |
| C6 | Production opening can strand (High) | FSX E1 L69, L102 ("dev+play") | **Confirmed regression in my consolidation; restored.** `PUT /stories/:id/opening-start/:operationId` serves dev Start **and** production recovery after `opening_block` (funding unavailable or consent expired): *Review opening cost* → fresh quote and consent → the same unique opening slot. The foundation and story are kept; the reconciler never admits blocked foundations, and only this explicit command does. Duplicate and competing semantics as in §2.6 |
| C7 | Home recency is not canon-compliant (High) | entry-and-onboarding L20 (Continue only when exactly one story; My Stories when several) | **Confirmed; my claim was wrong.** Recommendation: **the canonical rule**, with no recency state and no derived ordering for Continue. FSX's personal last-played remains an explicit product-amendment alternative |
| C8 | Profiles' typed defaults changed (High) | profiles-and-settings L7, L36–42, L91–98; STO E2 L20 | **Confirmed; reverted to canon.** Precedence: invariants > campaign permissions > mechanical facts > explicit overrides > **profile (preset) defaults**. A profile revision may carry typed `creativeDefaults` for writer-facing controls (built-ins: `profile.json`; this needs a Storyteller revision field, as an amendment for STO review). Switching profile replaces profile defaults and shows the effective result. There are **no application taste defaults**: an unset field means "no direction given". Invention stays a campaign permission with an explicit custom-world ceiling (OD-W6-8a) |
| C9 | 64 MiB / 90-day numbers chosen without measurement | HISTORY-RETENTION-DIRECTION L35 | **Confirmed; withdrawn.** The principle is story-lifetime retention of meaningful evidence. Volumes are measured at scripted qualification (per step, attempt and story) before any number is proposed. A future cap may apply only to optional diagnostic content; recovery, finance, sealed publication and checkpoint-referenced revisions are never truncated |
| C10 | Global content-addressed table creates a cross-story lifecycle | §7.1 | **Accepted.** `story_play_content` PK `(story_id, digest)`, erased with the story, with no cross-story references. It deduplicates within a story, where the repeated-conversation volume is |
| C11 | Object-storage rationale misleading | `foundation/object-storage/src/object-storage.ts` (only `putIfAbsent`/`get`) | **Accepted.** That is a limitation of our abstraction; S3 supports delete and lifecycle. PostgreSQL is preferred because custody must commit with settlement in one transaction and bodies are expected to be small. Object storage, with delete added to the abstraction, remains the route if measurement shows large bodies |
| C12 | H2 arithmetic omitted a field | §9.1 has 1,000 + 4 × 500 guidance units, not 1,000 + 3 × 500 | **Confirmed.** Free text is 18,000 bytes, so the maximum is about 168,962 bytes. The route limit becomes **256 KiB** (a round value with margin). The maximal-body test is unchanged |
| C13 | 2 s per-connection reconcile is redundant polling | §7.5 | **Accepted.** Reconcile on (re)connect, on Redis subscriber reconnect (all local streams), and a cheap `status_ordinal` check with the 15 s heartbeat. The 2 s client polling fallback applies only without SSE |
| C14 | Frontend/API package merge not compared | FSX E1 L201–207 | **Restored:** `packages/web/{stories,story-play}` and `apps/api/src/modules/{stories,story-play}` as in FSX E1. Workbench, library and viewer package cohesion is checked at planning |
| C15 | Per-preview-batch audit disproportionate | §8.3 | **Accepted.** Audit each stream session open and each sensitive detail read, not each preview batch. Option A otherwise stands |

### 16.2 Convergence table amendments

| Issue | Disposition now | Proof / gate |
| --- | --- | --- |
| CF-2 | §16.6: finance lock → built `createStoryInTransaction`; no Stories change | native duplicate-launch race under finance lock |
| CF-1 production opening | C6 | native funding-hold → Review cost → opening |
| DUR content boundary, versioning, transfer | C1–C2: **open, DUR-INV-1** | blocks DUR ratification only |
| Usage composition | C3 | Usage owner review |
| H-DUR-02 | C4 three windows | native ACK-loss, crash-before-commit, late-activity cases |
| Retention | C9 principle; numbers after measurement | scripted qualification volumes |
| OD-2 settings | C8 canon precedence; STO revision field | STO review |
| H2 | 256 KiB | unit test |
| D-5 | canonical rule | — |

### 16.3 Owner decisions after R1 (replaces §12)

Engineering questions are no longer passed to the owner: codec and content boundary (DUR-INV-1), Usage composition (C3) and the receipt interface (C5).

| ID | Decision | Recommendation |
| --- | --- | --- |
| ~~OD-W6-1~~ | Withdrawn by §16.6: the built WVW-04 API suffices under finance-first T0 | — |
| OD-W6-2 | Home | Keep the canonical rule; personal last-played only as a later product amendment |
| OD-W6-3 | Dev inspection | A: non-prod allowlist + audited designation of own test stories, read-only |
| OD-W6-4 | Draft release keeps text; working files unmounted, revisions kept (changes WSP-E2-D3) | Approve |
| OD-W6-5 | Evidence retention principle | Story lifetime for meaningful evidence; no number until measured |
| OD-W6-6 | POC product-path funding | Sponsored cap on users' own Usage accounts, labelled; the Usage/ENT composition contract follows as design work |
| OD-W6-8a | Default invention for a custom original world | Open world, visible, preselected; explicit reference or prepared limits prevail |
| OD-W6-8b | Surprise frequency, risk permissions, pace | Reserved for a later schema version with canonical intent intact |
| OD-W6-9 | Starter catalogue | Proceed to independent editorial review (not construction) |

### 16.4 Proof added (all NOT RUN)

1. Duplicate launches race under the finance lock; one reservation results.
2. Production funding hold → Review opening cost → a single opening with no new foundation.
3. Crash after provider response and before commit: liability held unknown, no replacement send.
4. Late original Activity after timeout in the same Run: the recovery Activity cannot release or resend.
5. Measured evidence volumes at scripted qualification.
6. Failure payload content does not reach Temporal history unencrypted (DUR-INV-1 outcome).

### 16.5 DUR-INV-1 | First investigation pass (read-only, delegated; author input, not a selection)

The sources are SDK `.d.ts`/`.js` under `node_modules` at 1.24.0 and the specimen. Nothing was run.

- **Facts:**
  - `runTurn` accumulates the whole message window itself (`run-turn.ts` ~:254) and sends it on every `generateStep`. History in the specimen shape grows roughly quadratically.
  - `DataConverter.payloadCodecs` is stable.
  - `externalStorage` is `@experimental` in 1.24.0, and its retrieve context has no originating workflow identity, which confirms the FND audit.
  - `DefaultFailureConverter({encodeCommonAttributes:true})` moves message and stack into an encoded payload. Failure `type` and the `cause` chain stay visible, so failure types must be fixed and sanitized.

| Shape | Core reused | History content | Main risk |
| --- | --- | --- | --- |
| 1 Specimen + codec (± external storage) | unchanged | all content, encrypted; sizes, timing and types visible | quadratic history; key store becomes a replay dependency; experimental offload |
| 2 Activity-hosted loop, PostgreSQL resume | unchanged | ids only | one long Activity; weak per-step visibility and cancel; Temporal retries indistinguishable by the Run-only fence → needs a lease epoch |
| 3 Reference-based ports | **changes the ratified core** | ids and digests | breaks byte-counting context assembly; most work |
| 4 Workflow loop, one Activity per step loading state from PostgreSQL | unchanged **only if** the Activity can rebuild `messages` from step records; otherwise a small core split into resumable state | ids and digests | the core's `active` accumulator vs the Activity's own view must be reconciled |

**Preliminary direction for the next pass:**
- Investigate shape 4 first, and settle whether `runTurn` can run unchanged with Activity-side context reconstruction.
- If it cannot, compare a minimal resumable-core split (needing Agents owner review, since the core is ratified) with shape 2.
- Keep a codec with `encodeCommonAttributes` and sanitized failure types as defense in depth in every shape.
- Do not depend on experimental external storage.

C4(c) adopts the finding that a **lease epoch in SQL** is required in addition to the exact Run. Discriminating proofs (NOT RUN):
- a raw-history canary grep per shape;
- kill after commit before return;
- timeout with the original still running;
- replay after a core change;
- event and byte count for 10 steps × 30 KiB;
- codec round trip of a failure with `cause`/`details`.

**Unverified:**
- that codecs apply to encoded failure attributes on every path;
- the encoding of heartbeat details;
- whether the §7.1 step record can rebuild `messages` exactly.

None of this changes owner direction. Any deviation from the DUR E1 §9 selection is presented for approval after the next pass.

### 16.6 WVW-04 construction receipt and the CF-2 consequence (2026-12-06)

**Receipt (construction coordinator, not independently verified here):** `implementation/domain-wave-v` `99bc9b8db`, WVW-04 joined at `566e8972b`.

- `createStoryInTransaction(tx, actor, input)` exists. Refusals after the first write are thrown from a savepoint (`StoryCreationRefused`), so partial writes cannot commit.
- Ids are deterministic from (actor, key): `storyId` uses label `offscreen.stories.story-id.v1`.
- The receipt PK is `(actor_user_id, action, key)`. Exact canonical intent equality is authoritative; replay rechecks authority before comparing intent.
- Order: receipt lookup (no lock) → managed collection (unique serializes) → story/member → profile → sources → configuration → receipt.
- `direction` is the 24,000-unit lossless encoding (F1 applied). Claim-then-complete was not applied.

**Consequence: C5 needs no Stories change.** The joint launch T0 becomes:
1. Take the finance lock first (§1.4 lock order).
2. Call the built `createStoryInTransaction`.
3. On `created, replayed:false`, reserve initialization and admit; on `replayed:true`, skip the reservation and return the existing launch.

A concurrent duplicate waits on the finance lock until the first transaction commits. Under READ COMMITTED its receipt lookup then sees the receipt and replays, so the reservation happens exactly once. Reserving after the Stories writes is safe: the finance lock is already held, so the lock order is unchanged, and an affordability refusal rolls back the whole transaction. Launch status recovery derives `storyId` from (actor, key) and reads it, so F4 `readStoryCreation` is not needed either.

- **F2 and F4 are therefore withdrawn as Stories amendments.** The obligation moves to the step-5 T0 composition, with native proof 16.4-1.
- **OD-W6-1 is withdrawn.** No WVW-04 successor is needed for CF-2. Settings and provenance columns (§9/§10) still need a Stories successor when those designs are ratified.

**Routed, not owned here:**
- no add-member operation yet (Stories backlog);
- the migration 0004 runtime revoke tail (WVW-04 closure and release review);
- WVW-02: Mastra 1.82.0 `grep` cannot report incomplete results, and its tool falls back to an unbounded host walk when native grep throws. That is a High candidate for the WSP/FND owners and the WVW-02 coordinator, outside these six dossiers.
- **Links:** the WVW-03 links in SCP E1 were repointed to the archive on `main`. The WVW-04 links still resolve on `main` and must be repointed when `domain-wave-v` merges.
