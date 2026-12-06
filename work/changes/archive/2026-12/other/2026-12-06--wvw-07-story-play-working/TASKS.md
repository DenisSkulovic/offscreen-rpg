# WVW-07 | Tasks (PLANNED)

**Writes:** `packages/domain/story-play/**` (`src/{db,admission,attempts,working,content,effects}/**`, `test/**`, and package files without dependency blocks), plus the migration-stream files in T06.

## T01 | Package and relations | PLANNER-READY

- **Requires:** WVW-02, WVW-04, WVW-05 and WVW-10 joined; custodian manifest (`@mastra/core`, `@offscreen/{agents,db,document-collections,stories,storyteller,text-versioning}`, `drizzle-orm`, `zod`).
- **May write:** `package.json` (exports `.` and `./db` only), `tsconfig*`, `README.md`, `src/db/tables.ts`, `src/index.ts`.
- **Read:**
  - CHANGE "Relations";
  - shared contracts §1.1, §1.2, §2.1, §3.2 and §4.1;
  - WSP E2 §3;
  - `stack-data.md`.
- **Algorithm:** the nine relations (admission, attempt, command, content, working set, working file, working receipt, working revision, tool effect) with every CHECK, unique key and FK in CHANGE, including:
  - the `STORED` generated `publication_sequence`, `publication_kind` and `publication_provenance` (assert the emitted DDL says `STORED`);
  - `UNIQUE(id, story_id, publication_sequence, publication_kind, publication_provenance)` on admission;
  - `UNIQUE(id, admission_id)` on attempt;
  - the one-live-attempt partial index;
  - the content row's encoding columns, the same-story base FK (NO ACTION), the `(story_id, base_digest)` index, the payload/`erased_at` and encoding/base CHECKs (no `root_depth_check` on tombstones), and the privileges exactly as in CHANGE: `REVOKE UPDATE, DELETE … FROM game_runtime; GRANT UPDATE (encoding, base_digest, depth, chain_bytes, payload, erased_at, class) … TO game_runtime` (no `DELETE`; whole-story deletion is a future privileged owner);
  - the working partial unique `(working_set_id, area, path) WHERE` live.

  `working_file` has no body column.
- **Test:** the table and constraint list.
- **Stop:** a column is in neither CHANGE nor the shared contracts.

## T02 | Fence, admission and command receipts | PLANNER-READY

- **DEPTH:** high: replay and lock order.
- **Requires:** T01.
- **May write:** `src/attempts/{fence,attempts}.ts`, `src/admission/{admit,command,intent}.ts`, `test/unit/**`; and `packages/domain/stories/src/{stories/locks.ts,participant.ts,index.ts}` to export `lockStoryRoot(tx, storyId)` (`FOR NO KEY UPDATE`; returns `{managedCollectionId, currentConfigurationRevision}`) and `readCurrentParticipant(tx, input)` (no row lock, for the `REPEATABLE READ` path). The Stories owner reviews these two exports at join; WVW-08 consumes them.
- **Read:** shared contracts §2.1–2.3; WVW-04 `createStoryInTransaction`, `readCaptureForAdmission`, `requireCurrentParticipant` and `stories/locks.ts` (`lockStory`, modes `update`/`share`, not exported).
- **Algorithm:**
  - `createFence` as in CHANGE.
  - `admitInTransaction` as in CHANGE, at READ COMMITTED, implementing the launch (initialization and prepared-opening) and retry branches only (opening-start and decision are WVW-08 T04b):
    - the command-key lock comes first; for an existing story `lockStoryRoot`, then `requireCurrentParticipant(read)`, then the receipt replay or conflict, then the shared content scope lock (root before member, as every root holder does); free-text intent fields are stored as content and referenced by digest;
    - canonical intent text is compared by exact equality;
    - a Stories `replayed` result re-reads the receipt;
    - the purpose CHECKs are mirrored as typed refusals;
    - a prepared-opening admission never creates an attempt.
- **Test:** unit tests of intent canonicalization (NUL and non-BMP characters) and of purpose validation.
- **Negative:**
  - a sealed attempt or a foreign `executor_ref` → `AuthorityDenied`;
  - a different intent under the same key → `operation-conflict`;
  - a non-participant replaying an existing story's receipt is refused before the receipt is read;
  - a call under `REPEATABLE READ` is refused by `requireAdoptableEdition`.
- **Stop:** an admission needs a Usage or quote input. That belongs to step 5 and the API layer.

## T03 | Content, views and provider | PLANNER-READY

