# WVW-08 | Tasks (PLANNED)

**Writes:**
- `packages/domain/story-play/{src/{writer,publication,drafts,at-hand,archive,db,admission}/**,src/index.ts,test/**,README.md}` (`src/admission/**` for T04b only);
- `src/working/{filesystem,move}.ts`, for published-passage protection only (T03);
- `packages/platform/document-collections/{src/editions/**,src/index.ts,test/unit/**}`, for the exact managed-edition read pair only (T05a);
- the migration stream (T06).

`package.json` `exports` must not gain a publication path.

## T01 | Relations and the admission base FK | PLANNER-READY

- **Requires:** WVW-07 and WVW-10 joined.
- **May write:** `src/db/tables.ts`.
- **Read:** CHANGE "Relations"; shared contracts §1, §3.1 and §3.2; `stack-data.md`.
- **Algorithm:** the four relations, with every CHECK, unique key and composite FK in CHANGE, plus `UNIQUE(story_id, sequence, kind)` and the admission base FK, both added in this migration. `kind` and `provenance` are text with CHECK, the same type as the admission's generated columns; the DDL test asserts every FK was created.
- **Test:** the table and constraint list.
- **Stop:** a column appears in neither CHANGE nor the shared contracts.

## T02 | Writer composition and grep binding | PLANNER-READY

- **Requires:** T01, WVW-03.
- **May write:** `src/writer/**`, `src/drafts/provider.ts`, `test/unit/**`.
- **Read:**
  - CHANGE item 1;
  - FND E2 §3;
  - `agents/src/composition/assemble.ts`;
  - `agents/test/fixtures/scripted-ports.mjs`;
  - README "Grep safety".
- **Algorithm:**
  - Compose by purpose as in CHANGE.
  - Disable the built-in grep with `mastra_workspace_grep: {enabled: false}` and bind the WVW-07 `grep` local tool across all mounts.
  - Apply `WRITER_POLICY` (R1-11).
- **Test:**
  - the scripted model performs one read, one grep and one edit through the real bindings;
  - real-manifest admission, per purpose: the maximum supported prompt is admitted, and one over-limit prompt is refused with its exact code.
- **Negative:** no `apply_patch`, no `research`, no group selection, and no `mastra_workspace_grep` in the manifest. An initialization schema has no `passage`.
- **Stop:** the real manifest does not fit within the PD-4 ceilings. Report the measurements.

## T03 | Seal | PLANNER-READY

- **Requires:** T02, and WVW-06 joined.
- **May write:** `src/writer/{seal,submit-tool}.ts`, `src/drafts/capacity.ts`, `src/working/{filesystem,move}.ts` (published-passage refusal only), `test/unit/**`.
- **Read:** README OD-3, R1-1 and R1-12; WVW-07 `captureSelected` and `resolveWorkingEffect`.
- **Algorithm:** as in CHANGE item 2.
- **Test:**
  - purpose validation: a passage in an initialization proposal is refused, and an opening without intentions is refused;
  - a duplicate `document_id`;
  - a passage outside the candidate area;
  - `{removed}` naming a document that is not removed.
- **Negative:** a scratch path is refused. An earlier passage is refused both at the provider and at seal.
- **Stop.**

## T04 | Publication bodies | PLANNER-READY

- **DEPTH:** high: atomicity, lock order and replay.
- **Requires:** T03.
- **May write:** `src/publication/{prepare,commit,generated,prepared-opening}.ts`, `src/at-hand/**`, `src/drafts/settle.ts`, `test/unit/**`.
- **Read:** shared contracts §3.2; LIB E1 §5; README PD-2; SCP E2 "Publication".
- **Algorithm:**
  - `commitPublication` in the §3.2 order (story root, member, shared story content scope lock, collection root, attempt, working set, content rows), with the two predicates in CHANGE item 3;
  - the in-transaction liveness re-check of sealed digests (step 1b);
  - draft upgrades through `putContent`, multi-row locks in one statement in digest order;
  - at-hand as in CHANGE item 4;
  - `passage_ordinal` allocated as max + 1 under the story root `FOR NO KEY UPDATE` lock of step 1; the unique key is the backstop.
