# Wave VI | Shared first-playable contracts

**Standing:** current central candidate, 2026-12-06. Owned by the Wave VI central design coordinator (Claude Code) under the owner assignment of 2026-12-06.

- **Basis:** source facts inspected at `main` `678d3a522` and `implementation/domain-wave-v` `99bc9b8db` (WVW-04 Stories joined at `566e8972b`). Body storage follows the owner-ratified [STOR-INV-1](../2026-12-10--domain-capabilities/document-collections/STORAGE-INVESTIGATION.md) and the commissioned [WVW-10](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-10-text-storage/ISSUE.md) packet (`4c9a4235d`, joined `10aaebc81`).
- **Scope:** the contracts that span the six Wave VI dossiers. Each dossier's own contract lives in its current candidate (§9).
- **Status:** independently defended and ratified by the owner 2026-12-06 at `7aa286d42` (scope: design and canon promotion and construction planning). Not commissioned, not run.
- **Reviews:** verdicts are evidence bound to the revisions they reviewed, kept in the [review record](reviews/2026-12-06-independent-review.md). Changes after those revisions are covered by the focused reviews listed there.

Owner direction applied here, not re-asked:

- D-1: separate initialization and opening missions; production auto-advances; development can pause.
- D-1b / CF-11: sequential envelopes; combined affordability at Begin; initialization funds are released before the opening.
- H-DUR-04: a fresh funded attempt only after a resolved failure and new consent.
- D-3: product-path funding stays separate from the diagnostic budget; no invented credits.
- D-4: scripted model transport behind genuine boundaries.
- D-7: authored opening without AI; the development hold applies to creative initialization.
- Complete historical state and meaningful intermediate evidence are kept, including in production ([direction](story-workbench/HISTORY-RETENTION-DIRECTION.md)).
- Spoiler features are deferred for the developer POC.
- D-6: profile selection is optional.
- OD-W6-3 to OD-W6-9 (§8).
- STOR-INV-1 text storage (STOR-D1, STOR-D2, P-1, synchronous erasure), ratified 2026-12-06, and OD-W10-1, approved 2026-12-06.

## 1. Lifecycle: launch, foundation, opening, continuation

```text
genesis (no row, base 0)
  generated:  initialization admission (base 0) → attempt(s) → foundation publication  seq 1  kind=foundation (not playable)
              opening admission (base 1)        → attempt(s) → passage publication     seq 2  kind=passage, passage_ordinal 1
              continuation admission (base 2)   → attempt(s) → passage publication     seq 3  passage_ordinal 2 …
  authored:   prepared-opening admission (base 0), no attempt → passage publication     seq 1  kind=passage, ordinal 1, provenance=authored
```

- `publication.sequence = admission.base_sequence + 1`, with `UNIQUE(story_id, sequence)` and `UNIQUE(admission_id)`. Each base has one permanent slot: `UNIQUE(story_id, base_sequence)` on admission.
- `passage_ordinal` is its own column, NULL exactly when `kind = foundation`, with `UNIQUE(story_id, passage_ordinal)`. Readers, the Journal and "first scene" use the ordinal. Nothing hardcodes sequence 1 or 2.
- The playable head is the latest `kind = passage` publication. A foundation never offers a decision.

### 1.1 Admission

| Column                   | Rule                                                                                                                                                |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `purpose`                | `initialization \| opening \| continuation \| prepared-opening`                                                                                     |
| `base_sequence`          | CHECK `(purpose in ('initialization','prepared-opening')) = (base_sequence = 0)`                                                                    |
| `opening_policy`         | `continue \| hold`, non-null exactly for `initialization`. `hold` requires developer designation at launch ([DWB](story-workbench/E2-CANDIDATE.md)) |
| `opening_block`          | `NULL \| funding_unavailable \| consent_expired`, initialization only. Durable state meaning "foundation ready, opening not admitted"               |
| `chosen_option_ordinal`  | non-null exactly for `continuation`: the offered intention chosen from the base publication                                                         |
| `configuration_revision` | the Stories revision captured at admission                                                                                                          |

Base-kind integrity: an opening requires a `foundation` base and a continuation requires a `passage` base. This is checked in the admitting transaction under the story root lock. It is also enforced by a composite FK `(story_id, base_sequence, base_kind) → story_publication(story_id, sequence, kind)`; `base_kind` is NULL for base 0.

### 1.2 Attempt

An attempt has:

- `status`, which includes `held` for an unknown outcome that blocks the slot until resolved;
- `sealed_digest`, `recovery_ref`, `started_at` and `terminal_at`;
- the execution and finance columns owned by [DUR](durable-agent-execution/E2-CANDIDATE.md).

An authored prepared opening has **no attempt** (D-7).

### 1.3 Advancing from foundation to opening

- **Production:** after the foundation commits, the initialization Workflow runs an `admitOpening` Activity. It is the finance-first opening transaction of §2, under the opening consent given at Begin, which must still be valid. It succeeds as opening admission + attempt, or refuses by setting `opening_block`; the foundation is always kept. The DUR reconciler repairs process death between the two. GET and SSE never admit.
- **Recovery from `opening_block` (production and development):**
  1. The player chooses **Review opening cost** and gets a fresh quote.
  2. The player consents again.
  3. `PUT /api/stories/:id/opening-start/:operationId` admits the same unique opening slot.
  4. The foundation is never regenerated and no new story is created.
  5. The reconciler never admits a blocked foundation; only this explicit command does.
- **Development hold:** `opening_policy = hold` stops after the foundation. The same `opening-start` command with a fresh quote and consent continues.
- **Duplicates:** a repeated command key replays its receipt. Different keys compete for the single slot; the loser reads the current state and never pays.
- **Authored prepared opening:** no hold (D-7).

## 2. Commands, launch identity and the finance-first transaction

### 2.1 Command receipts

