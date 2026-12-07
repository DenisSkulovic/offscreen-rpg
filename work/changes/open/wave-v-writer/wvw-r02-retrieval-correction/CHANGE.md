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
| Decisions | T03: authoritative tool-result storage is retained (CONVERGENCE §4.1–4.2); `eraseContent` stays exact-digest erasure. |
| Not authorized | No join into the target or `main`. No native database startup or full codec benchmark in T01, T02 or T03. |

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
| T03 | File reads, history and change list settle once; read-before-write only from a delivered file read; denial and busy are not swallowed; at-hand from reads only; metadata search over the working overlay | Candidate, awaiting review |
| T04 | A04 codec and publication corrections, qualification harness, corrective qualification | Not yet assigned |

## Current retrieval behavior

**Settlement.** `read_file`, `list_files`, `grep`, `search_documents`, `document_history` and `list_changes` settle through `effects/settle-read.ts`: the final result is validated against the tool's output contract and byte bound, its bytes are stored as authoritative story content, and one effect row with the digest and served observations is committed under the shared content scope lock and the member and attempt fence. Nothing is delivered before that commit.

- Every Story Play source digest of a result must exist and be live at settlement: erased is `content-erased`, missing is corruption.
- A refusal records its status with no observation or result, and never overwrites a committed success of the same call. A mutation refusal likewise never overwrites a receipted mutation. Lost authority replaces any other refusal and writes no row. An uncertain commit is not retried.
- Refusals are classified in one place, `working/refusals.ts`: corruption and `PermissionError` are `failed`; an unknown error writes no row.
- `read_file` and `list_files` keep the native Mastra tools. The providers are built per call, write no effect rows of their own and report each body they return; `writer/file-reads.ts` settles the call over its projected output. Write tools keep their provider-level rows.

**Read-before-write.** A record is made only for a working document whose body a successful, settled `read_file` delivered, keyed by scope and document id. A path and a time make none. Search, grep, listing, stat and an edit tool's own reads grant nothing.

**Observations.** `working:<area>` at the effective revision (a discarded base document keeps its discard revision), `adoption:<collection_id>@<edition>` at the edition, and `draft` (retained draft id, `created_at_sequence`). A listing, history or change list serves none.

**At hand** (CAM-E2-D5/Q5): only successful `read_file` observations and accepted supporting changes. Search and grep observations stay as evidence.

**Grep and ranked search** read lock-free from one `REPEATABLE READ` snapshot. Grep mounts only produce candidates: all selected mounts share the snapshot, one matcher and one deadline; candidates are ordered by path then line and cut once; a failing mount discards all of them. The first metadata page merges the masked base page with live working candidates, matched case-sensitively and literally on path, pinned title (or the publication title of a new document) and labels, ordered by path then document id.

**Denial.** `AuthorityDenied` carries the marker Agents matches, so a denial inside a Mastra tool is `denied`, also when Mastra swallows it.

## Open findings

- **Derivative withdrawal is not solved.** A settled result is its own authoritative content row holding what was returned, file bodies included. Erasing a source digest does not erase these copies and nothing links them. For the player-data-lifecycle and DUR counterparts.
- **Storage growth.** Each successful read call stores up to its output bound as authoritative content with no release path.
- **Metadata paging.** A base item pushed off the first metadata page by a working item is not on the base cursor's next page. The page reports `incomplete`.
- **Truncated file reads.** Mastra cuts a long `read_file` result by tokens. The delivered read still permits editing the whole document, as before.
- The contracted single retry on `40001` while opening is kept. Lock-free plain reads are not expected to raise it.

## Inputs held

A04 (with the A03 codec admission correction) is the unintegrated candidate `5171f653aa8e758be49801d0718c4bbff753ac1a`. T03 reconciled only its workspace provider tracking and busy refusal mapping; the codec, publication and harness parts wait for T04.

## Proof

| Proof | State |
| --- | --- |
| T01 build, typecheck, lint of changed files; Collections unit 172/172, Story Play unit 96/96 (Node 24.19.0) | PASS |
| T01 native cases in `search-overlay.integration.ts` (no mutation, edit and discard committed after mask capture, denial, existing overlay) | Authored and typechecked, NOT RUN |
| T02 build and typecheck; lint of changed files; Story Play unit 103/103, Collections unit 172/172, Agents unit 125/125 (Node 24.19.0) | PASS |
| T02 native cases in `grep-native.integration.ts` and `search-overlay.integration.ts` | Authored and typechecked, NOT RUN |
| T02 `repo:code-quality:changed` | NOT VERIFIED: the script cannot launch pnpm in this environment |
| T03 build and typecheck; lint of changed `.ts` files; no new strict-quality message in touched source; Story Play unit 115/115, Stories unit 19/19, Collections unit 172/172, Agents unit 131/131 (Node 24.19.0) | PASS |
| T03 native cases in `file-reads.integration.ts`, `search-overlay.integration.ts` and `publication.integration.ts` | Authored and typechecked, NOT RUN |
| T03 `repo:code-quality:changed` | NOT VERIFIED: the script cannot launch pnpm in this environment |
| Corrective qualification | NOT RUN |
