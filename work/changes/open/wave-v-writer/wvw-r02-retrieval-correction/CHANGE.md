# WVW-R02 | Retrieval correction

**State: COMMISSIONED, SOURCE CONSTRUCTED. Native corrective qualification NOT RUN.** Compact corrective Change in the [Wave V writer group](../README.md).

## Commission and custody

| Item | Value |
| --- | --- |
| Commission | The central supervisor commissioned WVW-R02 on 2026-12-07 (construction commission update, relayed to the implementing agent in its session). Remaining tasks follow their dependencies and review boundaries without further routine owner approval. |
| Baseline | `main` `13ac46a228ccad2208673a97d8afa011695eaf38`. |
| Branch | `change/wvw-r02-retrieval-correction`, worktree `offscreen-rpg-wvw-r02`. |
| Integration target | `implementation/domain-wave-v`. At branch creation it is `2fb3d4ee54c8cbe510e7a0c19863e8caff384977`, an ancestor of the baseline and 145 commits behind it; refresh it from `main` before the join. |
| Acceptance owner | Wave V acceptance lead. |
| Reviews | T01 and T03 source reviews: ACCEPT at intermediate scope. |
| Decisions | T03: authoritative tool-result storage is retained (CONVERGENCE §4.1–4.2); `eraseContent` stays exact-digest erasure. |
| Not authorized | No join into the target or `main`. No native database startup or full codec capacity matrix in T01–T04. |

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
| T02 | One read settlement for ranked search and grep; grep is one aggregate operation over one snapshot with exact source observations | Accepted at intermediate scope with T03; native NOT RUN |
| T03 | File reads, history and change list settle once; read-before-write only from a delivered file read; denial and busy are not swallowed; at-hand from reads only; metadata search over the working overlay | Accepted at intermediate scope; native NOT RUN |
| T04 | A04 codec, seal and publication corrections and codec harness reconciled; settled reads are final; mutation preparation reads record nothing; native proofs authored | Candidate, awaiting review |
| Qualification | Native corrective qualification | Not yet assigned |

## Current retrieval behavior

**Settlement.** `read_file`, `list_files`, `grep`, `search_documents`, `document_history` and `list_changes` settle through `effects/settle-read.ts`: the final result is validated against the tool's output contract and byte bound, its bytes are stored as authoritative story content, and one effect row with the digest and served observations is committed under the shared content scope lock and the member and attempt fence. Nothing is delivered before that commit.

- Every Story Play source digest of a result must exist and be live at settlement: erased is `content-erased`, missing is corruption.
- A successful read row is final. A later call with the same effect key, or a key held by another tool or intent, is refused `effect-held` with no new bytes, digest or observation. A reserved, invoked or recoverably refused row of the same call may still settle. No result is replayed: recovery belongs to the durable owner.
- A refusal records its status with no observation or result. A mutation never takes over another call's key, and a mutation refusal never overwrites a receipted mutation. Lost authority replaces any other refusal and writes no row. An uncertain commit is not retried.
- Refusals are classified in one place, `working/refusals.ts`: corruption and `PermissionError` are `failed`; an unknown error writes no row.
- `read_file` and `list_files` keep the native Mastra tools. The providers are built per call, write no effect rows of their own and report each body they return; `writer/file-reads.ts` settles the call over its projected output.
- `write_file`, `edit_file` and `delete` get the same providers, so their preparation reads write no row and grant nothing. An applied mutation commits its row with its receipt. A call known to have applied nothing, an unmatched edit included, records a receiptless outcome (`writer/file-writes.ts`); so do the refusals of `move_file` and `discard_change` decided before the provider. Unknown outcomes, denied calls and invalid input record nothing.

**Codec saturation.** Every decompressing codec call takes a permit; saturation is the transient `CodecBusyError`. Writer tools and seal return recoverable `busy`; publication passes it through and the caller's transaction rolls back whole ([Story Play README](../../../../../packages/domain/story-play/README.md#codec-saturation)).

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
- **Live saturation timing.** The Collections native saturation case still depends on keeping real admission full.
- The contracted single retry on `40001` while opening is kept. Lock-free plain reads are not expected to raise it.

## Reconciled input

A04 (with the A03 codec admission correction), candidate `5171f653aa8e758be49801d0718c4bbff753ac1a` over `fcb820b6310f6044634512db3a8655840abd667d`, is reconciled here. Its codec, contract, harness, publication, seal and Collections parts are taken as written, except that the publication rollback case now raises `CodecBusyError` at a chosen statement instead of relying on live saturation, and both saturation helpers are bounded. Its workspace tracking and refusal mapping are superseded by T03. A03/A04 results remain evidence of their own revisions.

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
| T04 build and typecheck; lint of changed files; no new strict-quality message in changed source; unit Story Play 121/121, Stories 19/19, Text Versioning 13/13, Agents 131/131, Collections 172/172; codec harness `--smoke` 63 pass, 0 fail (Node 24.19.0) | PASS |
| T04 native cases: `effect-custody`, `writer-joint` (effect census, adopted read), `publication`, `seal` and Collections `indexed-search` | Authored and typechecked, NOT RUN |
| T04 `repo:code-quality:changed` | NOT VERIFIED: the script cannot launch pnpm in this environment |
| Full codec capacity matrix (G03/STOR-Q1) | NOT RUN |
| Corrective qualification | NOT RUN |
