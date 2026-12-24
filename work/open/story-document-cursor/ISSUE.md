# SP-CURSOR-01 | the cursor of a story's document list holds nothing anyone wrote

**Type:** Fix
**State:** In progress
**Blocked:** no
**Parent:** none
**Target branch:** `main`
**Branch:** `change/SP-CURSOR-01-document-list-cursor`
**Selected by:** routed from the [frontend standard](../frontend-standard/EPIC.md), 2026-12-25

## Outcome

A participant reads every page of a story's document list, and no address of these reads holds a word the Storyteller or a person wrote.

## Why

The cursor was the last document's path. The Storyteller wrote that path, so story content stood in the query of a `GET` and in any log of addresses.

The finding also said that a long path would not fit the API's cursor of at most 512 characters. That is not so: a path has at most 320 UTF-16 units (DC-86), and the API counts the same units.

## Requirements

- **Kind of change:** requirements change. SP-96 said the cursor is Document Collections' own.
- **Requirements built to:** [SP-96](../../../packages/domain/story-play/REQUIREMENTS.md).
- **Unchanged and judging:** SP-97 (an invalid cursor answers `invalid_request`), SP-99, API-14, DC-40, DC-100. The order and the page size stay.

## Scope

- **In scope:** `LibraryService.listForParticipant` of Story Play.
- **Out of scope:** the Storyteller's own `library_list` tool, which hands the path to the model and not into an address.
- **Checked, nothing to do:** the development inspection's `readChanges` already pages by document id. The browser (`packages/web/library/src/queries.ts`) passes `next` on as it came, and its schema takes any text. The API's shared cursor query holds an id.
- **Found and recorded:** Document Collections' preview and catalogue cursors hold a path and a title in base64, [known limitations](../../../packages/platform/document-collections/README.md#known-limitations-and-deferred-proof).

## Choices

- **The document's id, not Document Collections' opaque path cursor.** `encodePathCursor` writes the path in base64url, which anyone can read back, and a path of 1,024 bytes makes more than 1,360 characters, over the 512 this route takes.
- **The path is read back from the document's history at the passage's edition,** with the same masked set as the list, so the cursor and the list follow one rule. No new operation in Document Collections.
- **A cursor from another passage continues.** The documents of another passage are the same story's, which the reader may read there too, so nothing is disclosed; refusing it would need the passage bound into the cursor for no protection. The browser never does it, since its query key holds the passage. A document not there at the new passage is refused like any other.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                    |
| ------------- | ----------- | --------------------------------------------------------------------------------------- |
| Product       | Unchanged   | What a participant sees and its order stay                                              |
| System        | Unchanged   | No guarantee across packages changes                                                    |
| Component     | Changed     | Story Play SP-96 and the file row of `library/library.rules.ts`                         |
| API           | Unchanged   | API-14 names `invalid_request` for a query; `openapi.json` does not describe the cursor |

## Verification plan

- Unit, over documents in memory: the cursor is the last document's id, the next page follows it, another passage continues, and every refused cursor has the same answer.
- Integration, over PostgreSQL: three pages, a withheld document at a page's edge and the longest path there; a malformed cursor and one of another story refused alike.
- Archive end-to-end case.
