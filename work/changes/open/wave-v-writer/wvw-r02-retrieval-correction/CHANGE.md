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
| Reviews | T01 source review: ACCEPT at intermediate scope. |
| Not authorized | No join into the target or `main`. No native database startup or full codec benchmark in T01 or T02. |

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
| T01 | Ranked search reads authority checks, working-set check, masked ids, base search and working ranking from one `REPEATABLE READ` snapshot | Accepted at intermediate scope; native NOT RUN |
| T02 | One read settlement for ranked search and grep; grep is one aggregate operation over one snapshot with exact source observations | Candidate, awaiting review |
| Later | Remaining corrections, A04 reconciliation, corrective qualification | Not yet assigned |

## Current retrieval behavior

- Ranked search and grep read lock-free from one `REPEATABLE READ` snapshot, then settle through `effects/settle-read.ts`: the final result is validated against the tool's schema and byte bound, its bytes are stored as authoritative story content, and one effect row with the digest and served observations is committed under the shared content scope lock and the member and attempt fence. Nothing is returned before that commit.
- A refusal records its status with no observation or result. Lost authority replaces any other refusal and writes no row. An uncertain commit is not retried.
- A Story Play body erased between the read and the settlement refuses the whole result as `content-erased`.
- Grep mounts only produce candidates. All selected mounts share one snapshot, one matcher and one deadline; candidates are ordered by path then line and cut once. A mount that fails discards all of them.
- Observations: `working:<area>` at the effective revision (a discarded base document keeps its discard revision), `adoption:<collection_id>@<edition>` at the edition, and `draft` (retained draft id, `created_at_sequence`), which is never at hand.
- Collections `grepEdition` results carry `documentId` and `documentPath`; the Mastra filesystem result shape is unchanged.

## Open findings

- **Erasure does not reach stored results.** A settled result is an authoritative content row holding the returned excerpts. Erasing a source afterwards leaves that copy, and nothing links the two. T02 only refuses a source erased before settlement. The erasure owner must decide how erasure covers results.
- **Storage growth.** Each successful search or grep stores up to its output bound as authoritative content with no release path.
- **At-hand input widens.** Ranked search hits, metadata hits included, are now served observations, so they become `managed` at-hand candidates. They grant no read-before-write permission. Reference grep hits become `adoption:` candidates.
- `/reference` grep results for a scoped path now carry the full edition path; the earlier code dropped the scope from it.
- The contracted single retry on `40001` while opening is kept. Lock-free plain reads are not expected to raise it.
- `document_history` and `list_changes` are unchanged and do not use this settlement.

## Inputs held

A04 (with the A03 codec admission correction) is an unintegrated candidate patch, sha256 `32ee3f7188365a568fcaecd7de4bed8ab6c55e330ef9b7b0d52575a3113002b4`. It is reconciled by a later task and is not integrated on its own.

## Proof

| Proof | State |
| --- | --- |
| T01 build, typecheck, lint of changed files; Collections unit 172/172, Story Play unit 96/96 (Node 24.19.0) | PASS |
| T01 native cases in `search-overlay.integration.ts` (no mutation, edit and discard committed after mask capture, denial, existing overlay) | Authored and typechecked, NOT RUN |
| T02 build and typecheck; lint of changed files; Story Play unit 103/103, Collections unit 172/172, Agents unit 125/125 (Node 24.19.0) | PASS |
| T02 native cases in `grep-native.integration.ts` and `search-overlay.integration.ts` | Authored and typechecked, NOT RUN |
| T02 `repo:code-quality:changed` | NOT VERIFIED: the script cannot launch pnpm in this environment |
| Corrective qualification | NOT RUN |
