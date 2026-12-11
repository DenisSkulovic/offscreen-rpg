# WVW-R02 | Retrieval correction

**State: SOURCE JOINED — INDEPENDENT ACCEPTANCE PENDING.** Compact corrective Change in the [Wave V writer group](../EPIC.md). Source is on `main` `3876988b4a767c11478beff15d44ed5ff8e8a66a` (HOR baseline freeze, 2026-12-07). Not Design acceptance. Not operational activation.

## Commission and custody

| Item               | Value                                                                                                                                                                                                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Commission         | The central supervisor commissioned WVW-R02 on 2026-12-07 (construction commission update, relayed to the implementing agent in its session). Remaining tasks follow their dependencies and review boundaries without further routine owner approval.                                                                     |
| Baseline           | `main` `13ac46a228ccad2208673a97d8afa011695eaf38`. For qualification, `main` `d4502798ead404f5c9c6fedbf6bc8848c770aa97` was merged at `88fb639239ea7a651a0d45bcfc87d207166f23ff` without conflicts.                                                                                                                       |
| Branch             | `change/wvw-r02-retrieval-correction`, worktree `offscreen-rpg-wvw-r02`.                                                                                                                                                                                                                                                  |
| Integration target | Joined to `main` `3876988b4a767c11478beff15d44ed5ff8e8a66a` with Wave VI admission and execution retained. Historical target `implementation/domain-wave-v` `a67158ac2` remains for lane custody until refreshed.                                                                                                         |
| Acceptance owner   | Wave V acceptance lead.                                                                                                                                                                                                                                                                                                   |
| Reviews            | T01 and T03 source reviews: ACCEPT at intermediate scope. T04 source review: ACCEPT for qualification.                                                                                                                                                                                                                    |
| Decisions          | T03: authoritative tool-result storage is retained (CONVERGENCE §4.1–4.2); `eraseContent` stays exact-digest erasure.                                                                                                                                                                                                     |
| Join (2026-12-07)  | Owner-authorized HOR consolidation: selective merge of `change/wvw-r02-retrieval-correction` onto current `main`, not a wholesale `implementation/domain-wave-v` replacement. Conflicts in `writer/compose.ts`, README and writer unit tests resolved in favor of Wave VI turn hosting plus WVW-R02 retrieval settlement. |

## Scope

Correct the identified defects of Wave V retrieval:

- retrieval correctness;
- authority;
- effect settlement;
- observation;
- reconciliation of the A04 codec saturation candidate;
- focused corrective qualification.

Out of scope: a general retrieval rewrite, schema or storage format changes, new dependencies. The historical WVW-07, WVW-08 and WVW-09 records and receipts stay as they are.

Contract: [WVW-07 "Read fence"](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-07-story-play-working/ISSUE.md).

## Tasks

| Task | Outcome                                                                                                                                                                                                  | State                                   |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| T01  | Ranked search reads authority checks, working-set check, masked ids, base search and working ranking from one `REPEATABLE READ` snapshot                                                                 | Accepted at intermediate scope          |
| T02  | One read settlement for ranked search and grep; grep is one aggregate operation over one snapshot with exact source observations                                                                         | Accepted at intermediate scope with T03 |
| T03  | File reads, history and change list settle once; read-before-write only from a delivered file read; denial and busy are not swallowed; at-hand from reads only; metadata search over the working overlay | Accepted at intermediate scope          |
| T04  | A04 codec, seal and publication corrections and codec harness reconciled; settled reads are final; mutation preparation reads record nothing; native proofs authored                                     | Accepted for qualification              |
| T05  | Merge of current `main`; an unapplied file write answers as a refusal; lost authority outranks it; native corrective qualification                                                                       | PASS, awaiting independent acceptance   |

## Current retrieval behavior

**Settlement.** `read_file`, `list_files`, `grep`, `search_documents`, `document_history` and `list_changes` settle through `effects/settle-read.ts`: the final result is validated against the tool's output contract and byte bound, its bytes are stored as authoritative story content, and one effect row with the digest and served observations is committed under the shared content scope lock and the member and attempt fence. Nothing is delivered before that commit.