Every Story Play command (launch, decision, opening start, retry) has one receipt row:
`story_play_command(actor_user_id, command_key, kind, intent TEXT, intent_digest, story_id, admission_id, attempt_id, created_at)`, PK `(actor_user_id, command_key)`.

- `intent` is the **complete** canonical command intent as escaped canonical JSON text. Exact string equality is authoritative; the digest is only a fast path. Free-text fields (premise, direction, chosen intention text) appear as content digests with their bodies in `story_play_content` (§4.1), so erasure reaches them without changing replay equality.
- For a launch, the intent contains:
  - the selection (custom premise, template pin or prepared pin);
  - profile pin;
  - reference editions;
  - creative settings;
  - `opening_policy`;
  - the inspection request;
  - the quote token digest;
  - phase caps;
  - consent.
- Stories keeps its own receipt for its own scope: title, profile, direction and references. That receipt is not the launch identity. Two launches with identical story content but different policy or consent are different commands.

### 2.2 Launch transaction (T0)

One native transaction at READ COMMITTED, opened by Usage's `financeTransaction` ([DUR §5](durable-agent-execution/E2-CANDIDATE.md#5-usage-composition)), which takes the finance lock and passes the composed body a handle valid only inside that transaction. The order follows the canonical financial lock classes in [spending and entitlements](../../../../../docs/technical/platform/spending-and-entitlements.md): finance lock, then actor and payer, then resources, then grant and policy, with Story Play rows last.

```text
Usage.financeTransaction(db, async (tx, fin) => {          Usage-owned: READ COMMITTED, finance lock 714092631, lock_timeout 1s
1  (lock taken by financeTransaction before the body)
2  Usage.lockActorAndPayer(tx, fin, actor)                  actor/delegation, payer association; current reads
2b pg_advisory_xact_lock(STORY_COMMAND_LOCK_CLASS, hashtext(actor || launchId))   command-key serialization (two-int form)
3  Story Play: story_play_command(actor, launchId)?
     present → requireCurrentParticipant(read) or 404; exact intent equal → replay 202; else 409 operation-conflict
4  verify quote token (HMAC, bound to actor, launchId, selection digest, phase caps); expiresAt > clock_timestamp()
5  Stories.createStoryInTransaction(tx, actor, storyInput, key = launchId)
     created & !replayed → continue
     replayed → the winner has committed (Stories serialized on its unique key): re-read story_play_command(actor, launchId);
                present and intent equal → replay its 202; present and different → 409; absent → 409 (Stories creation without a launch)
     every refusal throws StoryCreationRefused from a savepoint → whole transaction rolls back
5b shared story content scope lock for the new story; premise and other free-text intent bodies inserted as content
6  Usage (fin): discover platform and account policy, combined affordability (initialization + opening), open the initialization envelope   grant/policy class
7  Story Play: initialization admission, attempt (start pending), command receipt
})                                                          fin is invalid after the body; a failure after it is commitUnknown
8  commit → 202 {launchId, storyId, statusUrl}; Workflow start after commit (DUR)
```

