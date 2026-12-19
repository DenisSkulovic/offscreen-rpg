# TP-04 | Document Collections uses the store, with versions and search keyed by stored-text id

**Type:** Feature
**State:** Proposed
**Blocked:** no (after TP-02)
**Parent:** [TP-E1](../EPIC.md)
**Target branch:** `implementation/text-persistence`, in one merge with TP-03 and TP-05
**Selected by:** not selected

## Outcome

Document Collections stores bodies with `putTexts` under `lockRoot`. It reuses an identical live body through `liveTextsByDigest`. It reads through `readTexts`, keeping its verified search-text shortcut. A version names its body by `body_text_id`. Search text and chunks are keyed by `(collection_id, text_id)`, and a chunk references its search text. `src/content/content.ts`, `collectionContent` and `CONTENT_ENCODINGS` are gone.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:**
  - DC-67, 68, 69, 70, 76, 94, 97;
  - the unchanged DC-5, DC-71–83, DC-89, DC-90 and the edition, search and grep statements;
  - DC-66 stays `(not built)`, and nothing here exposes erasure.

## Scope

- **In scope:**
  - the DC schema change;
  - the 81 references in 9 files that re-key from digest to text id (measured at `a8bd45047`: `bodySha256`, `body_sha256`, `collection_search_text`, `collection_content` in `src/` outside the content module);
  - the `./db` surface.
- **Out of scope:** the committed migration (TP-05); Story Play.
- **Removed or replaced:** `src/content/content.ts` (401 lines) and its unit tests, which move to the store; `collectionContent`, `CONTENT_ENCODINGS`.

**Writes and their lock:** `documents/edit.ts` `commitEdit` takes `lockRoot` before its body write, both for ordinary commits and for managed commits through `managed/managed.ts`. That stays the only body write.

## Subtasks

Order: T01 → T02.

### T01 | Schema: text-id keys within the collection | Ready

- **Mechanism:** `src/db/tables.ts` and its registry entry.
  - `collection_document_version.body_text_id` with `(collection_id, body_text_id) → stored_text (scope_id, id)`.
  - `collection_search_text (collection_id, text_id)`: primary key, with the same reference.
  - `collection_search_chunk (collection_id, text_id) → collection_search_text`, with the existing cascade.
- **Tests first:** DC-67 and DC-69, the cross-collection case.

### T02 | Bodies through the store | Ready after T01

- **Mechanism:**
  - the commit path: identical live bodies are reused, then `putTexts`, under `lockRoot`;
  - every read: `readTexts`, with the indexed-text shortcut verified by digest (DC-76);
  - search, grep, filesystem, adoption and list-by-path, re-keyed.
- **Disappears:** `content.ts`, the digest keys.
- **Tests:** the retained DC unit and integration suites, including exact reads, search, grep, storage and indexed search.

Every subtask's gate is `pnpm check:structure`.

## Verification plan

- **Acceptance:** the DC suites pass on the joint branch, with no todo mark on DC-67 or DC-69. The negative case: a body shared by two versions is stored once (reuse).

## Footprint

| Lines        | Expected added | Expected removed         |
| ------------ | -------------- | ------------------------ |
| Product code | ~170           | ~401                     |
| Tests        | ~40            | content unit tests moved |
