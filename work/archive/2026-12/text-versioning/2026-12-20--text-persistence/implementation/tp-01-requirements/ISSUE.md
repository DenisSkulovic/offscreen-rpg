# TP-01 | The text store and its consumers are baselined, with failing specification tests

**Type:** Documentation
**State:** Done
**Blocked:** no
**Parent:** [TP-E1](../EPIC.md)
**Target branch:** `implementation/text-persistence` (once selected)
**Branch:** `change/tp-01-text-persistence-requirements`
**Selected by:** owner via the initiative brief, 2026-12-20 ("proceed with TP-01")

## Outcome

The [baselined design](../../PROPOSAL.md) is written into its owners, and every new or changed statement that is not yet built has a specification test that runs and fails for the absence of what it specifies.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** the design's [requirements changes](../../PROPOSAL.md#requirements-changes-written-before-construction), revision 5.
- **Open questions:** erasure authority and cross-collection withdrawal (owner, participant data lifecycle); existing data status (owner).

## Scope

- **In scope:**
  - the requirement sets named below;
  - their specification tests;
  - the store's test fixture and the test-only dependencies `pg` and `@offscreen/db` of Text Versioning (lockfile).
- **Out of scope:** any production source.
- **Investigated source:** `a8bd45047`, and the design's sources.
- **Removed or replaced:**
  - TV's "Not required: storing frames" and the storage exclusions;
  - `collectionContent` and `CONTENT_ENCODINGS` from DC-97 (their code goes in TP-04).

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product       | unchanged   | No product behavior changes; erasure stays unexposed (SP Needs clarification, DC-66 note).                                                                                                                                                                                                                                                                                                                                                                                   |
| System        | changed     | [data integrity](../../../../../../../docs/system/data-integrity.md#invariants) lock order: the store's writes and its scope-row lock.                                                                                                                                                                                                                                                                                                                                       |
| Component     | changed     | [Text Versioning](../../../../../../../packages/foundation/text-versioning/CONTRACT.md): TV-26–45 added, TV-16, TV-18 narrowed, Not required rewritten. [Document Collections](../../../../../../../packages/platform/document-collections/REQUIREMENTS.md): DC-66 mechanism, DC-67, 68, 69, 70, 76, 94, 97 restated. [Story Play](../../../../../../../packages/domain/story-play/REQUIREMENTS.md): SP-130, SP-164 restated, SP-204 (late work), SP-205 (story keys) added. |
| Related pages | changed     | [information view](../../../../../../../docs/architecture/information.md), [building blocks](../../../../../../../docs/architecture/building-blocks.md).                                                                                                                                                                                                                                                                                                                     |

## Plan

Write the sets from providers to consumers (TV, DC, SP), then the system and architecture pages, then the tests. Each `(not built)` statement gets a runner-native `todo` test.

## Verification plan

- **Acceptance:** every new or changed `(not built)` statement has a test that names its ID and fails for the missing mechanism. Every other test of the touched suites passes.
- **Checks:** `pnpm check:trace`, `pnpm docs:check`, `pnpm check:structure` (pre-commit).

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 0              | 0                | 0            | 0              |
| Tests         | ~500           | 0                | see closure  |                |
| Documentation | ~70            | ~25              | see closure  |                |

## Progress

Built at `dd88e7c95`, test corrections at `499bbba27`. Plan review 01 reviewed the built diff; its confirmation (`7a38d6464`) found it ready for acceptance. Accepted by the owner's selection of TP-E1, 2026-12-20, and joined into `implementation/text-persistence`.

## Verification record

At `499bbba27`, on disposable PostgreSQL 18.7 (`tp-spec-pg`, port 55433, started and stopped for each run):

| Suite                                               | Result                                                                                                                                                                                                                                                       |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| TV unit and surface                                 | 20 pass, 2 todo (TV-43, TV-44: the entries are missing)                                                                                                                                                                                                      |
| TV store (`test/integration/store.integration.mjs`) | 17 todo. The 6 database-guarantee tests (TV-36, TV-37 ×4, TV-38) seed rows with raw SQL and fail on `relation "text_scope" does not exist`. 10 fail because `./store` is not exported. 1 has no body (TV-42 statement count, which needs TP-02's query log). |
| DC `spec-collections`                               | 13 pass, 1 todo, failing on the missing `body_text_id`                                                                                                                                                                                                       |
| SP `erasure`, `owned-data`                          | 11 pass, 5 todo, failing on real gaps: a cross-story passage text is admitted today, a late call row is not settled without text, and attempts carry no story key.                                                                                           |
| `pnpm check:trace`                                  | PASS                                                                                                                                                                                                                                                         |

**Accepted gaps, each with its owner:**

- The second SP-204 case (work meeting an erased story without a cancellation request) has no body. It needs a harness hook that settles an attempt which erasure failed directly. TP-03 T03 writes the hook and the body, and the case must fail before T03's change.
- The TV-42 statement count waits on TP-02 T02.

NOT RUN: the full DC and SP suites, because their statements and code are unchanged.

## Closure

- **Accepted:** 2026-12-20, at `8e659c6c7`, an ancestor of the integration branch's base `fc56f0bdc`.
- **Transferred:** the TV-42 statement count to TP-02 T02; the second SP-204 case and its harness hook to TP-03 T03.
- **Retired:** worktree `../offscreen-rpg-tp-01` and branch `change/tp-01-text-persistence-requirements` (last SHA `8e659c6c7`).