- **Duplicates:** a concurrent duplicate waits at the command-key lock (2b). Once it gets it, the receipt lookup at step 3 sees the committed receipt and replays, so exactly one operation envelope exists. T0 writes no physical reservation; the first one is made by T1 of the first generation step ([DUR §7.1](durable-agent-execution/E2-CANDIDATE.md#71-generation-step)).
- **Lock order:** the Stories writes in step 5 create new rows; the only existing roots locked are the profile and the source collections, which are resources. Opening the envelope in step 6 then reads grant and policy last, as canon requires. Money policy is platform and account only; the story id attributes expense.
- **Usage composition:** steps 1, 2 and 6 use the Usage-owned `financeTransaction` and its transaction-scoped functions ([DUR §5](durable-agent-execution/E2-CANDIDATE.md#5-usage-composition)), accepted by the Usage counterpart review; native proof is in §10.
- **Status recovery:** `GET /api/stories/launches/:launchId` reads `story_play_command` by `(actor, launchId)`, then runs `requireCurrentParticipant(read)` on its story, then reports the admission and attempt state (200). A missing or foreign launch gets an identical 404. No Stories export is needed.
- **Conclusive absence** is proven by a lock, not a timer. After step 2, T0 takes the step 2b command-key lock and only then checks the quote's `expiresAt` against `clock_timestamp()` on the primary (step 4); an expired quote refuses. The status GET may carry the original quote token in `X-Offscreen-Quote`. If no receipt exists, the GET verifies the token (HMAC, actor, `commandKey = launchId`), then, in its own READ COMMITTED transaction on the current primary, takes the same advisory lock with `lock_timeout = 2s` (a timeout answers `launch_unknown`), requires `clock_timestamp() > expiresAt` in a later statement, and re-reads the receipt in a separate statement after the lock is held. **Each launch id has exactly one quote:** `POST /stories/launch-quotes` mints the `launchId` server-side inside the token, and a re-quote mints a new id. No second token with a later expiry can exist for the same key. Every T0 for that key then either still holds the lock (the GET waits until it commits or rolls back, including a slow commit), has already finished (its receipt is visible or it rolled back), or takes the lock later and refuses at its expiry check. Absence under those conditions answers 404 `launch_not_admitted`, the only 404 that proves non-admission. Otherwise the answer is 404 `launch_unknown` with `certainAfter = expiresAt`; an invalid token, or one signed by a key that has rotated out, also answers `launch_unknown`. The GET checks `expiresAt` before taking the lock and skips the lock while the quote is unexpired, so it never delays a T0; the route is rate-limited. **Preconditions:** a single writable primary with fenced demotion and synchronous commit for these transactions, and a slewed (never stepped back) clock on the primary; these are database operating requirements for the DB owner. The lock key is only a serialization point: the two-int form cannot meet the finance key, and a hash collision only adds waiting. The advisory lock sits after actor and payer and before resources in the canonical class order, and the GET holds nothing else, so no cycle is possible. `transaction_timeout` stays an operational guard, not part of the proof; its FATAL disconnect is reported to the client as unknown.
- **Quote token handling:** the quote lifetime is the config value `STORY_QUOTE_TTL` (default and maximum 10 minutes). The HMAC key rotates with the previous key kept for at least one quote lifetime. `X-Offscreen-Quote` is redacted from logs, traces and APM, and the response is `no-store`. A GET without the token can never prove absence: after a lost tab or session, the player relies on Home's server projection, which lists every committed launch.
- **Without a provider** (WVW-07 until step 5), the transaction has steps 2b, 3, 4, 5 and 7, and there is no finance lock. Two identical concurrent launches serialize at step 2b, so the second sees the committed receipt at step 3 and replays the same 202. If the command-key lock is ever absent (for example, a test calling Stories directly), Stories still serializes on its own unique key and returns `replayed`, and the loser re-reads the command receipt and replays. Either way, identical commands recover the same completed launch and never conflict. Database uniqueness alone guarantees one story and one admission.

### 2.3 Other commands

Each command runs the same steps 1–2 and the command-key lock (2b) on its operation id, then its receipt lookup, then the authority check, then its specific checks, then its operation envelope, then its admission or attempt, then the receipt:

| Command       | Route                                             | Specific checks                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decision      | `PUT /api/stories/:id/decisions/:operationId`     | `requireCurrentParticipant(play)`; `expectedPublicationId` is the playable head; `optionOrdinal` is one of its offered intentions; the base slot is free                                                                                                                                                                                                                                                                                                 |
| Opening start | `PUT /api/stories/:id/opening-start/:operationId` | the foundation is the head; the policy is `hold` or `opening_block` is set; the opening slot is free                                                                                                                                                                                                                                                                                                                                                     |
| Retry         | `PUT /api/stories/:id/retries/:operationId`       | the predecessor is `failed_known`, with every DUR clearance predicate re-verified under lock. The new attempt goes on the same admission with the same capture, as a new Usage task with its own envelope under the new consent ([DUR §8](durable-agent-execution/E2-CANDIDATE.md#8-outcomes-clearance-publication-and-retry)); earlier expense stays settled and counted against the account and platform caps. Never automatic; `held` never qualifies |

Quotes come from `POST /api/stories/launch-quotes` (launch; it also mints the `launchId`) and `POST /api/stories/:id/quotes {purpose}` (decision, opening start, retry). The quote token is a server HMAC-signed `{v, actorId, commandKey, purpose, selectionDigest, phaseCaps, priceDigest, route, expiresAt}`. A prepared launch has no provider expense and no financial operation: its quote is signed with zero caps and a null `priceDigest` and `route`; every other quote has positive caps, a price digest and a route. It is bound to one command key; idempotency comes from the command receipt, not from the token, and no quote table is needed. It is distinct from Usage's physical wire quote.

## 3. Publication and the historical checkpoint

Principle: **reference immutable owner state; record only what would otherwise be lost.** There is no per-scene corpus copy and no event sourcing.

### 3.1 Terminal proposal and publication

- **The `submit_proposal` schema depends on the mission purpose** and is bound when the terminal tool is bound:
  - `initialization` takes `{changes, privateRetain, releaseDrafts}`, with no passage and no intentions;
  - `opening` and `continuation` take `{passage, changes, offeredIntentions (1..4), privateRetain, releaseDrafts}`.
- **Mission context:**
  - initialization receives the premise, effective settings and references;
  - the opening receives the committed foundation edition and the premise;
  - a continuation receives the last passage and the exact chosen intention.
- **`story_publication` columns:** `kind (foundation|passage)`, `provenance (generated|authored)`, `passage_ordinal`, `effective_configuration_revision` and `prepared_release` (key, version, digest; non-null exactly when authored).
- **CHECK constraints:**
  - a foundation has NULL passage columns, offered intentions and ordinal;
  - a passage has all of them non-null;
  - `provenance = generated` exactly when `attempt_id` is not null.
- **`story_publication_document(publication_id, document_id, version_id, role)`** gives exact publication identity, the document association, and immutable passage protection (`role = passage`).
- **One private write body with two admission predicates:**
  - `commitPublication(tx, …)` is the body.
  - `publishAttempt` calls it for generated work: a sealed attempt, the exact executor, the digest, and DUR clearance.
  - `publishPreparedOpening` calls it for authored work: server-verified release bytes, the base-0 slot, no attempt, no Usage operation, and no fabricated Run, seal or settlement.
  - Neither is exported before its own gate.

### 3.2 `commitPublication` order

This order resolves the three conflicting orders in the Wave V packets:

- CHANGE L60–67 puts the edition before the attempt;
- README L104 puts the attempt before the edition;
- PD-14 puts the attempt after the edition, and steps 4–6 were missing.

The ratified lock order decides it: story root → member → collection roots → Play attempt → working set.

1. Story root `FOR NO KEY UPDATE` (publications serialize per story; FK inserts referencing the story are not blocked), then `requireCurrentParticipant` (member row `FOR SHARE`), then the shared story content scope lock (§4.1). Collections takes no content scope lock until a lawful-erasure Change adds one; it would then sit inside `commitEdit`, after the story scope lock and before the collection root.
2. Replay: if a publication already exists for this `admission_id`, return it. This happens before the stale-base check, and because of step 1 a concurrent second publisher for the same admission replays instead of failing.
3. Read `story.current_configuration_revision` into `effective_configuration_revision`.
4. `commitManagedEdition(tx, …)` (managed collection root).
5. Attempt `FOR UPDATE`: sealed, exact executor, `sealed_digest` matches what was prepared (generated work only).
6. Insert `story_publication` and `story_publication_document`.
7. At-hand rows (§3.2 table).
8. Retained drafts: create rows from `privateRetain`; set `released_at_sequence` for `releaseDrafts`.
9. Mark the attempt `published` and the working set `settled`.

For generated work, a finance-first clearance read precedes step 1 (DUR). Publication makes no financial write.

| Historical fact at publication _p_            | Source of truth                                                                                                                                                                                                                                          |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Passage, supporting versions, edition         | LIB immutable bodies and membership intervals; `story_publication_document`                                                                                                                                                                              |
| Lineage, base, admission, attempt, provenance | `story_publication`, admission, attempt                                                                                                                                                                                                                  |
| Offered intentions and the choice made        | `offered_intentions` on _p_; `chosen_option_ordinal` on the next admission                                                                                                                                                                               |
| Configuration that created _p_                | admission `configuration_revision`. This is an immutable Stories revision, which in turn pins the profile revision, skill versions and reference editions                                                                                                |
| Effective configuration at the boundary       | `story_publication.effective_configuration_revision` (step 3)                                                                                                                                                                                            |
| Documents at hand after _p_                   | `story_publication_at_hand(publication_id, ordinal, scope, document_id, version_id)`: at most 20 immutable rows. The latest publication's rows are the current set, and there is no mutable at-hand table                                                |
| Retained private drafts after _p_             | `story_retained_draft(id, story_id, path, content_digest, created_at_sequence, released_at_sequence NULL)`, the body held once in `story_play_content`. A draft belongs to _p_ when created ≤ _p_ < released                                             |
| Intermediate working revisions                | `story_play_working_revision(working_file_id, revision_seq, state, content_digest)`, the body held once in `story_play_content`, append-only and written in the same transaction as each working mutation. `working_file` points at its current revision |

### 3.3 Drafts, working files and fork (owner direction OD-W6-4)

- **Release** unmounts a draft from future missions; its bytes stay, for history and fork.
- **Erase** (lawful or security withdrawal) is a separate Story Play owner operation, `eraseContent(storyId, digest)`, and the single fan-out:
  - Every body in a story lives once in `story_play_content(story_id, digest)`: drafts, working revisions, tool inputs and results, model inputs and outputs, and copies of adopted-reference text. The operation takes a reference (draft, working revision, step or effect) and resolves its digest; erasure is of the bytes, so every reference to that digest in the story reads as erased. It follows the ratified single-transaction procedure ([STOR-INV-1 §7.1](../2026-12-10--domain-capabilities/document-collections/STORAGE-INVESTIGATION.md#71-shape-and-rules)): a new transaction whose first statement is the **exclusive** story content scope lock; then every affected attempt (`FOR NO KEY UPDATE`, in id order) and working set (in id order); then content rows ancestor-first (base, target, live direct dependents in digest order, at most K = 16); each dependent is re-encoded against the base or as a full frame; the target's `payload` and `base_digest` are nulled and `erased_at` set. The tombstone is story-scoped and never resurrected: a later insert of the same digest never writes bytes into it, and a writer of an erased digest is refused `content-erased`. Every referencing row keeps its digest and reads as an honest gap ("erased"); nothing is substituted, including in fork. `eraseContent` never runs inside a transaction that already holds domain or content locks, including the reconciler's `erasure_pending` bookkeeping.
  - Erasure wins over `class`: an authoritative body is erased like any other. Financial and recovery records keep digests, charges and states, never bytes, so settlement does not depend on the body. A step whose result was erased reads as erased, and an attempt still running is handled by `erasure_pending` below.
  - When LIB withdraws an adopted source, it invokes `eraseContent` for each consuming story association at that edition, one transaction per story in ascending story id, idempotent and resumable from the withdrawal operation's durable record. No erasure transaction holds two scope locks. Collections has no withdrawal or erasure operation today (WVW-10 excludes it); this fan-out is owned by the future Collections lawful-withdrawal Change, and no Wave VI surface promises archive erasure before it exists.
  - Temporal: closed executions of the story are deleted at once ([DUR §9](durable-agent-execution/E2-CANDIDATE.md#9-temporal-history-content-payloads-versioning-and-run-transfer-dur-inv-1-concluded)). An open attempt is never terminated by erasure while a paid effect may be in flight: erasure records `erasure_pending` on the attempt, cancellation is requested, and the reconciler deletes the execution once the attempt is closed or `held`. Usage custody is unaffected. Claim blobs expire within DUR's lifecycle bound.
  - **Invoking authority:** the player-data-lifecycle owner (canon open at [security and trust boundaries](../../../../../docs/technical/platform/security-and-trust-boundaries.md#what-this-page-does-not-grant)) and LIB withdrawal. No other caller.
  - Published passages and supporting documents live in LIB editions and follow LIB's withdrawal semantics; this operation does not rewrite publications.
- The draft capacity of 32 drafts / 8 MiB counts active drafts only.
- **After settlement** the working set is unmounted: no further reads or writes. Receipts and revisions stay. This replaces WSP-E2-D3's "remove working bodies after settlement".
- **Fork** is not built in Wave V or Wave VI (WVW-09 has no fork); the checkpoint retains everything below so it can be. Fork takes `(story_id, sequence)`. It copies the checkpoint's content closure (every referenced digest and its base ancestry) into the new story bases-first, erased digests as tombstones, which preserves invariant I-1 (no row with live bytes has an erased base). It creates a new story, member, collection and receipts, re-acquires references under current authority, and inherits no reservation, attempt, grant or executable choice. Copying the managed collection's documents with their per-version identity needs a Collections copy operation that does not exist (`copyCollection` is excluded from WVW-10); it is owned by the future fork Change together with Collections, and replaying history as one edition is not acceptable. Historical navigation never admits anything.

## 4. Execution evidence and retention

### 4.1 Records (Story Play)

Paid-result recovery needs a durable per-step result and a per-effect receipt anyway. Making those two typed records complete gives the chronology for live progress ([LWP](live-writer-progress/E2-CANDIDATE.md)) and inspection ([DWB](story-workbench/E2-CANDIDATE.md)), with no generic observation table.

| Relation                 | Key / order                                                                                                                                                              | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `story_play_step`        | PK `(attempt_id, step_id, logical_attempt_id)`; `ordinal` from `attempt.next_event_ordinal` under the attempt lock; `turn_id`; `parent_effect_key` for research children | `status (reserved \| dispatched \| answer \| proposals \| refused \| failed \| unknown \| cancelled)`, where `reserved` is written in T1, `dispatched` in T2 before the permit is minted, and the final status in transaction B ([DUR §7.1](durable-agent-execution/E2-CANDIDATE.md#71-generation-step)), `usage_attempt_id`, `input_manifest`, `result_digest`, token and expense summary copied from Usage observation ids, timestamps. `input_manifest` holds the ordered content digests of instructions, messages and exposed tools, plus route and options, labelled "normalized, not byte-exact wire"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `story_play_tool_effect` | PK `(attempt_id, effect_key)`; `ordinal`                                                                                                                                 | `tool_name`, `tool_version`, `input_digest`, `effective_input_digest`, `status`, `receipt_ref`, `served_observations` (`{scope, document_id, revision, range}`), `result_digest`, timestamps. `status` is one of `reserved \| not_invoked \| invoked \| ok \| recoverable \| denied \| failed \| unknown \| cancelled`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `story_play_content`     | PK `(story_id, digest)`; index `(story_id, base_digest)`                                                                                                                 | `media_type`, `byte_length`, `encoding (raw \| zstd \| zstd-delta)`, `base_digest` (same-story FK, NO ACTION; NULL for a full frame and for a tombstone), `depth`, `chain_bytes` (both upper bounds), `payload bytea` (NULL once erased), `erased_at`, `class (authoritative \| optional)`, where any authoritative reference sets `authoritative` (upgrade-only) and it is never downgraded. Physical encoding, chain policy and codec are [STOR-INV-1 §7.1](../2026-12-10--domain-capabilities/document-collections/STORAGE-INVESTIGATION.md#71-shape-and-rules) with `@offscreen/text-versioning`: a delta's base is the previous working revision of the same file; content with no logical parent (model inputs and outputs, tool results, evidence, sealed passages) is a full zstd frame. A delta's base is at least as strong as the row (authoritative only on authoritative); an upgrade that leaves a delta on an optional base re-encodes the row as a full frame in the same transaction. Runtime `UPDATE` is granted only on the encoding columns, `payload`, `erased_at` and `class`; rows are otherwise insert-only. The story's single body store, shared by drafts, working revisions and evidence; deduplicated within a story, erased with the story, never referenced across stories |

- The following are distinct recorded values, never inferred from one another:
  - reserved vs invoked;
  - a proposal vs an executed effect;
  - `failed_known` vs financial clearance;
  - a recovered receipt vs a second invocation.
- A refused mixed batch records each effect as `not_invoked`.
- A missing row is shown as **not recorded**, never as "no effect".
- Explicit plans and scratch are working revisions. Hidden reasoning is never captured.
- **Ordinals:** the attempt row lock that allocates `ordinal` is held until the writing transaction commits, so allocation order equals visibility order and replay by `after=<ordinal>` never skips a lower ordinal written concurrently. Working revisions allocate `revision_seq` the same way.
- **Content class:** model outputs, tool results, working-revision and draft bodies are `authoritative`. Model inputs (`input_manifest` bodies) are `optional`. Only rows still `optional` (referenced by nothing authoritative) may ever fall under a measured capacity limit (§4.4), and that removal uses the erasure procedure (§3.3), never a plain null.
- **Content scope lock.** Every transaction that inserts, upserts, upgrades or copies a story's content rows takes the **shared** story content scope lock `(CONTENT_SCOPE_LOCK_CLASS, hashtext(story_id))` after the finance, actor/payer and command-key locks and before its first Story Play domain row lock (attempt, then working set). A launch takes it right after creating the story. A Play read's effect transaction is a writer (its tool result is a content row); read-data transactions write nothing and take no scope lock. Content rows a writer locks (bases, existing upsert targets) are locked in one statement in ascending digest order. A writer may hold several shared scope locks, always story before collection; no erasure or fan-out transaction holds two scope locks.
- **Reads** of a revision decode its chain (one recursive query, at most 33 rows, digest verified). A missing or erased base or a mismatch is `corrupt`, never substituted; a saturated codec is `busy` to the caller's existing retry path.

### 4.2 Capture points

| Fact                                | Captured by           | When                                                                                                                                                                                                  |
| ----------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model input supplied                | generation step       | before the send: optional content rows, then the `reserved` step row with `input_manifest` in T1 ([DUR §7.1](durable-agent-execution/E2-CANDIDATE.md#71-generation-step))                             |
| Model output, usage                 | generation step       | result bytes as an optional row first; promotion to authoritative, the step's `result_digest` and Usage settlement in one transaction B, with liveness checked under the shared scope lock (DUR §7.1) |
| Tool input, result, served versions | tool step             | in the same transaction as the working receipt                                                                                                                                                        |
| Intermediate file revisions         | working mutation      | each committed mutation (§3.2)                                                                                                                                                                        |
| Seal, publication, selected changes | existing transactions | attempt `sealed_digest`, publication rows                                                                                                                                                             |

### 4.3 Data classes and storage

| Class                           | Store                                                  | Lifetime                                                                                  |
| ------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| 1 Historical story checkpoints  | §3                                                     | story lifetime                                                                            |
| 2 Meaningful execution evidence | §4.1 and working revisions                             | story lifetime (owner direction OD-W6-5); optional-evidence limits only after measurement |
| 3 Operational telemetry         | OTel, logs, Temporal history (encrypted payloads, DUR) | operational policy; Temporal namespace retention; never product evidence                  |
| 4 Delivery replay               | none of its own: SSE replays class 2 rows by ordinal   | while class 2 rows exist                                                                  |
| 5 Ephemeral preview             | in-process handoff and Redis Pub/Sub                   | none                                                                                      |

**Why PostgreSQL for classes 1–2** ([STOR-INV-1](../2026-12-10--domain-capabilities/document-collections/STORAGE-INVESTIGATION.md), owner-ratified 2026-12-06):

- Paid-result custody must commit in the same transaction as Usage settlement; encoding happens before the transaction and the insert inside it, so capture never fails for physical reasons.
- Bounded zstd delta chains store revision history at 4–73× below its logical size, where full bodies compressed only 1.05–1.55×.
- Story-scoped erasure of Story Play content is a bounded single transaction. Whole-story deletion is not provided by the current implementation; its authority and mechanism remain unresolved behind the player-data-lifecycle gate.

The ratified growth route, if cold history ever dominates cost, moves sealed chains to immutable object-storage segments behind the same reader with no logical change ([STOR-INV-1 §7.2](../2026-12-10--domain-capabilities/document-collections/STORAGE-INVESTIGATION.md#72-operating-limits-saturation-and-growth-initial-engineering-policy)).

### 4.4 Retention (owner direction OD-W6-5)

- **Principle:** meaningful evidence is kept for the story's lifetime, in development and production. It is erased with the story or by lawful erasure.
- **No numerical limit is proposed yet.** Volumes are measured at the first scripted qualification (per step, attempt and story) before any capacity limit is set. A limit may apply only to `optional` content (§4.1) and must record a truncation marker.
- **Never truncated or purged by any limit:**
  - recovery evidence;
  - finance records;
  - sealed publications;
  - checkpoint-referenced revisions;
  - unresolved obligations.
- Retention grants no access: production raw diagnostic access stays unauthorized ([DWB](story-workbench/E2-CANDIDATE.md)).

## 5. Creative settings

Product canon: [profiles and settings](../../../../../docs/product/storyteller/profiles-and-settings.md) L7, L21–118.

- The application supplies **no taste defaults**.
- Profiles contribute **typed creative profile defaults**.
- Precedence: application invariants > campaign permissions > applicable mechanical facts > explicit player overrides > profile (preset) defaults.

### 5.1 Persisted shape

- **Stories:** `story_configuration.creative_settings jsonb NOT NULL` holds explicit overrides and campaign choices, under a closed, NUL-free schema with `settings_schema_version = 1`.
- **Storyteller:** each profile revision may carry typed `creativeDefaults` covering the writer-facing fields below. Built-ins carry them in `profile.json`.
- The **effective settings** are resolved at admission and captured verbatim with the admission's configuration revision.

```ts
type WriterFacingSettingsV1 = {           // profile defaults and player overrides share this shape; every field optional
  tone?:                { tags: string[/*≤8, ≤40 units*/]; guidance?: string /*≤1000*/ };
  activityEmphasis?:    { ordered: string[/*≤6 free tags, ≤40 units*/]; guidance?: string /*≤500*/ };
  dramaticRhythm?:      { policy: 'quiet' | 'balanced' | 'eventful'; guidance?: string /*≤500*/ };
  narrativeInitiative?: { policy: 'respond' | 'cultivate' | 'directed' | 'none'; guidance?: string /*≤500*/ };
  surpriseCharacter?:   { guidance?: string /*≤500*/ };
};
type CampaignPermissionsV1 = {
  invention: Record<'characters'|'places'|'groups'|'worldElements'|'history', 'reference-only' | 'compatible-additions' | 'broad'>;
  inventionCeiling: same shape;           // custom world: explicit at creation; prepared start: the release maximum
  inventionPreset: 'canon-bound' | 'grounded-expansion' | 'open-world' | 'custom';
  locks: string[/*≤16, ≤64 ASCII*/];      // prepared release metadata only; never in a client body
};
```

- **Rules:**
  - `invention[d] ≤ inventionCeiling[d]` in every domain.
  - A locked field equals the release value.
  - Typed conflicts are refused (422).
  - An unset writer-facing field means "no direction given"; nothing is inferred from profile Markdown.
- **Customize shows the effective result:** profile defaults, overrides and permissions together. Switching profile replaces the profile defaults and shows the new result before saving.
- **Changes:** saving creates an immutable revision. Each admission captures its revision, so work already in flight keeps its settings.
- **Writer context:**
  - The writer instruction includes a labelled `creative-settings` data block holding the effective values.
  - Invention permission is enforced by instruction, not by an automated validator, in v1. The workbench makes adherence inspectable.
- **Mechanics-dependent controls:** surprise frequency, risk permissions and pace keep their canonical semantics and are reserved for a later schema version (owner direction OD-W6-8b). They are not shown as working controls.
- **Custom world default invention preset:** `open-world`, visible and preselected in Customize; explicit reference, prepared-release and owner limits prevail (owner direction OD-W6-8a).
- **Owner amendments:** Stories adds the settings and provenance columns (§5, §7); Storyteller adds the profile revision field.

## 6. Developer POC scope: spoiler deferral

| Owner      | Excluded from the POC                                                                                                                                                     | Kept                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| WVW-08     | `story_publication_document.disclosure` and its CHECK; `disclosure.ts` and its tests; the proposal `disclosure?` field; `showSpoilers`; the `{hidden:true}` archive shape | exact publication document identity and passage protection |
| WVW-09     | `c.md` as spoiler (L17), the disclosure assertion (L36)                                                                                                                   | all other corpus assertions                                |
| FSX / PLIB | spoiler preference, `show_spoilers` member column, reveal UX                                                                                                              | the archive without reveal                                 |
| SCP        | the `develop-corpus` spoiler-marking sentence                                                                                                                             | the rest of the skill                                      |
| CAM canon  | records that CAM E2 §1b disclosure is deferred for the POC                                                                                                                | its rule text as future intent                             |

The unfiltered archive is restricted to the development POC deployment and enforced by configuration that cannot be enabled in production ([PLIB §2.2](product-library/E2-CANDIDATE.md#22-story-archive-secondary-to-play)). Before any production archive activation, a later evolution adds a nullable class column and decides how unclassified POC history is treated.

## 7. Wave V provider-free construction boundary

The provider-free part of §1–§4 is planned in the amended [WVW-07/08/09 packets](../2026-12-10--domain-capabilities/implementation/EPIC.md#wave-vi-shared-contracts):

- WVW-07 owns admission, working custody and content.
- WVW-08 owns publication, the admission-to-publication FKs, drafts, at-hand and archive.
- WVW-09 is the native joint proof.

**Text storage (owner ratification 2026-12-06):** [STOR-INV-1](../2026-12-10--domain-capabilities/document-collections/STORAGE-INVESTIGATION.md) selects the physical encoding above (§3.3, §4.1, §4.3). WVW-07/08 body work depends on [WVW-10](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-10-text-storage/ISSUE.md) (shared codec and Collections storage) joining first; it stays held until then and until the amended packets pass their focused review. Grep safety (WVW-07 T05 executor and tool) and the WVW-07 relations, fence and effect records (T01, T02 fence, T04) do not depend on it; admission (T02) stores free-text intent fields as content and therefore does.

The packets own the task-level detail. Their release does not wait for ratification of the other Wave VI designs. **WVW-04 needs no amendment** (§2.2). The settings and provenance columns go to a Stories successor after ratification (§5, [SCP](starter-content/E2-CANDIDATE.md)).

## 8. Owner decisions

The owner approved these directions on 2026-12-06. They are direction approvals, not architecture ratification or construction authorization. Each is applied in its owning text.

| ID       | Direction                                                                                                                                                                                         | Owning text                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| OD-W6-3  | Restricted, audited, read-only developer inspection of designated own test stories, in non-production only. Future production administration stays separately owned                               | [DWB](story-workbench/E2-CANDIDATE.md)                                                     |
| OD-W6-4  | Retain released drafts and intermediate working revisions. Unmounting and releasing never erase historical content                                                                                | §3.3                                                                                       |
| OD-W6-5  | Retain meaningful execution evidence for the story's lifetime. Optional-evidence capacity limits come from measurement                                                                            | §4.4                                                                                       |
| OD-W6-6  | Genuine, labelled, operator-sponsored product allowances on individual users' Usage accounts, separate from internal diagnostic budgets. The accounting and entitlement contracts are design work | [DUR §10](durable-agent-execution/E2-CANDIDATE.md#10-funding-and-the-scripted-environment) |
| OD-W6-8a | Open-world invention is the visible default for original custom worlds, subject to explicit constraints                                                                                           | §5                                                                                         |
| OD-W6-8b | Surprise frequency, risk permissions and pace are deferred, with their intended semantics preserved                                                                                               | §5                                                                                         |
| OD-W6-9  | The starter catalogue, including the prepared experience, proceeds to independent editorial review                                                                                                | [SCP](starter-content/E2-CANDIDATE.md)                                                     |

**Owner decision OD-W6-10.** A worker crash after a paid send but before the provider's response headers leaves no provider effect id. Under canon the reservation stays held. Usage also permits only one potentially sent physical attempt per lane (canon L31), so that attempt **blocks every new paid send on its lane, for every user**, until an operator settles it through `reconcile_attempt` with a unique matching generation id from the provider's activity record. Where no such id or affirmative nonexecution proof exists, canon leaves no release and the lane stays held indefinitely; funded activation requires a named operator runbook for that case ([DUR §7.2](durable-agent-execution/E2-CANDIDATE.md#72-failure-windows-and-the-usage-attempt-as-the-fence)). This is rare, because deploys drain gracefully and the effect id is recorded at the first response byte, but it is not prevented.

- **A (current direction H-DUR-04):** the story's attempt stays `held` until the operator resolves it and any incident is acknowledged; then the ordinary retry is offered with new consent.
- **B (preserved alternative):** the player may start a fresh funded attempt while the old reservation stays held and counted, under these conditions: the original execution has permanently lost authority to mutate or publish (`abandoned_held`, which never satisfies `failed_known` or publication clearance); every nonfinancial effect is resolved or fenced; the original liability stays fully counted; the fresh attempt needs new consent and available funds; a late transaction B or operator settlement is still accepted without resurrecting the abandoned execution. Eligibility is state-based, never a timer alone.
- **Recommendation: no decision now; keep A.** While lanes are single-flight, a fresh attempt cannot dispatch until the lane is resolved, and resolving the lane (with incident acknowledgement) also resolves the attempt, after which A already offers the retry. B gives the player nothing while lanes are single-flight; it becomes meaningful once Usage selects per-lane concurrency (DUR §7.2). OD-W6-10 is therefore decided together with that Usage selection, before multi-user funded activation.

- Home follows its existing product contract: Continue when exactly one story exists, otherwise My Stories ([entry and onboarding](../../../../../docs/product/experience/entry-and-onboarding.md) L20).
- Temporal follows the owner's standard-first direction: established Temporal practice for production agents, not physical exclusion of narrative payloads as a product requirement ([DUR §9](durable-agent-execution/E2-CANDIDATE.md)).
- OD-W6-10 is deferred to the Usage lane-concurrency selection; no product decision blocks ratification. Engineering questions stay with design and review.

## 9. Convergence status

All six candidates and these shared contracts have independent review verdicts of DEFENDED ([review record](reviews/2026-12-06-independent-review.md)): A (FSX, PLIB), B (DUR and shared execution), C (DWB, LWP, evidence) and D (SCP catalogue). The storage reconciliation passed a focused review. Counterpart reviews by Usage/Entitlements, Models/Agents and Storyteller/Stories/Collections, and a storage and security impact review, accepted with conditions on 2026-12-06; their corrections are applied in place at this revision. The owner ratified the set on 2026-12-06 at `7aa286d42` for design and canon promotion and construction planning; construction dispatch, implementation integration, paid calls, funded activation, Usage lane concurrency, OD-W6-10, fork and Collections withdrawal are outside that ratification.

| Topic                                           | Owner                                          | Review                                | Remaining gates                                                                                                                                                                                                                                        |
| ----------------------------------------------- | ---------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lifecycle, launch identity, T0, status recovery | this record §1–2                               | A, B, Usage counterpart               | DB-owner preconditions (§2.2); T0 lock-hold measurement (DUR §5); native proof 10.1–10.3                                                                                                                                                               |
| Historical checkpoint, body store, erasure      | this record §3                                 | C, focused storage, impact            | native proof 10.6; player-data-lifecycle authority for erasure; Collections withdrawal and fork copy owned by future Changes (§3.3)                                                                                                                    |
| Evidence and retention                          | this record §4                                 | C, impact                             | measurement 10.7 (physical bytes by content class)                                                                                                                                                                                                     |
| Creative settings                               | this record §5                                 | A, D, Stories counterpart             | Stories successor implemented at source scope ([W6-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-07--w6-01-stories-successor/ISSUE.md)); Stories acceptance open |
| Durable execution, funding, Temporal            | [DUR](durable-agent-execution/E2-CANDIDATE.md) | B, Usage, Models, Agents counterparts | **Usage lane concurrency** before multi-user funded activation, with OD-W6-10; effect-id wire proof; construction proof                                                                                                                                |
| Live progress                                   | [LWP](live-writer-progress/E2-CANDIDATE.md)    | C, Models counterpart, impact         | exact-pin AI SDK proof before paid streaming; Redis ACL proof                                                                                                                                                                                          |
| Developer workbench                             | [DWB](story-workbench/E2-CANDIDATE.md)         | C, impact                             | none beyond proof (the security-canon exception is in this candidate)                                                                                                                                                                                  |
| Browser journey, HTTP, session tag              | [FSX](first-story-experience/E2-CANDIDATE.md)  | A, impact                             | CF-8 canon reconciliation at ratification; browser proof                                                                                                                                                                                               |
| Starter content and profiles                    | [SCP](starter-content/E2-CANDIDATE.md)         | D, Storyteller counterpart            | name-collision search; Storyteller conditions (SCP §8)                                                                                                                                                                                                 |
| Reference picker and archive                    | [PLIB](product-library/E2-CANDIDATE.md)        | A, Collections counterpart            | Collections exact read pair (WVW-08 T05a) and `listCollections`; native proof                                                                                                                                                                          |
| Wave V provider-free boundary                   | §7                                             | focused packet review                 | T05a focused review; owner acceptance and commission after WVW-10 joins                                                                                                                                                                                |

Next: construction planning (W6 packets), dependency-gated on Wave V. OD-W6-10 is deferred to the Usage lane-concurrency selection. No construction is commissioned. Already authorized Wave V construction is unaffected.

## 10. Proof obligations (all NOT RUN)

1. Concurrent duplicate launches under the finance lock produce one story, one receipt and one operation envelope. A different intent under the same key gets 409. A refusal in Stories or Usage rolls back everything.
2. Production funding hold → Review opening cost → exactly one opening, with no new foundation or story. A reconciler pass never admits a blocked foundation.
3. Concurrent decisions on the same base: one admission, and the loser pays nothing.
4. A foundation proposal containing a passage is refused; an opening proposal without intentions is refused; a prepared opening publishes with no attempt or Usage operation.
5. `commitPublication` replay after a lost acknowledgement returns the same publication.
6. Historical `readPublication(p)` after a configuration save, at-hand eviction and draft release returns _p_'s exact state. Erase leaves an honest gap.
7. Evidence volume per step, attempt and story measured at scripted qualification.
8. A 24,000-unit premise with NUL and non-BMP characters survives the launch → capture → writer context round trip.
9. The DUR, LWP, DWB, FSX and PLIB candidates own their own proof lists.

Performed so far: read-only source inspection of the revisions named in the header.

## 11. Author defense (not independent review)

- _Is the typed step/effect record a disguised event store?_ No. Both records are required for recovery anyway. The chronology adds one ordinal. Generic kind/payload rows are rejected.
- _Why a separate Story Play command receipt when Stories has one?_ Stories' receipt covers story content only. The launch commits to policy, consent, quote and settings, and a decision or retry has no Stories action at all. One receipt per command owner is the ordinary idempotency-key pattern.
- _Does opening the envelope after the Stories writes break the finance-first rule?_ No. The finance lock and actor/payer anchors are taken first. Stories creates new rows and share-locks resources. The envelope reads grant/policy afterwards, which matches the canonical class order. Native proof 10.1 is required before freeze.
- _Does replacing `story_at_hand` change ratified behavior?_ No. At-hand changes only at publication (R1-3). One immutable authority replaces a mutable table plus history that was missing.
- _Weakest points:_
  - funded throughput is bound by Usage's single-flight lane (one paid send per lane), then by the single global finance lock; both are measured and their growth routes are separate Usage selections (DUR §5, §7.2);
  - invention is enforced by instruction only;
  - payloads cross Temporal encrypted, with deliberate deviations from practice recorded in DUR §9.
