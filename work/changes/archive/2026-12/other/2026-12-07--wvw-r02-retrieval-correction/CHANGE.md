# WVW-R02 | Retrieval correction

**State: DONE at corrective scope (2026-12-07).** Independent corrective acceptance: **ACCEPT** of source `e686c08424e6db5444a32097c5f8845945679ca2` with receipt `44f98eecc85a6e6bd2380d6fb8d2bd06db4db450`; native Story Play 179/179 and Collections indexed-search 10/10 accepted with zero skipped, and the A04 reconciliation accepted at corrective scope. Compact corrective Change in the [Wave V writer group](../../../../open/wave-v-writer/README.md). The group stays open; its [remaining obligations](../../../../open/wave-v-writer/README.md#open-design-obligations) are not passed.

## Commission and custody

| Item | Value |
| --- | --- |
| Commission | The central supervisor commissioned WVW-R02 on 2026-12-07 (construction commission update, relayed to the implementing agent in its session). Remaining tasks follow their dependencies and review boundaries without further routine owner approval. |
| Baseline | `main` `13ac46a228ccad2208673a97d8afa011695eaf38`. For qualification, `main` `d4502798ead404f5c9c6fedbf6bc8848c770aa97` was merged at `88fb639239ea7a651a0d45bcfc87d207166f23ff` without conflicts. |
| Branch | `change/wvw-r02-retrieval-correction`, worktree `offscreen-rpg-wvw-r02`; retired after the join. |
| Integration target | `implementation/domain-wave-v`. Refreshed from `main` `db673ffd38628a0491a45eb2f1030c6416712515` (from `2fb3d4ee54c8cbe510e7a0c19863e8caff384977`) before the join. Since the qualified tree only the RH-03 verification-manager retirement and one `package.json` line moved outside documentation, so the native proof was not repeated. |
| Acceptance owner | Wave V acceptance lead. |
| Reviews | T01 and T03 source reviews: ACCEPT at intermediate scope. T04 source review: ACCEPT for qualification. Independent corrective acceptance: ACCEPT. |
| Decisions | T03: authoritative tool-result storage is retained (CONVERGENCE §4.1–4.2); `eraseContent` stays exact-digest erasure. |
| Not authorized | No `main` publication under this Change, no provider calls, shared database or deployment. The full codec capacity matrix, storage load matrix, dump/restore and replication were not assigned. Native PostgreSQL was authorized for T05 only, on an independently owned disposable instance. |

## Scope

Correct the identified defects of Wave V retrieval:

- retrieval correctness;
- authority;
- effect settlement;
- observation;
- reconciliation of the A04 codec saturation candidate;
- focused corrective qualification.

Out of scope: a general retrieval rewrite, schema or storage format changes, new dependencies. The historical WVW-07, WVW-08 and WVW-09 records and receipts stay as they are.

Contract: [WVW-07 "Read fence"](../2026-12-06--wvw-07-story-play-working/CHANGE.md).

## Tasks

| Task | Outcome | State |
| --- | --- | --- |
| T01 | Ranked search reads authority checks, working-set check, masked ids, base search and working ranking from one `REPEATABLE READ` snapshot | Accepted at intermediate scope |
| T02 | One read settlement for ranked search and grep; grep is one aggregate operation over one snapshot with exact source observations | Accepted at intermediate scope with T03 |
| T03 | File reads, history and change list settle once; read-before-write only from a delivered file read; denial and busy are not swallowed; at-hand from reads only; metadata search over the working overlay | Accepted at intermediate scope |
| T04 | A04 codec, seal and publication corrections and codec harness reconciled; settled reads are final; mutation preparation reads record nothing; native proofs authored | Accepted for qualification |
| T05 | Merge of current `main`; an unapplied file write answers as a refusal; lost authority outranks it; native corrective qualification | Accepted |

## Behavior and limitations

The constructed retrieval behavior and its limitations are maintained in the [Story Play README](../../../../../../packages/domain/story-play/README.md#retrieval-and-effect-settlement). Obligations that outlive this Change are in the [group register](../../../../open/wave-v-writer/README.md#open-design-obligations).

## Reconciled input

A04 (with the A03 codec admission correction), candidate `5171f653aa8e758be49801d0718c4bbff753ac1a` over `fcb820b6310f6044634512db3a8655840abd667d`, is reconciled here. Its codec, contract, harness, publication, seal and Collections parts are taken as written, except that the publication rollback case now raises `CodecBusyError` at a chosen statement instead of relying on live saturation, and both saturation helpers are bounded. Its workspace tracking and refusal mapping are superseded by T03. A03/A04 results remain evidence of their own revisions.

## Proof

Source construction proof (Node 24.19.0):

| Proof | State |
| --- | --- |
| T01 build, typecheck, lint of changed files; Collections unit 172/172, Story Play unit 96/96 | PASS |
| T02 build and typecheck; lint of changed files; Story Play unit 103/103, Collections unit 172/172, Agents unit 125/125 | PASS |
| T03 build and typecheck; lint of changed `.ts` files; no new strict-quality message in touched source; Story Play unit 115/115, Stories unit 19/19, Collections unit 172/172, Agents unit 131/131 | PASS |
| T04 build and typecheck; lint of changed files; no new strict-quality message in changed source; unit Story Play 121/121, Stories 19/19, Text Versioning 13/13, Agents 131/131, Collections 172/172; codec harness `--smoke` 63 pass, 0 fail (still valid: the codec package is unchanged since) | PASS |
| T05 on the merged tree: build and typecheck (16/16 tasks); lint and strict-quality of changed files; unit Story Play 127/127, Stories 36/36, Agents 135/135, Collections 183/183, Text Versioning 13/13, Storyteller 33/33 | PASS |
| `repo:code-quality:changed` (T02–T05) | NOT VERIFIED: the script cannot launch pnpm in this environment |

### Native qualification (T05, 2026-12-07)

Environment: WSL2, Node 24.19.0; one disposable `postgres:18.7-trixie` (`sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328`, the `compose.yaml` pin), limits 1 GiB memory without swap, 256 PIDs, 2 CPUs, random loopback port, synthetic password. Suites ran serially.

| Command | Revision | Result |
| --- | --- | --- |
| `pnpm --filter @offscreen/story-play test:integration` | `9c9622dc8` | 175 pass, 1 fail (fixture: edit without the re-read Mastra requires), 91.6 s |
| same | `181f2947f` | 176/176, 0 skipped, 97.7 s |
| same, final | `e686c08424e6db5444a32097c5f8845945679ca2` | **179/179, 0 skipped, 99.4 s** |
| `tsc -p tsconfig.test.json && node --test --test-concurrency=1 build/test/integration/indexed-search.integration.js` (Collections) | `9c9622dc8` (no later change reaches it) | **10/10, 0 skipped, 22.6 s** |

Peaks: PostgreSQL cgroup 870 MiB of 1 GiB (page cache included) with no limit or OOM event, 20 PIDs, no CPU throttling, about 104 MB of data; Node resident 793 MB (Story Play), 1.32 GB (Collections). The container and its volume were removed by exact identity; the port was free afterwards and no other container was touched.

| Required proof | State | Native witness |
| --- | --- | --- |
| Ranked edit and discard races, metadata overlay | PASS | `search-overlay` |
| Aggregate grep snapshot, ordering, output bound, deadline | PASS | `grep-native`; `writer-joint` "Grep safety" |
| Authority replacement during retrieval | PASS | `search-overlay`, `grep-native` |
| Source erasure before final settlement | PASS for grep and ranked search; file reads are unit only | `search-overlay`, `grep-native` |
| File-read identity, stale CAS, read-before-write | PASS | `file-reads`, `effect-custody`, `working`, `effects-concurrency` |
| Real authority denial through Mastra | PASS | `file-reads` (listing), `effect-custody` (edit, lost at the last fence) |
| Effect-key ownership and successful-read immutability | PASS | `effect-custody`, `working` |
| Known refusal, applied mutation, lost acknowledgement | PASS | `effect-custody`, `seal`, `working` |
| Tool-result digest and observation custody | PASS | `file-reads`, `grep-native`, `search-overlay`, `writer-joint` census |
| At hand: no search hits, adopted reads included | PASS | `writer-joint` CAM-Q5 |
| Seal rollback and retry after codec busy | PASS (injected busy: proves rollback, not saturation) | `seal` |
| Publication rollback and retry with the same identities | PASS (injected busy: proves rollback, not saturation) | `publication` |
| Collections saturation without silent missing content | PASS (real admission) | Collections `indexed-search`; admission itself: Text Versioning unit |
| Joint writer scenarios | PASS | `writer-joint` |

NOT RUN: full codec capacity matrix (G03/STOR-Q1), storage load matrix, dump/restore (G04/STOR-Q4), replication, the other Collections native suites, other packages' native suites, any hosted Worker or provider path.