- Every Story Play source digest of a result must exist and be live at settlement: erased is `content-erased`, missing is corruption.
- A successful read row is final. A later call with the same effect key, or a key held by another tool or intent, is refused `effect-held` with no new bytes, digest or observation. A reserved, invoked or recoverably refused row of the same call may still settle. No result is replayed: recovery belongs to the durable owner.
- A refusal records its status with no observation or result. A mutation never takes over another call's key, and a mutation refusal never overwrites a receipted mutation. Lost authority replaces any other refusal and writes no row. An uncertain commit is not retried.
- Refusals are classified in one place, `working/refusals.ts`: corruption and `PermissionError` are `failed`; an unknown error writes no row.
- `read_file` and `list_files` keep the native Mastra tools. The providers are built per call, write no effect rows of their own and report each body they return; `writer/file-reads.ts` settles the call over its projected output.
- `write_file`, `edit_file` and `delete` get the same providers, so their preparation reads write no row and grant nothing. An applied mutation commits its row with its receipt. A call known to have applied nothing records a receiptless outcome (`writer/file-writes.ts`), and where Mastra answered it with text, as for an unmatched edit, the model gets recoverable `no-change` with that text, bounded. If authority is lost before the outcome is recorded, the call is `denied` and writes no row. The refusals of `move_file` and `discard_change` decided before the provider are recorded the same way. Unknown outcomes, denied calls and invalid input record nothing.

**Codec saturation.** Every decompressing codec call takes a permit; saturation is the transient `CodecBusyError`. Writer tools and seal return recoverable `busy`; publication passes it through and the caller's transaction rolls back whole ([Story Play README](../../../../../../../packages/domain/story-play/README.md#codec-saturation)).

**Read-before-write.** A record is made only for a working document whose body a successful, settled `read_file` delivered, keyed by scope and document id. A path and a time make none. Search, grep, listing, stat and an edit tool's own reads grant nothing. Mastra drops the record after any `edit_file` that returns, one that changed nothing included, so the next edit is `read-required` until the file is read again.

**Observations.** `working:<area>` at the effective revision (a discarded base document keeps its discard revision), `adoption:<collection_id>@<edition>` at the edition, and `draft` (retained draft id, `created_at_sequence`). A listing, history or change list serves none.

**At hand** (CAM-E2-D5/Q5): only successful `read_file` observations and accepted supporting changes. Search and grep observations stay as evidence.

**Grep and ranked search** read lock-free from one `REPEATABLE READ` snapshot. Grep mounts only produce candidates: all selected mounts share the snapshot, one matcher and one deadline; candidates are ordered by path then line and cut once; a failing mount discards all of them. The first metadata page merges the masked base page with live working candidates, matched case-sensitively and literally on path, pinned title (or the publication title of a new document) and labels, ordered by path then document id.

**Denial.** `AuthorityDenied` carries the marker Agents matches, so a denial inside a Mastra tool is `denied`, also when Mastra swallows it.

## Open findings

- **Derivative withdrawal is not solved.** A settled result is its own authoritative content row holding what was returned, file bodies included. Erasing a source digest does not erase these copies and nothing links them. For the player-data-lifecycle and DUR counterparts.
- **Storage growth.** Each successful read call stores up to its output bound as authoritative content with no release path.
- **Metadata paging.** A base item pushed off the first metadata page by a working item is not on the base cursor's next page. The page reports `incomplete`.
- **Truncated file reads.** Mastra cuts a long `read_file` result by tokens. The delivered read still permits editing the whole document, as before.
- **Live saturation timing.** The Collections native saturation case still depends on keeping real admission full. It reached that condition in its single qualification run.
- **Retried applied edit.** Repeating an applied `edit_file` under the same effect key finds the old text gone and returns Mastra's text unchanged, while the row keeps its receipt. No result is replayed; no durable retry exists yet.
- The contracted single retry on `40001` while opening is kept. Lock-free plain reads are not expected to raise it.

## Reconciled input

A04 (with the A03 codec admission correction), candidate `5171f653aa8e758be49801d0718c4bbff753ac1a` over `fcb820b6310f6044634512db3a8655840abd667d`, is reconciled here. Its codec, contract, harness, publication, seal and Collections parts are taken as written, except that the publication rollback case now raises `CodecBusyError` at a chosen statement instead of relying on live saturation, and both saturation helpers are bounded. Its workspace tracking and refusal mapping are superseded by T03. A03/A04 results remain evidence of their own revisions.

## Proof

Source construction proof (Node 24.19.0):

