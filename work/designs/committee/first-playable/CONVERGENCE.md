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
