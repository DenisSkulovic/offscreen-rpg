# TP-04 | Document Collections uses the store, with versions and search keyed by stored-text id

**Type:** Feature
**State:** Done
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

## Progress

Built at `285b5f008` on `change/tp-04-collections-cutover`, cut from `change/tp-02-store`; review fixes at `31eac9b14`. It joins with TP-02, TP-03 and TP-05 after the joint gate.

## Verification record

Each suite was run alone on a disposable PostgreSQL 18.7 (`tp-dc-pg`), against a locally generated, uncommitted migration:

| Suite                                                                        | Result                                                                    |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| DC unit and public                                                           | 186 pass, 1 todo (DC-49, which predates this issue)                       |
| spec-collections, collections, storage, search-lexical, spec-search-contract | all pass (14, 26, 6, 55, 4)                                               |
| indexed-search                                                               | 10 pass, 1 todo: the migration-0005 data test waits for TP-05's copy      |
| search-grep, exact-reads                                                     | passed at `285b5f008`; NOT RUN after the review fixes (joint gate)        |
| `pnpm check:structure`                                                       | FAIL on Knip only: the store's erasure exports have no caller until TP-03 |

## Review

Built-result review 01 (independent, read-only, 2026-12-20): **APPROVED WITH CONDITIONS**, no Critical or High. All conditions are closed at `31eac9b14`:

- **M1:** TV-28 is reworded (TP-02 `b2853381a`). Preparation does no database work, and Document Collections prepares under `lockRoot` because the delta base is known only after the version check.
- **M2:** the README describes stored-text ids.
- **M3:** indexed search returned unverified search text (DC-67). It now joins the live stored text and checks the digest, and a tampered row fails with the integrity error. The test failed before the fix.
- **L1–L4:** tighter constraint assertions, reuse within and across collections tested, an impossible state throws, and `documents/store-bodies.ts` is extracted.
- **Accepted (L5):** an edit fails when its predecessor body is unreadable, as before (DC-76).

## Closure

- **Joint gate:** PASS on 2026-12-20 at `210abb07a`, with no source change since then. The only later commit un-marks the migration-0005 test, which passes 11 of 11 at `ae23810cb`. All suites ran on one disposable PostgreSQL 18.7, one at a time, with 0 failures:
  - TV: unit 24, integration 22;
  - DC: unit 186 (1 todo, DC-49), integration 140 (13 todo in `spec-unbuilt` that predate this epic, plus the migration-0005 test, since built);
  - SP: unit 41 (3 todo), integration 218 (4 todo), durable 5;
  - `tools/db-migrations`: 15 and 27, integration 46.
- **Pre-push:** PASS on `change/tp-05-cutover-migration` at `ae23810cb`.
- **Join:** joins `implementation/text-persistence` with TP-02, TP-03, TP-04 and TP-05 in one `--no-ff` merge.
- **Open epic obligations:** TP-06 reconciliation; owner authorization before any existing database is migrated; DC-66; erasure authority.
