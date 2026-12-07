# WVW-R02 | Retrieval correction

**State: COMMISSIONED, IN CONSTRUCTION.** Compact corrective Change in the [Wave V writer group](../README.md).

## Commission and custody

| Item | Value |
| --- | --- |
| Commission | The central supervisor commissioned WVW-R02 on 2026-12-07 (construction commission update, relayed to the implementing agent in its session). Remaining tasks follow their dependencies and review boundaries without further routine owner approval. |
| Baseline | `main` `13ac46a228ccad2208673a97d8afa011695eaf38`. |
| Branch | `change/wvw-r02-retrieval-correction`, worktree `offscreen-rpg-wvw-r02`. |
| Integration target | `implementation/domain-wave-v`. At branch creation it is `2fb3d4ee54c8cbe510e7a0c19863e8caff384977`, an ancestor of the baseline and 145 commits behind it; refresh it from `main` before the join. |
| Acceptance owner | Wave V acceptance lead. |
| Not authorized | Joins and pushes are not part of the T01 assignment. No native database startup or full codec benchmark in it. |

## Scope

Correct the identified defects of Wave V retrieval:

- retrieval correctness;
- authority;
- effect settlement;
- observation;
- reconciliation of the A04 codec saturation candidate;
- focused corrective qualification.

Out of scope: a general retrieval rewrite, schema or storage format changes, new dependencies. The historical WVW-07, WVW-08 and WVW-09 records and receipts stay as they are.

Contract: [WVW-07 "Read fence"](../../../archive/2026-12/other/2026-12-06--wvw-07-story-play-working/CHANGE.md).

## Tasks

| Task | Outcome | State |
| --- | --- | --- |
| T01 | Ranked search reads authority checks, working-set check, masked ids, base search and working ranking from one `REPEATABLE READ` snapshot | Candidate, awaiting technical review |
| Later | Final locking effect settlement, observation defects, A04 reconciliation, corrective qualification | Not yet assigned |

## T01 receipt and open findings

The T01 candidate is the commit that adds this section.

- `searchDocumentsAt(tx, …)` is the transaction-scoped form of Collections ranked search; `searchDocuments` keeps its transaction, authorization and retry.
- Story Play ranked search takes no row lock. **T01 is not integrable without the final locking effect settlement:** the earlier code re-checked authority under locks in each of its three transactions, so a revocation or attempt end committed after the snapshot opens now goes unnoticed before results return.
- `search_documents` writes no `story_play_tool_effect` row, before or after T01, although WVW-07 "Effect record" requires one. It belongs to the settlement task.
- The contracted single retry on `40001` while opening is kept. Lock-free plain reads are not expected to raise it.

## Inputs held

A04 (with the A03 codec admission correction) is an unintegrated candidate patch, sha256 `32ee3f7188365a568fcaecd7de4bed8ab6c55e330ef9b7b0d52575a3113002b4`. It is reconciled by a later task and is not integrated on its own.

## Proof

| Proof | State |
| --- | --- |
| T01 build, typecheck, lint of changed files; Collections unit 172/172, Story Play unit 96/96 (Node 24.19.0) | PASS |
| T01 native cases in `search-overlay.integration.ts` (no mutation, edit and discard committed after mask capture, denial, existing overlay) | Authored and typechecked, NOT RUN |
| Corrective qualification | NOT RUN |