| Proof                                                                                                                                                                                                                                                                                            | State                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| T01 build, typecheck, lint of changed files; Collections unit 172/172, Story Play unit 96/96                                                                                                                                                                                                     | PASS                                                            |
| T02 build and typecheck; lint of changed files; Story Play unit 103/103, Collections unit 172/172, Agents unit 125/125                                                                                                                                                                           | PASS                                                            |
| T03 build and typecheck; lint of changed `.ts` files; no new strict-quality message in touched source; Story Play unit 115/115, Stories unit 19/19, Collections unit 172/172, Agents unit 131/131                                                                                                | PASS                                                            |
| T04 build and typecheck; lint of changed files; no new strict-quality message in changed source; unit Story Play 121/121, Stories 19/19, Text Versioning 13/13, Agents 131/131, Collections 172/172; codec harness `--smoke` 63 pass, 0 fail (still valid: the codec package is unchanged since) | PASS                                                            |
| T05 on the merged tree: build and typecheck (16/16 tasks); lint and strict-quality of changed files; unit Story Play 127/127, Stories 36/36, Agents 135/135, Collections 183/183, Text Versioning 13/13, Storyteller 33/33                                                                       | PASS                                                            |
| `repo:code-quality:changed` (T02–T05)                                                                                                                                                                                                                                                            | NOT VERIFIED: the script cannot launch pnpm in this environment |

### Native qualification (T05, 2026-12-07)

Environment: WSL2, Node 24.19.0; one disposable `postgres:18.7-trixie` (`sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328`, the `compose.yaml` pin), limits 1 GiB memory without swap, 256 PIDs, 2 CPUs, random loopback port, synthetic password. Suites ran serially.

| Command                                                                                                                            | Revision                                   | Result                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------- |
| `pnpm --filter @offscreen/story-play test:integration`                                                                             | `9c9622dc8`                                | 175 pass, 1 fail (fixture: edit without the re-read Mastra requires), 91.6 s |
| same                                                                                                                               | `181f2947f`                                | 176/176, 0 skipped, 97.7 s                                                   |
| same, final                                                                                                                        | `e686c08424e6db5444a32097c5f8845945679ca2` | **179/179, 0 skipped, 99.4 s**                                               |
| `tsc -p tsconfig.test.json && node --test --test-concurrency=1 build/test/integration/indexed-search.integration.js` (Collections) | `9c9622dc8` (no later change reaches it)   | **10/10, 0 skipped, 22.6 s**                                                 |

Peaks: PostgreSQL cgroup 870 MiB of 1 GiB (page cache included) with no limit or OOM event, 20 PIDs, no CPU throttling, about 104 MB of data; Node resident 793 MB (Story Play), 1.32 GB (Collections). The container and its volume were removed by exact identity; the port was free afterwards and no other container was touched.

| Required proof                                            | State                                                     | Native witness                                                          |
| --------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------- |
| Ranked edit and discard races, metadata overlay           | PASS                                                      | `search-overlay`                                                        |
| Aggregate grep snapshot, ordering, output bound, deadline | PASS                                                      | `grep-native`; `writer-joint` "Grep safety"                             |
| Authority replacement during retrieval                    | PASS                                                      | `search-overlay`, `grep-native`                                         |
| Source erasure before final settlement                    | PASS for grep and ranked search; file reads are unit only | `search-overlay`, `grep-native`                                         |
| File-read identity, stale CAS, read-before-write          | PASS                                                      | `file-reads`, `effect-custody`, `working`, `effects-concurrency`        |
| Real authority denial through Mastra                      | PASS                                                      | `file-reads` (listing), `effect-custody` (edit, lost at the last fence) |
| Effect-key ownership and successful-read immutability     | PASS                                                      | `effect-custody`, `working`                                             |
| Known refusal, applied mutation, lost acknowledgement     | PASS                                                      | `effect-custody`, `seal`, `working`                                     |
| Tool-result digest and observation custody                | PASS                                                      | `file-reads`, `grep-native`, `search-overlay`, `writer-joint` census    |
| At hand: no search hits, adopted reads included           | PASS                                                      | `writer-joint` CAM-Q5                                                   |
| Seal rollback and retry after codec busy                  | PASS (injected busy: proves rollback, not saturation)     | `seal`                                                                  |
| Publication rollback and retry with the same identities   | PASS (injected busy: proves rollback, not saturation)     | `publication`                                                           |
| Collections saturation without silent missing content     | PASS (real admission)                                     | Collections `indexed-search`; admission itself: Text Versioning unit    |
| Joint writer scenarios                                    | PASS                                                      | `writer-joint`                                                          |

NOT RUN: full codec capacity matrix (G03/STOR-Q1), storage load matrix, dump/restore (G04/STOR-Q4), replication, the other Collections native suites, other packages' native suites, any hosted Worker or provider path.