- **DEPTH:** high: CAS, receipts and effect rows.
- **Requires:** T02.
- **May write:** `src/content/**`, `src/effects/**`, `src/working/{views,filesystem,receipts,quotas,resolve,revisions}.ts`, `test/unit/**`.
- **Read:**
  - STOR-INV-1 §7.1 (Write, Read, erasure, I-1, privileges) and the WVW-10 codec exports;
  - WSP E2 §3, §3a and §4;
  - Mastra `wrapWithReadTracker` (SOURCE-MAP);
  - WVW-01 `editionFilesystem`.
- **Algorithm:**
  - `effectiveDocuments(tx, setId, area)` over the current revisions.
  - A write to a path that is not live gets a fresh `document_id`.
  - The CAS token is the document's current `revision_seq`, in any state (R1-2).
  - The write order is as in CHANGE: encode outside the transaction; shared scope lock; fence; set lock; receipt; CAS; content rows locked in digest order with the policy re-checked under the base lock and the full-frame fallback; upgrade-only upsert with the re-encode rule; revision row; effect row; receipt. An erased digest is refused.
  - `eraseContent` and the chain read as in CHANGE, in `src/content/`.
  - Reads use the read and effect transactions of CHANGE "Read fence".
  - `observe` facts, `resolveWorkingEffect`, `putContent` and `eraseContent` are as in CHANGE.
- **Test:** unit tests of the path, token and digest logic, of the chain-policy decision under stored values, and of the erasure re-encode choice.
- **Negative:** no Collections writes; no absolute path; no body outside `story_play_content`.
- **Stop:** Mastra calls a provider method outside the CHANGE list.

## T04 | Read observations | PLANNER-READY

- **Requires:** T03.
- **May write:** `src/working/read-observations.ts`, `test/unit/**`.
- **Read:** FND E2 §3a and FND-E2-D4; Mastra `FileReadTracker`.
- **Algorithm:**
  - `recordRead` stores `{scope, document_id, revision}`, where scope is `working:<area>` or `adoption:<id>`.
  - `getReadRecord` and `needsReRead` resolve through the view.
  - `observations()` feeds the effect rows.
- **Test:** read, external write, then edit → `StaleFileError`. A second tracker seeded from `observations()` behaves identically.
- **Negative:** no paths or bodies in observations.
- **Stop.**

## T05 | Local tools and bounded grep | PLANNER-READY

- **Requires:** T03, and the group grep-safety decision (README).
- **May write:** `src/working/{changes,discard,move,capture,tools,grep}.ts`, `test/unit/**`; and in `packages/platform/document-collections`: `src/search/{bounded-match,match-worker}.ts`, `src/adapters/mastra-filesystem/grep.ts` (deadline/signal threading and matching through `bounded-match`), `src/index.ts` (export `boundedMatch` and its types only), their tests, and the package build entry for the worker file.
- **Read:**
  - WSP E2 §4;
  - `local-tool.ts:20–45`;
  - README "Grep safety";
  - WVW-02 `grepEdition` and `extractLines`.
- **Algorithm:**
  - `move_file` (refused across areas), `list_changes`, `discard_change` (with `path_occupied`) and `captureSelected` (R1-1).
  - Overlay search: masked base results plus `rankWorkingBodies`, merged before `limit`.
  - Map grep `IncompleteReason`: `scan-bytes` → `scan-limit`, `statement-timeout` → `deadline`.
  - Overlay grep through the bounded executor and the tool surface defined in README "Grep safety": one `REPEATABLE READ` read transaction (opened explicitly; `grepEdition` throws otherwise) with lock-free snapshot fence checks, every page statement under `statement_timeout` = remaining deadline, query cancellation on abort, matching between pages, one retry on 40001 in the opening checks, then one locking effect transaction at the end.
  - Worker loading: `new Worker(path.join(__dirname, 'match-worker.js'))` from the compiled CommonJS module; the Collections `tsc` build emits it beside `bounded-match.js`. A build-then-load smoke test asserts the file exists in `dist` and answers one match.
- **Test:** unit tests, including the grep bounds: deadline, abort and the incomplete shape.
- **Stop.**

## T06 | Migration and native suite | PLANNER-READY

- **Requires:** T01–T05, and a merge of the target head.
- **May write:** migration stream, `src/db/index.ts`, `test/fixtures/{postgres,rows}.ts`, `test/integration/**`.
- **Algorithm:** the PROOF cases. Fixtures create stories through WVW-04 and admissions through `admitInTransaction` (relative import). Raw inserts appear only in the deliberate constraint-violation cases.
- **Stop.**