- **Test:** unit tests of the at-hand ordering, the draft intervals and the ordinal allocation.
- **Negative:**
  - no export path, and no clearance flag or parameter;
  - `publishPreparedOpening` refuses an admission that has an attempt, or that is not base 0 with purpose `prepared-opening`; the composite FK refuses it again;
  - an authored release without intentions (or with more than four) is refused before anything is written.
- **Stop:** publication needs a caller-controlled clearance input (a PD-2 breach).

## T04b | Opening and decision admission | PLANNER-READY

- **DEPTH:** high: head and slot checks under the story root lock.
- **Requires:** T01 (and WVW-07 T02's `lockStoryRoot`).
- **May write:** `src/admission/{admit,head}.ts`, `test/unit/**`.
- **Read:** CHANGE item 3b; shared contracts §2.2–2.3; WVW-07 `admitInTransaction` (launch and retry branches).
- **Algorithm:** add the opening-start and decision branches to `admitInTransaction` per CONVERGENCE §2.3 under the story root lock: opening-start requires the foundation as head, the policy `hold` or a set `opening_block`, and a free slot; a decision requires `expectedPublicationId` to be the playable head and the chosen option to be offered in its `offered_intentions`.
- **Test:** unit tests of the head, slot and option checks.
- **Negative:** opening-start under `continue` with no block → refused; a stale `expectedPublicationId` → refused; an option outside `offered_intentions` → refused.
- **Stop:** a branch needs a Usage or quote input (step 5 / API layer).

## T05a | Collections exact managed-edition reads | PLANNER-READY

- **Requires:** WVW-10 joined (the reads decode through its content store).
- **May write:** `packages/platform/document-collections/src/editions/**`, its `src/index.ts`, `test/unit/**`.
- **Read:** PLIB E2 §4.2; `editions/read.ts` (`authorizeRead`, `liveAt`, `editionExists`).
- **Algorithm:** add `readDocumentAt(tx, {ref, documentId, versionId?, range?, authorize})` and `listDocumentsAt(tx, {ref, afterPath?, limit?, authorize})`, run in the caller's transaction after `authorize(tx)`, with the same `liveAt` and edition checks as the ordinary pair but mode-agnostic (managed roots allowed), no latest fallback, and not-available when `versionId` is not live at the edition. A body that reads erased or corrupt (`CorruptContentError`) returns not-available (PLIB §4.2). The ordinary pair is unchanged.
- **Stop.**

## T05 | Archive reads | PLANNER-READY

- **Requires:** T04, T04b, T05a.
- **May write:** `src/archive/**`, `src/index.ts`, `test/unit/**`.
- **Read:** CHANGE item 5; PLIB E2 §2.2 and §4.2; AUTHZ-Q3.
- **Algorithm:**
  - as in CHANGE item 5, composing T05a's exact reads after `requireCurrentParticipant(read)`;
  - history through `documentHistory(db, scope, documentId, {authorize})` (`search/history.ts`), not `listDocumentHistory`;
  - the foundation and an authored opening are labelled by `kind` and `provenance`;
  - keyset cursors use an immutable tie-breaker.
- **Stop.**

## T06a | Migration | PLANNER-READY

- **Requires:** T01 and a merge of the target head. A later task that changes `src/db/tables.ts` regenerates 0007 before the join (not yet joined, so no new number).
- **May write:** migration stream (generated `0007`, journal, snapshot, schema baseline, registry identity test), `tools/db-migrations/src/registry/story-play.ts`.
- **Algorithm:** per WVW-07 T06 (R1-13): generate; add `story_play_admission_base_fkey` by `ALTER TABLE` after `story_publication` exists; hand-append the least-privilege `game_runtime` REVOKEs in the 0006 pattern.
- **Gate:** G01 (join).

## T06b | Native suite | PLANNER-READY

- **Requires:** T01 for fixtures; each case's source task for execution. Authored alongside T02–T05 against the settled contract.
- **May write:** `test/integration/**`, `test/fixtures/**`.
- **Algorithm:** the PROOF native cases, run against an exact committed revision on a disposable instance.
- **Gate:** group acceptance (PROOF). Not a join gate; cases not run at the join transfer to the WVW-09 window, not waived.
- **Stop.**
