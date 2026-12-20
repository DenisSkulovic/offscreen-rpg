# TP-04 | Document Collections uses the store, with versions and search keyed by stored-text id

**Type:** Feature
**State:** Proposed
**Blocked:** no (after TP-02)
**Parent:** [TP-E1](../EPIC.md)
**Target branch:** `implementation/text-persistence`, in one merge with TP-03 and TP-05
**Selected by:** owner, 2026-12-20 (TP-E1 selected whole, TP-01 through TP-06)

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

One subtask: the keys and the writes that satisfy them cannot land apart.

### T01 | Bodies through the store, keyed by text id within the collection | Ready

- **Mechanism:** `src/db/tables.ts`, its registry entry, the commit path and every read.
- **Schema:**
  - `collection_document_version.body_text_id`, with `(collection_id, body_text_id) → stored_text (scope_id, id)`;
  - `collection_search_text (collection_id, text_id)` as the primary key, with the same reference;
  - `collection_search_chunk (collection_id, text_id) → collection_search_text`, with the existing cascade.
- **Writes:** reuse an identical live body (`liveTextsByDigest`), then `putTexts`, both under `lockRoot`.
- **Reads:** `readTexts`, plus the indexed-text shortcut verified by digest (DC-76). Search, grep, filesystem, adoption and list-by-path are re-keyed.
- **Disappears:** `content.ts`, the digest keys, `collectionContent`, `CONTENT_ENCODINGS`.
- **Tests first:** DC-67 and DC-69, the cross-collection case. Then the retained DC unit and integration suites: exact reads, search, grep, storage and indexed search.
- **Leaves runnable:** every DC suite, on a locally generated migration.
- **Stop:** a read path that needs the digest as identity.
- **Gate:** `pnpm check:structure`.

## Verification plan

- **Acceptance:** the DC suites pass on the joint branch, with no todo mark on DC-67 or DC-69. The negative case: a body shared by two versions is stored once (reuse).

## Footprint

| Lines        | Expected added | Expected removed         |
| ------------ | -------------- | ------------------------ |
| Product code | ~170           | ~401                     |
| Tests        | ~40            | content unit tests moved |
