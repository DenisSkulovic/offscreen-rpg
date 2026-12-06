# STOR-INV-1 | Physical text storage and versioning

**Standing:** owner-commissioned architecture investigation, 2026-12-06. Reopens [LIB-E2-D2](E2-CONSOLIDATED.md#6-remaining-decisions-and-qualification) and [DOM-E2-D3](../game-domain-decomposition/E2-CONSOLIDATED.md#5-remaining-decisions), and affects the Story Play body store ([Wave VI CONVERGENCE](../../committee/first-playable/CONVERGENCE.md) §3.3, §4).

- **Recommendation status:** proposed. It needs independent review and explicit owner ratification before adoption, schema generation or resumed construction.
- **Not a construction commission.**
- **Baseline:** `main` `4db8fbffc`; construction branch `implementation/domain-wave-v` `26a3e2d2f`.
- **Lab:** [specimens/storage-lab](specimens/storage-lab/), with scripts and raw results.

## Containment (in force)

- WVW-07/08/09 work that depends on body storage is held ([group index](../../../changes/open/wave-v-writer/README.md)).
- `@offscreen/text-versioning` is retained.
- Completed Wave V source, migrations 0003/0004, tests, branches and evidence are preserved.
- Unrelated work continues.

## 1. Answer in brief

The owner's assessment is correct, and the gap is larger than suspected.

- The constructed design (A) stores **2.6–4.8× more bytes than the logical text itself**, and writes **7–10.5× the logical bytes to WAL**.
- That is not because of full bodies. It is because every distinct historical body is full-text indexed twice: a tsvector chunk table plus a trigram GIN.
- Full bodies without that index still only compress 1.1–1.5×. PostgreSQL TOAST compresses each value alone and shares nothing between similar revisions.

**Recommendation (E, a PostgreSQL hybrid):**
- **History:** keep exact history in PostgreSQL as **insert-only, scope-local, bounded zstd delta chains**. This is the revlog / Git-pack technique, using a maintained codec.
- **Current text:** hold it in a **derived current-text projection**. That projection is also the only eager search index.
- **History search:** serve it on demand.

**What stays unchanged:**
- Logical identity (SHA-256 digest of the exact text).
- Editions, intervals, grants, receipts, managed publication, adoption, Story Play references.
- Transactional atomicity.

**Measured on identical traces:**
- History is 5.6–74× smaller than logical (36.6× on a frequently edited document).
- WAL is 0.01–0.19× logical.
- Writes take 4–41 ms (p50).
- Sequential historical reads take 2–55 ms (p50) for 0.1–8 MiB documents.

**Projected for a 10,000-story fleet:** about **1.5 TB**, against **112 TB** for the constructed design and 27 TB for lz4 full bodies without search.

## 2. What the earlier evidence did and did not show

| Earlier evidence | What it compared | Why it does not decide the question |
| --- | --- | --- |
| Git E3b (workspace reuse) | Git packing vs complete collection snapshots | Per-collection copies were never the alternative. It says nothing about one document's revision chain. |
| LIB-Q3 (`collections.integration.ts:888`) | Changed-document bodies vs whole-collection snapshots | Its text is `'The ledger recorded …'.repeat(180)`, which compresses almost perfectly within one value. It measures dedupe of unchanged documents, not the cost of thousands of similar revisions. |
| Text Versioning lab (2026-11, synthetic) | Anchored COPY/ADD vs compressed snapshots | Valid for its question, but it never compared chained deltas, Git or PostgreSQL, and its 512 KiB cap was removed later. |

The December 5 consolidation recorded the storage question as settled by E3b. The original economical-history objective (Text Versioning E1 §1, §6) was not carried forward into a comparison of physical representations.

## 3. Industry practice (researched 2026-12-06)

**Documented facts:**
- **Bounded reconstruction.** Every mature text-history system stores deltas between similar revisions and bounds reconstruction work explicitly:
  - Git packs: window 10, depth 50; `gc --aggressive` uses window 250.
  - Mercurial revlog: chain payload ≤ 2× the text; sparse-revlog chains up to 1,000.
  - Subversion FSFS: skip-deltas give lg N steps, after a linear run of 16.
  - MediaWiki DiffHistoryBlob: at most 100 items or 10 MB per blob, and the current revision is kept separately.
- **TOAST compression.** PostgreSQL 18 TOAST offers only pglz and lz4, per value. zstd TOAST is not committed (CF 5702).
- **Search scope.** Production search systems index current or head content, not every revision:
  - GitHub code search: default branch only.
  - Zoekt: branch heads.
  - CirrusSearch: current page text. Wikimedia declined full-history indexing because it "would basically double our storage requirements".
- **Git as a server-side store** needs its own replication (GitHub Spokes, GitLab Gitaly and Praefect), plus heuristic repacking and grace-period pruning. Ref writes are serialized per repository. The main Node binding (nodegit) is archived.
- **zstd raw-content dictionary deltas** (`--patch-from`) are a maintained mechanism. Node 24 exposes zstd with a `dictionary` option (stability: experimental).
- **Content-defined chunking** (restic, borg) uses 0.5–8 MiB chunks. Inference: a one-line edit to an 8 MiB document re-stores a whole chunk.

Inference is limited to how these practices apply to Offscreen. No proprietary architecture is assumed.

**Primary sources:**
- [Git pack-objects](https://git-scm.com/docs/git-pack-objects), [git-gc](https://git-scm.com/docs/git-gc), [reftable](https://git-scm.com/docs/reftable), [GitHub: Scaling monorepo maintenance](https://github.blog/open-source/git/scaling-monorepo-maintenance/), [Gitaly housekeeping](https://docs.gitlab.com/administration/housekeeping/)
- [Mercurial `deltas.py`](https://foss.heptapod.net/mercurial/mercurial-devel/-/raw/branch/default/mercurial/revlogutils/deltas.py), [SVN skip-deltas](https://svn.apache.org/repos/asf/subversion/trunk/notes/skip-deltas), [MediaWiki DiffHistoryBlob](https://github.com/wikimedia/mediawiki/blob/master/includes/HistoryBlob/DiffHistoryBlob.php), [compressOld.php](https://www.mediawiki.org/wiki/Manual:CompressOld.php)
- [PostgreSQL 18 TOAST](https://www.postgresql.org/docs/18/storage-toast.html), [`default_toast_compression`](https://www.postgresql.org/docs/18/runtime-config-client.html), [GIN](https://www.postgresql.org/docs/18/gin.html), [CF 5702](https://commitfest.postgresql.org/patch/5702)
- [Node 24 zlib zstd](https://nodejs.org/docs/latest-v24.x/api/zlib.html#class-zstdoptions), [zstd manual (`--patch-from`)](https://github.com/facebook/zstd/blob/dev/programs/zstd.1.md)
- [GitHub code search scope](https://docs.github.com/en/search-github/github-code-search/about-github-code-search), [Zoekt design](https://github.com/sourcegraph/zoekt/blob/main/doc/design.md), [Wikimedia T22784](https://phabricator.wikimedia.org/T22784)
- [restic](https://restic.readthedocs.io/en/stable/100_references.html), [borg](https://borgbackup.readthedocs.io/en/stable/internals/data-structures.html)

## 4. Workload and method

**Corpus.**
- Prose: eight public-domain novels, 9 MB.
- Notes: the repository's own Markdown documentation, as structured technical text.
- New text inserted by edits is unseen material (fresh paragraphs), not repetition.

**Edit traces.** Deterministic (seed 20261206). The frequent-edit mix is:

| Edit | Share |
| --- | --- |
| Small local edit | 35% |
| Append | 25% |
| Insert near beginning | 10% |
| Scattered edits | 15% |
| Extensive rewrite (30–60% of paragraphs) | 7% |
| Move | 3% |
| Delete | 5% |

**Histories.**

| Id | History | Revisions | Logical |
| --- | --- | ---: | ---: |
| H1 | Frequently edited notes, 20→160 KiB | 1,000 | 106 MiB |
| H2 | 200 passages, 3–8 KiB, 3–7 working revisions each | 1,023 | 5.9 MiB |
| H3 | 2.6 MB manuscript-scale document | 300 | 760 MiB |
| H4 | 8 MiB boundary document | 50 | 382 MiB |
| H5 | Rewrite-heavy 40 KiB document | 200 | 11 MiB |
| H6 | Append-mostly timeline, 1→622 KiB | 1,000 | 307 MiB |
| H7 | Fork at revision 300 of a 600-revision trunk, +300 revisions | 900 | 95 MiB |

**Runs.** Every strategy reads the identical revision files.
- **In-process:** payload bytes, Node 24.19.0.
- **Native Git 2.43:** `fast-import`, then default and aggressive `repack`, and `cat-file --batch` reads.
- **Native PostgreSQL 18.7:** disposable container, created and removed. Measured: heap, TOAST, indexes, `pg_current_wal_lsn` WAL deltas, per-write latency, recursive-CTE reads, and 8 concurrent readers.
- The **constructed** PostgreSQL variant uses migration 0003's DDL for `document_body` and `document_search_chunk` verbatim, and the source's chunking logic.

**Not run:**
- Real agent edit traces.
- Replicated or managed PostgreSQL.
- Backup/restore timing.
- Object storage.
- Production-sized fleets (projected only, §6).

## 5. Measured results

### 5.1 Storage (logical ÷ physical; higher is better)

| Strategy | Passages H2 | Notes H1 | Fork H7 | Append H6 | Rewrite H5 | 2.6 MB H3 | 8 MiB H4 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **A** constructed: pglz bodies + per-body search (PG native) | 0.21 | 0.36 | 0.36 | 0.38 | 0.29 | 0.38 | 0.38 |
| A′ lz4 full bodies, no index (PG native; `story_play_content` shape) | 1.05 | 1.52 | 1.52 | 1.55 | 1.38 | 1.40 | 1.40 |
| Full zstd-3 per revision (payload) | 2.0 | 2.5 | 2.5 | 2.7 | 2.3 | 2.6 | 2.6 |
| **B** Text Versioning v2 as built (payload) | 4.3 | 9.2 | 9.0 | stops at rev 815 (>512 KiB) | 4.7 | refused | refused |
| B, caps lifted (same codec and policy) | 4.3 | 9.2 | 9.0 | 38.2 | 4.7 | 10.6 | 59.8 |
| **C** Git default repack | 5.0 | 15.2 | 14.8 | 126 | 4.2 | 19.4 | 40.5 |
| C Git aggressive repack | 5.0 | 44.2 | 47.2 | 455 | 6.4 | 65.9 | 120 |
| **D** anchored zstd single hop (TV policy, maintained codec) | 5.1 | 8.3 | 8.1 | 44.9 | 4.7 | 10.8 | 63.0 |
| **D** chained zstd, depth ≤ 32, chain ≤ 2× (PG native, incl. row/TOAST overhead) | 5.6 | 36.6 | 37.3 | 74.3 | 7.7 | 39.9 | 61.1 |
| E MediaWiki-style 16 MiB segments + 16 hot full bodies (payload) | 8.8 | 31.4 | 33.9 | 43.8 | 8.0 | 11.9 | 4.2 |

**Observations:**
- **Anchored single-hop deltas plateau.** This applies to B and to anchored zstd: each delta re-encodes all drift since the anchor, so ordinary frequently edited documents stay near 8–9×.
- **Chained deltas grow with history length.** They pay only for the change at each step.
- **Git aggressive is the size floor.** It is 1.2–2× smaller than bounded chains on ordinary and large documents, and 6× smaller on append-mostly.

### 5.2 Write cost and WAL (PG native)

| Strategy | Write p50 / p95, notes | Write p50, 2.6 MB | Write p50, 8 MiB | WAL ÷ logical |
| --- | --- | ---: | ---: | ---: |
| A constructed | 31 / 92 ms | 721 ms | 2,192 ms | 6.0–10.5 |
| A′ lz4, no index | 4.5 / 6.1 ms | 27 ms | 67 ms | 0.67–0.92 |
| D chained zstd | 3.9 / 6.1 ms | 18 ms | 41 ms | 0.01–0.19 |

**Other write and maintenance costs:**
- Text Versioning's JavaScript COPY/ADD encoder costs 9 ms per revision (notes), 227 ms (2.6 MB) and 425 ms (8 MiB).
- Git aggressive repack of H3 took 54 s for one document history.

### 5.3 Read latency

| Read path | Notes p50 / p95 | Append | 2.6 MB | 8 MiB |
| --- | --- | --- | --- | --- |
| A′ full body, PG sequential | 0.5 / 1.0 ms | 1.0 / 2.1 | 4.9 / 6.8 | 17.9 / 22.9 |
| D chain, PG sequential (1 recursive-CTE round trip + decode) | 1.9 / 4.2 | 3.4 / 7.5 | 22.3 / 58.4 | 55.0 / 124 |
| D chain, 8 concurrent readers in one Node process | 7.6 / 17.5 | 19.2 / 68.7 | 162 / 348 | 419 / 652 |
| C Git `cat-file --batch` | 0.5 / 1.9 | 0.9 / 4.6 | 12.5 / 46.6 | 108 / 186 |
| E cold segment (16 MiB) | 9.5 | 5.7 | 7.9 | 12.9 |

The concurrent chain figures used synchronous zstd on one event loop. Production decoding must use the asynchronous (thread-pool) API or a worker. Current-text reads do not decode chains in the recommendation (§7).

### 5.4 Codec findings

- **The default zstd level-3 hash table cannot index a multi-MB dictionary.** An 8 MiB small edit produced a 2.7 MB "delta".
  - With the window sized to base + target (the `--patch-from` rule) at level 9, the same delta is **877 bytes in 31 ms**: 315 B in 14 ms at 2.6 MB, 73 B in 1 ms at 150 KiB.
  - This is the selected parameterization.
- **Format portability, measured.** Deltas written by Node 24.19.0 decode byte-exactly with the reference **zstd 1.5.4 CLI** (`--patch-from` and `-D`). The persisted format does not depend on Node's experimental API surface; a maintained binding or the CLI can read it.

## 6. Projection (assumptions explicit)

**Assumed story profiles** (all revisions retained, per OD-W6-4):

| Profile | Passage revisions | Notes revisions | Append | Rewrite | 2.6 MB | 8 MiB | Logical |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| small | 1,500 | 2,000 | 0 | 100 | 0 | 0 | 0.24 GB |
| ordinary | 5,000 | 30,000 | 2,000 | 1,000 | 0 | 0 | 4.1 GB |
| heavy | 25,000 | 200,000 | 5,000 | 5,000 | 600 | 0 | 26 GB |
| worst | 25,000 | 200,000 | 5,000 | 5,000 | 3,000 | 400 | 36 GB |

**Fleet mix:** 60% small, 30% ordinary, 9% heavy, 1% worst.

**Inputs and caveats:**
- Ratios are the measured values in §5.1 per class.
- D includes a current-only search projection: measured index cost per byte × the assumed current corpus.
- Prices assume about $0.33 per GB-month for managed PostgreSQL with a replica and backups. That is an assumption, not a quote.

| Per story / fleet | A constructed | A′ lz4 | B (lifted) | C Git aggressive | D chain + current projection |
| --- | ---: | ---: | ---: | ---: | ---: |
| ordinary story | 11.3 GB | 2.7 GB | 0.40 GB | 0.09 GB | 0.15 GB |
| heavy story | 72 GB | 17 GB | 2.7 GB | 0.61 GB | 0.88 GB |
| 100 stories | 1.1 TB | 0.27 TB | 0.04 TB | 0.01 TB | 0.015 TB |
| 1,000 stories | 11.2 TB | 2.7 TB | 0.41 TB | 0.09 TB | 0.15 TB |
| 10,000 stories | **112 TB** (~$37k/mo) | 27 TB (~$9k/mo) | 4.1 TB | 0.95 TB | **1.5 TB** (~$0.5k/mo) |

**Measured vs projected:**
- The constructed design's write path is measured.
- The constructed figure counts published bodies only once. Under Wave VI every working revision is also stored as an lz4 full body in `story_play_content`, so A's real total is higher still.

## 7. Recommended architecture (E: PostgreSQL delta history + current projection)

### 7.1 Shape

```
logical (unchanged)                          physical (proposed)
collection_document_version.body_sha256  ->  collection_content(collection_id, digest)  insert-only, scope-local
story_play_working_revision.content_digest ->  story_play_content(story_id, digest)       same codec, story scope
                                               encoding: 'zstd' | 'zstd-delta'
                                               base_digest (same scope), depth, chain_bytes, byte_length, payload bytea (STORAGE EXTERNAL)
current text + search (derived, rebuildable):  collection_current(collection_id, document_id, digest, text lz4) + current chunks/tsvector/trigram
                                               working_file.body (already the current working text)
```

**Logical model (unchanged).**
- A revision's identity is the SHA-256 of its exact UTF-8 text, as today.
- Every edition, interval, receipt, adoption, at-hand row and working revision keeps referencing digests.
- No contract above the storage layer changes its meaning.

**Physical content rows.**
- A content row holds either a full zstd frame, or a zstd frame encoded against the raw text of one **base digest in the same scope**.
- The base is the **logical parent**: the previous version of the same document, or the previous working revision. A fork's base is its historical checkpoint version.

**Chain bound (engineering policy, tunable without format change).**
- Snapshot when depth would exceed 32.
- Snapshot when the chain payload would exceed 2× the text: Mercurial's `LIMIT_DELTA2TEXT`.
- Snapshot when reconstruction output would exceed 128 MiB, which caps 8 MiB documents at depth 16.
- Snapshot when the delta is not smaller than a snapshot.

**Writes.**
- Encode outside the transaction from the captured base text. The base is already in hand: it is the version the writer edited against.
- Verify that decoding reproduces the exact digest.
- Inside the existing transaction, insert the row with `ON CONFLICT DO NOTHING`.
- No external storage call is made, so atomic publication, finance-first lock order and same-transaction capture with Usage are unchanged.

**Reads.**
- Current text comes from the projection (Collections) or `working_file.body` (Story Play), with no decode.
- A historical revision takes one recursive-CTE round trip for its chain (≤ 32 rows), then asynchronous zstd decode and digest verification.
- A missing base or a digest mismatch is `corrupt`. Nothing is substituted.

**Search.**
- Eager indexing covers only the current projection (open versions) and the editions pinned by live adoptions.
- Historical edition `grep`, history and reads reconstruct on demand, with Mastra's existing result bounds.
- Ranked `search_documents` over an arbitrary historical edition becomes an on-demand bounded operation; see open product decision P-1.

**Placement.**
- One shared pure codec and chain-policy module: encode, decode, verify, and choose snapshot vs delta.
- It has two real consumers, Collections and Story Play, so a shared foundation module is justified. `@offscreen/text-versioning` is its natural owner (DOM-E2-D3).
- Its object-storage persistence, custom COPY/ADD codec and 512 KiB cap are replaced by the zstd chain codec. It has no tables, so each owner keeps its own table and transaction.

### 7.1a Operating limits, saturation and growth (initial engineering policy)

**Per-operation memory.**
- Encode or decode of an 8 MiB revision holds the base, the target and a 2^25 window.
- Measured as feasible; peak RSS per operation is NOT RUN (STOR-Q1).
- A historical reconstruction materializes at most 128 MiB of intermediate output, then releases it.

**Admission.**
- Decode and encode run on the libuv thread pool, through the asynchronous zstd API.
- A per-process admission bound caps concurrent large reconstructions, sized from STOR-Q1. This follows the existing Text Versioning four-permit precedent.
- When saturated, the operation reports `busy`, and the caller's existing retry or backpressure path handles it. No queue grows without bound.

**Reads per historical revision.** One SQL round trip of at most 32 rows.

**Current-text reads.** No decode. Projection reads cost the same as today's full-body reads.

**Growth route.**
- Monitor content-table size per scope and fleet.
- When cold history makes database storage the dominant cost (projected above about 10–20 TB), move sealed chains to immutable object-storage segment objects behind the same reader. This needs no logical change.
- Before that, plain vertical PostgreSQL storage growth is sufficient (projection §6).

**Sensitivity of the projection.**
- If every edit were an extensive rewrite (H5), chains would still be 7.7× vs 1.4× for full lz4 bodies.
- If the traces underestimate small edits, real ratios rise toward the H1 and H6 values.
- The selection does not flip within the measured classes. Only an edit distribution dominated by whole-document regeneration would narrow the gap. Even then, chains are never larger than snapshots, because the chain bound falls back to a snapshot.

### 7.2 Why this is the simplest sufficient solution

- **One authority.** PostgreSQL stays the only durable authority: one transaction, one backup and PITR stream, one replication path, one place for tenancy and erasure.
- **Delta, the industry-standard technique, through a maintained codec.**
  - zstd is maintained, and its format decodes with the reference CLI.
  - The chain policy is about 100 lines of ordinary code with documented precedent.
  - There is no custom delta algorithm (it replaces the 197-line COPY/ADD codec), no Git, no object store and no background compaction.
- **Smaller writes than today.**
  - WAL falls 45–650× relative to the constructed design.
  - Large-document write latency falls from 0.7–2.2 s to 18–41 ms. That removes the "re-detoast exceeds statement timeout" failure class noted in `bodies.ts:107`.
- **Credible scaling path without a redesign.**
  - Cold sealed chains can later move to object storage as immutable segment objects behind the same reader, when database size justifies it.
  - The location index and conditional PUT pattern already exist in OBJ.
  - Not needed at the projected 1.5 TB for 10,000 stories.

### 7.3 Strongest evidence against this recommendation

- **Git is smaller.** Aggressive packs are 1.2–2× smaller on ordinary and large documents, and 6× on append-mostly ones. At 10,000 stories that is about 0.95 TB vs 1.5 TB.
  - Rejected because the difference is small in absolute terms.
  - Git would need a second authority outside the PostgreSQL transaction (two-phase publication), its own replication and repack/prune operations (54 s aggressive repack of one 760 MiB history), serialized ref writers, and history rewrite for erasure.
- **Historical reads are slower than full bodies:** 4× on notes, 3–4.5× on 2.6–8 MiB documents. Under concurrency they need thread-pool decoding.
  - Mitigated: current text never decodes, and historical reads are a secondary path.
  - Still to be qualified under real concurrency.
- **Erasure of one digest that is a delta base** must re-encode its direct dependents (against the erased row's base, or as snapshots) in the same transaction before nulling the bytes.
  - This is new logic with its own proof.
  - Story-scoped erasure (deleting everything) stays trivial.
- **Collection bodies stop being globally deduplicated** (`document_body.sha256` PK today). They become scoped per collection, which copying and adoption must respect. That is also a correction: global cross-tenant dedupe prevents tenant-scoped erasure.
- **The traces are synthetic.** Real agent behavior (rewrite rate, document sizes) can move ratios several-fold. The direction holds across every class measured, including rewrite-heavy (7.7× vs 1.4×).
- **Node zstd is marked experimental.** Mitigated by format portability (CLI-verified) and the option to use a maintained native binding.

### 7.4 Rejected alternatives

| Candidate | Reason (evidence) |
| --- | --- |
| A as constructed | 2.6–4.8× *above* logical, WAL 7–10×, 2.2 s 8 MiB writes, ~112 TB at 10k stories (§5–6) |
| A′ full lz4 bodies, current-only search | Simple, but 1.1–1.5× compression: ~27 TB at 10k stories, 18× the recommendation; a heavy story holds 17 GB |
| B Text Versioning v2 as designed | Anchored plateau 4–10× on ordinary documents. Second authority (object storage outside the transaction). One object per revision (billions of objects at fleet scale). 512 KiB cap. JS codec 9–425 ms per write. |
| C Git-backed storage | §7.3. No maintained in-process Node binding of note (nodegit archived; isomorphic-git is pure JS). Server-side Git operations are a specialist discipline (Spokes, Gitaly). |
| E segments as the primary store | Needs background compaction that rewrites rows. Worse on large documents (4.2× at 8 MiB). Kept as the cold-tier scaling path. |
| Content-defined chunking | Chunk sizes (0.5–8 MiB) far exceed edit granularity; adds chunk metadata and garbage collection |

## 8. Failure and operational analysis (recommended design)

| Scenario | Behavior |
| --- | --- |
| Concurrent edits, stale publication | Unchanged. Version CAS and root `FOR UPDATE` decide. A losing writer's encoded row was never inserted (encode happens before the transaction, insert inside it). |
| Worker killed mid-write | The transaction rolls back. No external objects; nothing to orphan. |
| Unknown commit outcome | Existing receipts and idempotent replay. Content insert is `ON CONFLICT DO NOTHING` by digest. A replay may encode against the same base, and a different but valid physical encoding is accepted only if it decodes to the same digest. |
| Missing or corrupt row, missing base | FK `base_digest → (scope, digest)` with RESTRICT makes a missing base impossible without a bypass. Decode verifies the digest; failure is `corrupt`; dependents of a corrupt base fail; independent chains still read. |
| Pathological chain | Bounded by depth, chain bytes and reconstruction output (§7.1). A read fetches at most 32 rows in one statement. |
| Compaction / garbage collection | None in v1: insert-only, no repack. Erasure is the only physical rewrite. |
| Backup / restore / replication | Ordinary `bytea` in PostgreSQL. Physical replication and PITR ship about 0.03× logical WAL. `pg_dump` of compressed `bytea` does not shrink further, which is expected. A partial restore can only lose whole transactions, never a base without its dependent. |
| Multi-host | Any host with database access reads and writes. No shared filesystem, repository locks or object-store consistency assumptions. |
| Forks and shared reachability | Within a scope, a fork's chain bases point into its checkpoint's history. Reachability is the FK graph. Cross-story fork copies reachable rows (compressed bytes) into the new scope. |
| Tenant isolation | Scope is part of the primary key and the base FK, so no row can delta against another tenant's text. |
| Lawful erasure of one digest | One transaction: lock the scope, re-encode direct dependents, null the payload, set `erased_at`, tombstone. Readers of the erased digest see an honest gap (CONVERGENCE §3.3 semantics preserved). |
| Access revocation | Unchanged. Authorization is decided above storage. |

## 9. Disposition of existing work

**Preserved unchanged:**
- WVW-03, WVW-04, WVW-05, WVW-06 and R01 source and migrations 0002/0004.
- All Collections relations other than bodies and search: collections, editions, documents, version intervals with digest identity, grants, operations.
- The operations and their concurrency semantics: edits, editions, adoption, managed prepare/commit, copy, retirement.
- The Mastra edition provider's contract.
- WVW-02's tools and locator contract.
- All evidence and branches.

**Requires correction (one future Change, after ratification):**
- **Schema:** a new migration on top of 0003, which is not edited, because migration history is preserved:
  - `document_body` → collection-scoped `collection_content` with the encoding columns.
  - `document_search_chunk` → current-projection chunks.
  - A trigram index on current text only.
  - Insert and read paths in `src/bodies.ts`, `src/documents/edit.ts` (`insertBodies` / `insertChunks`), `src/editions/read.ts`, `src/managed/managed.ts`, `src/search/search.ts` and `src/adapters/mastra-filesystem/{edition-filesystem,grep}.ts`.
- **Codec placement:** `@offscreen/text-versioning` is repurposed as the shared zstd chain codec. Its object-storage path and COPY/ADD codec are retired in the same Change (preproduction replacement rule).
- **LIB-Q3 test:** replaced with the realistic per-representation storage test from this lab.

**Requires Wave VI reconciliation** (owned by the Wave VI design coordinator after ratification):
- CONVERGENCE §3.3 / §4.1: `story_play_content.body text lz4` becomes the shared physical encoding, with `base_digest` pointing at the previous working revision of the same file. Digest references, story-scoped erasure, `class` and same-transaction capture are unchanged.
- §4.3 storage notes.
- WVW-07/08 schema tasks and WVW-09 proofs.

**May continue independently:** grep safety (worker-thread executor, `bindLocalTool`), and WVW-07 parts that do not create or write bodies (admission, attempts, command receipts, fence, effects), if commissioned.

## 10. Decisions and evidence before acceptance

| ID | Item |
| --- | --- |
| STOR-D1 | **Proposed:** §7 architecture (owner ratification after independent review) |
| STOR-D2 | **Proposed:** collection bodies scoped per collection, ending global cross-collection deduplication |
| P-1 | **Product confirmation (owner):** eager ranked search covers current corpora and adopted editions. Historical editions get on-demand grep, history and reads, plus bounded on-demand ranked search. No capability is removed; latency differs. |
| STOR-Q1 | Native qualification of the codec module: async decode, peak RSS per operation at 8 MiB (window 2^25), 8–64 concurrent readers and writers, event-loop latency, admission bound, and `EXPLAIN (ANALYZE, BUFFERS)` of the chain CTE and current-projection searches on realistic volumes |
| STOR-Q2 | Erasure with dependents: re-encode, tombstone and concurrent readers |
| STOR-Q3 | Corruption and missing-base detection; idempotent replay with differing physical encodings |
| STOR-Q4 | Backup/restore round trip and logical replication of `bytea` content rows |
| STOR-Q5 | Re-measure on recorded real agent edit traces when the first scripted or funded runs exist; tune the chain bounds |

Independent review is required next, followed by owner ratification. Until then the containment above stands.
