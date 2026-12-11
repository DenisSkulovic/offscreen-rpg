# STOR-INV-1 | Physical text storage and versioning

**Standing:** owner-commissioned architecture investigation, 2026-12-06. Reopens [LIB-E2-D2](E2-CONSOLIDATED.md#6-remaining-decisions-and-qualification) and [DOM-E2-D3](../game-domain-decomposition/E2-CONSOLIDATED.md#5-remaining-decisions), and affects the Story Play body store ([Wave VI CONVERGENCE](../../2026-12-10--first-playable/CONVERGENCE.md) §3.3, §4).

- **Status: RATIFIED by the owner on 2026-12-06** against `baab6829d`: STOR-D1, STOR-D2, P-1 and synchronous transactional erasure. The focused confirmation corrections (§11) followed.
- **Realized at source scope:** the [WVW-10 storage correction](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-10-text-storage/ISSUE.md) was owner-commissioned (with OD-W10-1), independently reviewed, and joined on `implementation/domain-wave-v` on 2026-12-06 (native G02 128/128; storage 29.6× below logical). Production migrations and integration into main are not authorized.
- **Open proof:** STOR-Q1 and STOR-Q4 (acceptance lead), STOR-Q2 (WVW-07/09) and STOR-Q5 (retained); see §10.
- **Lab:** [specimens/storage-lab](prototypes/storage-lab/), with scripts and raw results.
- **Review:** two independent reviews, both DEFENDED WITH CHANGES. This revision corrects every finding from both (§11).

## Containment

- WVW-10 has joined, which releases the storage hold on WVW-07/08/09. Their remaining release conditions are tracked in the [group index](../implementation/EPIC.md).
- `@offscreen/text-versioning` is retained as the shared codec (WVW-10).
- Completed Wave V source, migrations 0003/0004, tests, branches and evidence are preserved.
- Unrelated work continues.

## 1. Answer in brief

The owner's assessment is correct, and the gap is larger than suspected.

- The constructed design (A) stores **2.8–4.8× more bytes than the logical text itself**, and writes **6.5–10.6× the logical bytes to WAL**.
- The main cause is not full bodies. It is that every distinct historical body is full-text indexed twice: a tsvector chunk table plus a trigram GIN, about 3.9 index bytes per text byte.
- Full bodies without that index still only compress 1.06–1.56×. PostgreSQL TOAST compresses each value alone and shares nothing between similar revisions.

**Selected architecture (E, a PostgreSQL hybrid; ratified):**

- **History:** keep exact history in PostgreSQL as **scope-local, bounded zstd delta chains**, written once and rewritten only by erasure or class upgrade. This is the revlog / Git-pack technique, using a maintained codec.
- **Collections current text:** hold it in a **derived current-text projection**. That projection is the eager search index.
- **History search:** serve it on demand, within stated bounds.

**What stays unchanged:**

- Logical identity (SHA-256 digest of the exact text).
- Editions, intervals, grants, receipts, managed publication, adoption, Story Play digest references, erasure semantics and transactional atomicity.

**Measured in PostgreSQL 18.7 on identical traces, with the proposed DDL and policy:**

- History is 4.0–73× below logical (32× on a frequently edited document).
- WAL is 0.014–0.27× logical.
- Writes take 1.8–42 ms (p50).
- Sequential historical reads take 2.6–44 ms (p50) for 0.15–8 MiB documents.

**Projected** from _assumed_ story profiles, including an identical current-text and search term for every option: about **2.2 TB** for 10,000 stories, against 133 TB for the constructed design, 33 TB for lz4 full bodies and 1.85 TB for native Git.

## 2. What the earlier evidence did and did not show

| Earlier evidence                          | What it compared                                      | Why it does not decide the question                                                                                                                                                               |
| ----------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Git E3b (workspace reuse)                 | Git packing vs complete collection snapshots          | Per-collection copies were never the alternative. It says nothing about one document's revision chain.                                                                                            |
| LIB-Q3 (`collections.integration.ts:888`) | Changed-document bodies vs whole-collection snapshots | Its text is `'The ledger recorded …'.repeat(180)`, which compresses almost perfectly within one value. It measures dedupe of unchanged documents, not the cost of thousands of similar revisions. |
| Text Versioning lab (2026-11, synthetic)  | Anchored COPY/ADD vs compressed snapshots             | Valid for its question, but it never compared chained deltas, Git or PostgreSQL, and its 512 KiB cap was removed later.                                                                           |

The December 5 consolidation recorded the storage question as settled by E3b. The original economical-history objective (Text Versioning E1 §1, §6) was not carried forward into a comparison of physical representations.

## 3. Industry practice (researched 2026-12-06)

**Documented facts:**

- **Bounded reconstruction.** Every mature text-history system stores deltas between similar revisions and bounds reconstruction work explicitly:
  - Git packs: window 10, depth 50; `gc --aggressive` uses window 250.
  - Mercurial revlog: chain payload ≤ 2× the text; sparse-revlog chains up to 1,000, with intermediate snapshots.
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

- Prose: 28 public-domain novels (Project Gutenberg), about 20 MB.
- Notes: every Markdown file in this repository's `docs/`, `work/` and `.agents/`, as structured technical text.
- **No history reuses a paragraph.** Pools are deduplicated and reset per history, and generation fails rather than wrapping. A first run reused paragraphs inside histories, which flattered delta strategies; it was discarded.

**Edit traces.** Deterministic (seed 20261206). The frequent-edit mix is:

| Edit                  | Share |
| --------------------- | ----- |
| Small local edit      | 35%   |
| Append                | 25%   |
| Insert near beginning | 10%   |
| Scattered edits       | 15%   |
| Extensive rewrite     | 7%    |
| Move                  | 3%    |
| Delete                | 5%    |

An extensive rewrite replaces 30–60% of paragraphs in documents of up to 400 paragraphs. In larger documents it rewrites one contiguous chapter-sized region of 20–120 paragraphs.

**Histories.**

| Id  | History                                                      | Revisions | Logical |
| --- | ------------------------------------------------------------ | --------: | ------: |
| H1  | Frequently edited notes, 20→152 KiB                          |     1,000 | 122 MiB |
| H2  | 200 passages, 3–8 KiB, 3–7 working revisions each            |     1,002 |   6 MiB |
| H3  | 2.6 MB manuscript-scale document                             |       300 | 761 MiB |
| H4  | 8 MiB boundary document                                      |        50 | 382 MiB |
| H5  | Rewrite-heavy 40 KiB document                                |       200 |  10 MiB |
| H6  | Append-mostly timeline, 1 KiB→1 MiB                          |     1,000 | 514 MiB |
| H7  | Fork at revision 300 of a 600-revision trunk, +300 revisions |       900 | 111 MiB |

**Runs.** Every strategy reads the identical revision files.

- **In-process:** payload bytes, Node 24.19.0.
- **Native Git 2.43:** `fast-import`, then default and aggressive `repack`, and `cat-file --batch` reads.
- **Native PostgreSQL 18.7:** disposable container, created and removed. Measured: heap, TOAST, indexes, WAL deltas, per-write latency, recursive-CTE reads, and 8 concurrent readers.
- The **constructed** variant reproduces migration 0003's `document_body` and `document_search_chunk` DDL and the source's chunking logic. It is a lab copy; the exact equivalence is to be confirmed in re-review against `implementation/domain-wave-v`.
- The **proposed** variant uses the proposed scoped DDL (§7.1): digest PK, base FK, base index, base lock and dependent count, under the §7.1 policy.
- **zstd parameters:** deltas use level 9 with the window sized to base + target, and hash and chain logs `min(windowLog, 22)`. Without the larger tables a high-entropy 8 MiB base gave a 2.25 MB delta for one small edit; with them, about 2 KB, for about 25 MB of encoder state (WVW-10 construction measurement). Full frames use level 3. Text Versioning keeps its own codec and parameters.

**Not run:**

- Real agent edit traces.
- Replicated or managed PostgreSQL.
- Backup/restore timing.
- Object storage.
- Erasure re-encode timing.
- On-demand historical search.
- Production-sized fleets (projected only, §6).
- Concurrency in the chain write path: the lab is single-connection and encodes inside the transaction, so no lock contention, concurrent K-cap, erasure or class upgrade is exercised (see the [lab fidelity limits](prototypes/storage-lab/README.md)).

## 5. Measured results

### 5.1 Storage (logical ÷ physical; higher is better)

| Strategy                                                             | Passages H2 | Notes H1 | Fork H7 |       Append H6 | Rewrite H5 | 2.6 MB H3 | 8 MiB H4 |
| -------------------------------------------------------------------- | ----------: | -------: | ------: | --------------: | ---------: | --------: | -------: |
| **A** constructed: pglz bodies + per-body search (PG)                |        0.21 |     0.36 |    0.36 |           0.36¹ |       0.27 |     0.36¹ |    0.36¹ |
| A′ lz4 full bodies, no index (PG; `story_play_content` shape)        |        1.06 |     1.52 |    1.50 |            1.56 |       1.35 |      1.36 |     1.36 |
| Full zstd-3 per revision (payload)                                   |         1.9 |      2.5 |     2.4 |             2.8 |        2.2 |       2.5 |      2.5 |
| **B** Text Versioning v2 as built (payload)                          |         4.3 |      7.7 |     8.6 | stops > 512 KiB |        4.3 |   refused |  refused |
| B, caps lifted (same codec and policy)                               |         4.3 |      7.7 |     8.6 |            39.1 |        4.3 |      51.8 |     57.8 |
| **C** Git default repack                                             |         5.0 |     11.8 |    11.8 |             122 |        3.8 |      55.7 |     39.3 |
| C Git aggressive repack                                              |         5.0 |     40.0 |    38.1 |             561 |        5.4 |       500 |      117 |
| **D** anchored zstd single hop (payload)                             |         5.3 |      7.5 |     9.0 |            44.9 |        4.6 |      55.8 |     60.4 |
| **D** proposed chain (PG, proposed DDL: rows, keys, FK index, TOAST) |         4.0 |     32.4 |    32.6 |            73.3 |        6.5 |      68.0 |     29.6 |
| D proposed chain (payload only)                                      |         7.0 |     40.6 |    40.7 |            83.2 |        8.1 |      72.1 |     31.0 |
| E 16 MiB segments + 16 hot full bodies (payload)                     |         8.4 |     33.8 |    31.3 |            37.3 |        7.2 |      12.4 |     4.0² |

¹ A was loaded with the first 400, 40 and 10 revisions on H6, H3 and H4 because of its write cost. Its ratio is history-length independent (per-body storage).
² E at 8 MiB is dominated by the 16 hot full bodies, about a third of a 50-revision history.

**Observations:**

- **Anchored single-hop deltas plateau on frequently edited documents.** This applies to B and to anchored zstd: each delta re-encodes all drift since its anchor, so H1 and H7 stay at about 7.5–9×.
- **Chained deltas pay only for each change.** They grow with history length until a chain bound forces a snapshot.
- **Git aggressive is the size floor.** It is 1.2× smaller than the proposed chain on notes and forks.
  - On append-mostly and large documents it is 4–8× smaller. There, one fresh full snapshot every 32 revisions (or every 15 at 8 MiB) dominates chain storage.
  - Intermediate snapshots (Mercurial sparse-revlog) are the known remedy. They are a tuning option (STOR-Q5), not part of v1.
- **Small rows carry real overhead.** For 6 KiB passages, row, key and FK-index overhead takes the chain from 7.0× (payload) to 4.0× (PG).

### 5.2 Write cost and WAL (PG)

| Strategy                                               | Write p50 / p95, notes | Write p50, 2.6 MB | Write p50, 8 MiB | WAL ÷ logical |
| ------------------------------------------------------ | ---------------------- | ----------------: | ---------------: | ------------: |
| A constructed                                          | 38 / 96 ms             |            734 ms |         2,221 ms |      6.5–10.6 |
| A′ lz4, no index                                       | 4.4 / 6.0 ms           |             24 ms |            62 ms |     0.66–0.92 |
| D proposed chain (incl. base lock and dependent count) | 4.8 / 7.3 ms           |             18 ms |            42 ms |    0.014–0.27 |

**Other write and maintenance costs:**

- Text Versioning's JavaScript COPY/ADD encoder costs 10.5 ms per revision (notes), 149 ms (2.6 MB) and 431 ms (8 MiB).
- Git aggressive repack takes 9.2 s for one 1,000-revision notes history.

### 5.3 Read latency

| Read path (p50 / p95, ms)                                    | Notes      | Append     | 2.6 MB      | 8 MiB       |
| ------------------------------------------------------------ | ---------- | ---------- | ----------- | ----------- |
| A′ full body, PG sequential                                  | 0.5 / 1.0  | 1.5 / 2.8  | 5.2 / 6.4   | 17.2 / 23.2 |
| A′ full body, 8 concurrent                                   | 2.1 / 6.1  | 5.8 / 16.9 | 26.4 / 61.2 | 68.2 / 98.7 |
| D chain, PG sequential (1 recursive-CTE round trip + decode) | 2.6 / 5.2  | 4.5 / 11.9 | 21.4 / 39.2 | 44.0 / 79.4 |
| D chain, 8 concurrent in one Node process                    | 9.4 / 21.8 | 35.4 / 127 | 155 / 256   | 306 / 422   |
| C Git `cat-file --batch`                                     | 0.7 / 1.6  | 1.2 / 7.5  | 7.7 / 34.4  | 95 / 162    |
| E cold segment, 16 MiB (p50)                                 | 7.3        | 7.0        | 7.9         | 12.8        |

- The concurrent chain figures used synchronous zstd on one event loop. Production decoding must use the asynchronous thread-pool API, under the admission bound in §7.2.
- Collections current reads come from the projection and do not decode.
- Story Play current working reads decode the tip of a short working chain: about the notes row above, about 2.6 ms p50 for a 150 KiB file.

### 5.4 Codec findings

Archived probe: `codec-probe.mjs` → `results/codec-probe.jsonl`, the first edit of each history.

- **zstd's default level-3 hash table cannot index a multi-MB dictionary.** On an 8 MiB small edit, defaults produce a 3.2 MB "delta"; on 2.6 MB, 832 KB.
  - With the window sized to base + target (the `--patch-from` rule) at level 9, the same deltas are **822 bytes in 46 ms** (8 MiB) and 276 B in 22 ms (2.6 MB). A 21 KiB notes edit gives 353 B in 1.7 ms.
  - This parameterization is part of the proposal. A default-parameter zstd delta would have looked worse than B on large documents.
- **Format portability, measured.** All three probe deltas, written by Node 24.19.0, decode byte-exactly with the reference **zstd 1.5.4 CLI** (`zstd -d --long=27 --patch-from=base`). The persisted format does not depend on Node's experimental API surface.

## 6. Projection (assumptions explicit)

**Assumed story profiles** (all revisions retained, per OD-W6-4):

| Profile  | Passage revisions | Notes revisions | Append | Rewrite | 2.6 MB | 8 MiB | Logical history |
| -------- | ----------------: | --------------: | -----: | ------: | -----: | ----: | --------------: |
| small    |             1,500 |           2,000 |      0 |     100 |      0 |     0 |         0.27 GB |
| ordinary |             5,000 |          30,000 |  2,000 |   1,000 |      0 |     0 |          5.0 GB |
| heavy    |            25,000 |         200,000 |  5,000 |   5,000 |    600 |     0 |           30 GB |
| worst    |            25,000 |         200,000 |  5,000 |   5,000 |  3,000 |   400 |           40 GB |

**Like-with-like rule.**

- Every option gets its measured history bytes, plus **one identical current term**: the full current text (0.95 bytes per byte) and a current-only search index (3.89 bytes per byte, the highest measured).
- That term uses an assumed current corpus of 1,000–5,000 passages and 20–200 notes documents.
- A is the exception. Its measured total already contains its own bodies and per-body search.

**Fleet mix (assumed):** 60% small, 30% ordinary, 9% heavy, 1% worst. Costs in money are not projected.

| Per story (GB) / fleet (TB) | A constructed | A′ lz4 + current | B lifted + current | C Git + current | D chain + current | E segments + current |
| --------------------------- | ------------: | ---------------: | -----------------: | --------------: | ----------------: | -------------------: |
| ordinary story              |          13.9 |             3.37 |               0.63 |            0.19 |              0.23 |                 0.23 |
| heavy story                 |          84.0 |             20.5 |               3.87 |            1.06 |              1.26 |                 1.35 |
| 1,000 stories               |          13.3 |             3.26 |               0.62 |            0.19 |              0.22 |                 0.24 |
| 10,000 stories              |       **133** |             32.6 |                6.1 |        **1.85** |          **2.19** |                 2.39 |

**Sensitivity (measured classes, assumed weights).**

- The fleet ranking does not flip under any measured class weighting that stays within these profiles. Even a rewrite-heavy history (H5) gives chains 6.5× against 1.35× for lz4.
- One class does flip at the document level. At 8 MiB (H4), anchored single-hop deltas (60.4×) and lifted Text Versioning (57.8×) beat the proposed chain (31.0× payload, 29.6× in PostgreSQL), because the 128 MiB reconstruction cap forces a snapshot every 15 revisions. A fleet dominated by 8 MiB documents would favour anchoring or intermediate snapshots (STOR-Q5).
- **Excluded:** Story Play bodies that have no earlier version (model inputs and outputs, tool results, evidence, sealed passages) are not in these profiles. Every option stores them as full compressed bodies, so ranking is unaffected, but the absolute totals exclude them. On full-body compression alone, measured full zstd-3 runs 1.9–2.8× against 1.06–1.56× for lz4 TOAST.
- The weights are assumptions, and the per-class ratios depend on edit size relative to document size. A workload dominated by regenerating whole documents, which these traces do not contain, would narrow every delta strategy's advantage; chains never exceed snapshots, because the policy falls back to a snapshot.
- Git's lead over D is driven by large and append-mostly documents (§5.1).
- Adoption and cross-story forks duplicate content into each scope. Copy-heavy workflows, such as one published edition adopted by many stories, are not modelled.

## 7. Selected architecture (E: PostgreSQL delta history + indexed-text projection)

### 7.1 Shape and rules

```
logical (unchanged)                           physical (proposed)
collection_document_version.body_sha256   ->  collection_content(collection_id, digest)    write-once (erasure re-encode only), scope-local
story_play_working_revision.content_digest ->  story_play_content(story_id, digest)        same codec and policy, story scope
                                              encoding 'raw' | 'zstd' | 'zstd-delta', base_digest (same scope, FK), depth, chain_bytes,
                                              byte_length, payload bytea STORAGE EXTERNAL (NULL once erased), erased_at, [class: Story Play]
                                              index (scope, base_digest); base FK is NO ACTION (whole-scope deletion checks at statement end)
Collections indexed text + search (derived):   collection_search_text(collection_id, digest, text lz4, utf8_bytes) + trigram
                                              collection_search_chunk(collection_id, digest, ordinal, start_cp, end_cp, tsv) + GIN
                                              collection_indexed_edition(collection_id, edition)   editions pinned by adoption
Story Play current text:                       the current working revision's content row (no second copy); decoded per activity execution
```

**Logical model (unchanged).**

- A revision's identity is the SHA-256 of its exact UTF-8 text.
- Every edition, interval, receipt, adoption, at-hand row and working revision keeps referencing digests.
- `working_file` keeps pointing at its current revision, as in the reviewed WVW-07 packet. It holds no text.

**Physical rows.** A content row holds a full zstd frame, a raw UTF-8 frame (`raw`), or a zstd frame encoded against the raw text of one base digest **in the same scope**.

- `raw` is chosen when a zstd frame would not be smaller, and is what the migration backfill writes for pre-existing bodies.
- The base is the logical parent: the previous version of the same document, the previous working revision of the same file, or, for a fork, its checkpoint version.
- Content with no logical parent is always a full zstd frame at level 3. This covers Story Play model inputs and outputs, tool results, evidence and sealed passages, and replaces lz4 TOAST. Measured in-process encode cost is 0.05–2.2 ms up to 1 MiB, 13 ms at 2.6 MB and 39 ms at 8 MiB (§5).

**Chain policy (engineering policy, tunable without a format change).** A delta is used only if all of these hold; otherwise the row is a full frame.

- The base is live (`erased_at IS NULL`, payload present).
- The base has fewer than **K = 16** direct live dependents. Erased rows do not count.
- Depth stays ≤ 32.
- Reconstruction output stays ≤ 128 MiB, which caps 8 MiB documents at depth 15.
- The chain's delta bytes stay ≤ 2× the text. The root snapshot is not counted, which is looser than Mercurial's distance rule; STOR-Q5 tunes it.
- The delta is smaller than a full frame.

`depth` and `chain_bytes` are stored per row and treated as **upper bounds**. Erasure re-encoding only shortens chains or falls back to a full frame (below), so stored values never under-count.

**Class rule (Story Play).**

- A delta's base must be at least as strong as the row: an authoritative row deltas only against an authoritative base, while an optional row may delta against either.
- Upgrade follows the single reviewed WVW-07 rule, `ON CONFLICT … DO UPDATE SET class = 'authoritative'`, upgrade-only, and any authoritative reference by digest alone also triggers it.
  - In the same transaction, an upgraded row that is a delta on an optional base is re-encoded as a full frame.
  - The text comes from the writer when it holds it. Otherwise the row's own chain is decoded under the row lock; the chain is live by I-1, and its digest is verified.
  - Cost is one bounded reconstruction. This changes the WVW-07 packet's "the upsert never touches body" wording (§9).
- Any capacity-driven removal of optional bytes uses the erasure procedure below, never a plain null.

**Isolation.** These rules assume READ COMMITTED, which Story Play already uses (CONVERGENCE §3). Under a stricter level, a writer that waits on an erasure gets a serialization failure instead of a full-frame fallback, and retries.

**Content scope lock.** A transaction-scoped advisory lock per scope, in the two-integer form `(CONTENT_SCOPE_LOCK_CLASS, hashtext(scope_id))`.

- Its class constant is distinct from the finance lock (714092631) and `STORY_COMMAND_LOCK_CLASS`. The correcting Change assigns the value.
- **Writers** (any transaction that inserts, upserts, upgrades or copies content rows of the scope) take the **shared** form, `pg_advisory_xact_lock_shared`.
  - They take it after the finance, actor/payer and command-key locks, which erasure never takes.
  - They take it before their first Story Play or Collections domain row lock.
  - Shared holders never wait for each other.
- **Erasure** takes the **exclusive** form as the first statement of its own transaction.
- **Consequences:**
  - Erasure and content writers of one scope never overlap. An erasure waits for in-flight writer transactions to commit, and new writers wait for at most one bounded erasure (§ work bound).
  - Erasures of one scope run one at a time.
  - Only erasure moves a base, so no base changes under a writer.
- **Which transactions are writers.** Any transaction that writes a content row takes the shared lock. That includes a Story Play effect transaction recording a tool result. A read-only transaction takes no scope lock.
- **Several scopes.**
  - A writer may hold shared locks of more than one scope. Publication holds the story's, then the collection's, in that fixed order and before the collection root.
  - Erasure and fan-out transactions hold exactly one scope lock, and they take it first. So no erasure waits on another scope's lock, and no cycle can form through scope locks.
  - Collections has no erasure operation today, so nothing takes its exclusive form. WVW-10 therefore takes no collection scope lock. A future lawful-erasure Change adds the shared form to `commitEdit`, after any story scope lock and before the collection root.
- **Multi-row writes.** A writer that locks more than one content row (bases and existing upsert targets) locks them in one statement, in ascending digest order. Writers of one scope therefore cannot deadlock with each other on content rows.

**Write.**

1. Encode against the base text and verify that decoding reproduces the digest.
   - Story Play encodes outside the transaction against the captured base text (the version the writer edited).
   - Collections encodes inside the edit transaction, after the root lock and version compare-and-swap identify the base. A batch is at most 8 MiB, so this costs one base reconstruction plus one encode (about 0.1 s at 8 MiB, measured components).
2. Inside the existing transaction, holding the shared content scope lock and its existing domain locks:
   1. `SELECT … FOR NO KEY UPDATE` on the base row, together with any other content rows the transaction locks, in digest order. A row lock needs `UPDATE` on at least one column. Story Play has that through its column-level erasure grants.
      - **Collections takes no base row lock.** Its runtime role has no `UPDATE` on content. It has no erasure, so nothing else locks content rows. Its root `FOR UPDATE` already serializes every writer of the collection, so the reads in step 2 are stable without a row lock.
   2. Under that lock, read the base's liveness, `depth` and `chain_bytes`, and count its live dependents (a hard bound under concurrency). Re-apply the whole chain policy to those values, not to the values seen at encode time.
   3. If any check fails, insert a full frame instead, encoding it in the transaction if not prepared.
   4. Insert with the existing conflict rule (Story Play upsert as above; Collections `DO NOTHING`).

- Capture can never fail for physical reasons, and paid-result capture at Usage settlement keeps its guarantee.
- An erased digest stays tombstoned: the conflict path never writes bytes into an erased row, and the existing `content-erased` refusal stands.
- No external storage call is made, so atomic publication, finance-first lock order and same-transaction capture are unchanged.

**Read.**

- Collections current text comes from the projection.
- A historical or Story Play revision takes one recursive-CTE round trip, then asynchronous zstd decode and digest verification.
  - The CTE carries its recursion level, stops at 33 levels and is applied in recursion order. It never orders by stored `depth`.
  - A chain longer than the bound is `corrupt`.
- A missing or erased base, or a digest mismatch, is `corrupt`. Nothing is substituted. By invariant I-1 a live row never has an erased base.

**Erasure of one digest** (Story Play `eraseContent`; Collections only if a lawful-erasure operation is ever added, since Collections retire rather than erase today):

1. Begin a new transaction. `eraseContent` is never called inside a transaction that already holds domain or content locks; the reconciler's `erasure_pending` bookkeeping follows the same rule. Take the **exclusive** content scope lock as its first statement.
2. Take the domain row locks in the writers' order, before any content row. For Story Play:
   - every affected attempt row (`FOR NO KEY UPDATE`, to set `erasure_pending` on a running attempt), in id order;
   - then every affected working set, in id order.

   Writers are already excluded by the scope lock. This order is only against transactions that never write content, such as fences and reads.

3. Lock content rows ancestor-first:
   1. the target's base P, `FOR NO KEY UPDATE`;
   2. the target T, `FOR UPDATE`;
   3. T's live direct dependents, `FOR UPDATE`, in digest order (at most K).
4. Re-encode each dependent D against P.
   - Use a full frame instead when P is erased or absent, P is at its dependent cap, the class rule forbids it, or the new `chain_bytes` would exceed D's stored value.
   - The last condition keeps the stored values of D's descendants valid upper bounds.
5. Null T's payload and `base_digest`, set `erased_at`, and delete its Collections projection and search rows (index `(collection_id, digest)`), all in the same transaction.
   - A tombstone has no base, so it neither counts toward a base's K nor blocks a later erasure of that base.

- **Work bound (derived from the measurements, not measured):** one base decode plus K re-encodes. That is about 0.1 s plus 16 × 40 ms for 8 MiB documents, and under 50 ms for ordinary documents.
- Synchronous single-transaction erasure therefore stays feasible, and its semantics ("honest gap") are unchanged. STOR-Q2 measures it.
- **Fan-out across scopes** (LIB withdrawal into every consuming story) runs **one transaction per scope**, in ascending scope id. No erasure transaction holds two scope locks.
  - Each `eraseContent` is idempotent: an already-erased digest is a no-op.
  - The withdrawal operation's durable record drives resumption after a crash.

**Invariant I-1: no row with live bytes has an erased base.** It is guaranteed by:

- the base lock and liveness check at insert;
- the re-encode of dependents before nulling;
- optional removal via the same procedure;
- fork copy, which copies whole chains of live rows only.

**Fork copy (cross-scope).**

- Copy the checkpoint's closure: every referenced digest and its base ancestry. Bases move only to ancestors, so the closure stays inside the checkpoint's history.
- Insert in recursion order, bases first.
- Erased digests are copied as tombstones (no payload, no base), so the honest gap is preserved and nothing is substituted.

**Privileges.**

- `collection_content` keeps 0003's immutability: the runtime role has `INSERT` and `SELECT` and no `DELETE`. `UPDATE` covers only the encoding columns, `payload` and `erased_at`, for the erasure procedure.
- `story_play_content` grants the same columns plus `class`, for the upgrade.
- `collection_current` and its search rows are a derived projection with `INSERT`, `UPDATE` and `DELETE`.
- Content rows are otherwise insert-only. The only physical rewrites are the erasure re-encode and the class-upgrade re-encode.

**Search (P-1, ratified).**

- **Indexed text.** A digest has `collection_search_text` and chunk rows exactly while it is the body of an open version, or of a version in an edition recorded in `collection_indexed_edition`.
  - Adoption admission (`requireAdoptableEdition`, already under the root lock) records the pinned edition and indexes that edition's missing digests. Adopting the current edition indexes nothing new.
  - An edit inserts rows for newly current digests and deletes rows for superseded digests that no indexed edition still needs, in the same transaction.
  - Current and adopted reads also serve their text from this projection without decoding.
- **Indexed editions** (the current edition, or one in `collection_indexed_edition`) search exactly as today: chunked `websearch_to_tsquery` and trigram-narrowed `grep`.
- **Other historical editions** are searched on demand.
  - Ranked search decodes the in-scope bodies and ranks them with the existing `rankWorkingBodies` expression, persisting nothing.
  - `grep` decodes candidate bodies page by page in its existing deterministic order, with no trigram narrowing.
- **Budgets: the existing ones, with no second budget.**
  - Decoded bytes count against the existing 64 MiB scan bound (`grep`) and the 64 MiB / 500-body bound of `rankWorkingBodies` (ranked search).
  - Time counts against the selected aggregate grep deadline, `GREP_DEADLINE_MS = 5,000` (decode, SQL pages and matching), and against the existing 10 s ranked-search statement budget.
  - Reaching a bound returns the existing explicit `incomplete` result with the prefix found so far: `scan-limit` / `deadline` at the Story Play tool, and `scan-bytes` / `statement-timeout` / `incomplete: true` in Collections. There is never a silent miss, so P-1's "explicit result beyond the bound" is this channel; no new result code is added.
  - Latency is NOT RUN (STOR-Q1).
- **Story Play working overlay.** `grep` over working files decodes each live file's chain on every call. The cost is bounded by WVW-07's 8 MiB candidate-area quota and is part of STOR-Q1.

**Placement.**

- One shared pure codec and chain-policy module: encode, decode, verify, and choose a full frame or a delta.
- It has two real consumers, Collections and Story Play, so a shared foundation module is justified. `@offscreen/text-versioning` is its natural owner (DOM-E2-D3).
- Its object-storage persistence, COPY/ADD codec and 512 KiB cap are replaced. It has no tables; each owner keeps its own table, locks and transaction.

### 7.2 Operating limits, saturation and growth (initial engineering policy)

**Memory.**

- An 8 MiB encode or decode holds the base, the target and a 2^25 window; peak RSS per operation is NOT RUN (STOR-Q1).
- A historical reconstruction materializes at most 128 MiB of intermediate output.

**Admission.**

- Decode and encode run on the libuv thread pool.
- A per-process admission bound caps concurrent large reconstructions, sized by STOR-Q1. This follows the existing Text Versioning four-permit precedent.
- When saturated, the operation returns `busy` to the caller's existing retry and backpressure path. No queue grows without bound.

**Reads per historical revision.** One SQL round trip of at most 32 rows.

**Growth route.**

- Monitor content-table size per scope and fleet.
- When cold history makes database storage the dominant cost (well beyond the 2.2 TB projected for 10,000 stories), move sealed chains to immutable object-storage segment objects behind the same reader, with no logical change.
- Intermediate snapshots can recover part of Git's advantage on large and append-mostly documents (STOR-Q5).

### 7.3 Why this is the simplest sufficient solution

- **One authority.** PostgreSQL stays the only durable authority: one transaction, one backup and PITR stream, one replication path, one place for tenancy and erasure.
- **Delta, the industry-standard technique, through a maintained codec.**
  - zstd is maintained, and its format decodes with the reference CLI.
  - The chain policy is short ordinary code with documented precedent.
  - There is no custom delta algorithm (the 197-line COPY/ADD codec goes), no Git, no object store and no background compaction.
- **Smaller writes than today.**
  - WAL falls about 40–540× relative to the constructed design.
  - Large-document writes fall from 0.7–2.2 s to 18–42 ms. That removes the re-detoast statement-timeout class noted in `bodies.ts`.
- **Native PostgreSQL alone does not meet the scale target.** Full lz4 bodies with current-only search are the simplest alternative, at 33 TB for 10,000 stories, about 15× the recommendation.

### 7.4 Strongest evidence against this recommendation

- **Git is smaller:** 1.85 TB vs 2.19 TB at 10,000 stories, like with like. It is 4–8× smaller on large and append-mostly documents.
  - Rejected because the absolute difference is small.
  - Git would need a second authority outside the PostgreSQL transaction (two-phase publication), its own replication and repack/prune operations, serialized ref writers, and history rewrite for erasure.
- **Historical reads are slower than full bodies:** 2.5–5× sequentially. Under concurrency they need thread-pool decoding.
  - Collections current text never decodes.
  - Story Play current reads decode a short chain, about 2.6 ms for typical files.
- **Erasure of a delta base is new logic:** bounded re-encoding under locks (§7.1), with its own proof.
- **Collection bodies stop being globally deduplicated** (`document_body.sha256` PK today) and become scoped per collection.
  - That is also a correction, because global cross-tenant dedupe prevents tenant-scoped erasure.
  - Copying and adoption duplicate compressed content per scope.
- **The traces are synthetic.** Real agent behavior can move ratios several-fold (STOR-Q5).
- **Node zstd is marked experimental.** Mitigated by measured format portability; a maintained native binding is the fallback (STOR-Q1 gate).

### 7.5 Rejected alternatives

| Candidate                               | Reason (evidence)                                                                                                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A as constructed                        | 2.8–4.8× _above_ logical, WAL 6.5–10.6×, 2.2 s 8 MiB writes, ~133 TB at 10k stories                                                                                                        |
| A′ full lz4 bodies, current-only search | 1.06–1.56×; ~33 TB at 10k stories; a heavy story holds 20 GB                                                                                                                               |
| B Text Versioning v2 as designed        | Anchored plateau (7.7–8.6× on frequently edited documents). Second authority (object storage outside the transaction). One object per revision. 512 KiB cap. JS codec 10–431 ms per write. |
| C Git-backed storage                    | §7.4. Operational and authority cost exceeds a ~15% storage gain                                                                                                                           |
| E segments as the primary store         | Background compaction rewrites rows; 4–12× on large documents with this hot-tail policy. Kept as the cold-tier growth route.                                                               |
| Content-defined chunking                | Chunk sizes (0.5–8 MiB) far exceed edit granularity                                                                                                                                        |

## 8. Failure and operational analysis

| Scenario                            | Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Concurrent edits, stale publication | Unchanged. Version CAS and root `FOR UPDATE` decide. A losing writer's encoded row was never inserted.                                                                                                                                                                                                                                                                                                                                                                 |
| Concurrent erasure of a base        | Base `FOR NO KEY UPDATE` (writer) conflicts with `FOR UPDATE` (erasure). Whichever is second sees the other's result: the writer falls back to a full frame, and erasure re-encodes the new dependent.                                                                                                                                                                                                                                                                 |
| Concurrent erasures in one scope    | Serialized by the exclusive content scope lock. An erasure of P and an erasure of P's dependent T cannot interleave.                                                                                                                                                                                                                                                                                                                                                   |
| Cross-scope erasure fan-out         | One transaction per scope, in ascending scope id, idempotent and resumable. No erasure or fan-out transaction holds two scope locks. Writers may hold several shared locks, in story-then-collection order (§7.1).                                                                                                                                                                                                                                                     |
| Deadlock                            | Writers take finance, actor and command locks, then the shared content scope lock, then domain rows, then content rows in digest order. Erasure takes the exclusive content scope lock first, in its own transaction, then domain rows in the writers' order (attempt, then working set), then content rows ancestor-first. Erasure never coexists with a writer of its scope, and writers lock content rows in one global order, so no cycle forms. STOR-Q2 tests it. |
| Worker killed mid-write             | The transaction rolls back. No external objects.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Unknown commit outcome              | Existing receipts and idempotent replay. Digest conflict rules apply. A different but valid physical encoding of the same digest is never written over an existing row.                                                                                                                                                                                                                                                                                                |
| Corrupt row or missing base         | The FK prevents a missing row. Decode verifies the digest; failure is `corrupt`; dependents of a corrupt base fail; independent chains still read.                                                                                                                                                                                                                                                                                                                     |
| Pathological chain                  | Bounded by depth, chain bytes, reconstruction output and dependent count (§7.1)                                                                                                                                                                                                                                                                                                                                                                                        |
| Compaction / garbage collection     | None. The only physical rewrites are the erasure re-encode and the class-upgrade re-encode.                                                                                                                                                                                                                                                                                                                                                                            |
| Backup / restore / replication      | Ordinary `bytea`. Physical replication and PITR ship 0.014–0.27× logical WAL. A partial restore loses whole transactions only. Restore round trip NOT RUN (STOR-Q4).                                                                                                                                                                                                                                                                                                   |
| Multi-host                          | Any host with database access reads and writes. No shared filesystem or repository locks.                                                                                                                                                                                                                                                                                                                                                                              |
| Forks                               | Within a scope, a fork's bases point into its checkpoint's history. A cross-story fork copies the checkpoint closure bases-first, including tombstones (§7.1).                                                                                                                                                                                                                                                                                                         |
| Whole-scope deletion                | The base FK is `NO ACTION`, so a single statement that deletes a whole scope checks at statement end and succeeds.                                                                                                                                                                                                                                                                                                                                                     |
| Tenant isolation                    | Scope is part of the key and of the base FK, so no row can delta against another tenant's text.                                                                                                                                                                                                                                                                                                                                                                        |
| Class and eviction                  | Authoritative rows never depend on optional bases; optional removal uses the erasure procedure                                                                                                                                                                                                                                                                                                                                                                         |
| Access revocation                   | Unchanged. Authorization is decided above storage.                                                                                                                                                                                                                                                                                                                                                                                                                     |

## 9. Disposition of existing work

**Preserved unchanged:**

- WVW-03, WVW-04, WVW-05, WVW-06 and R01 source and migrations 0002/0004.
- All Collections relations other than bodies and search: collections, editions, documents, version intervals with digest identity, grants, operations.
- The operations and their concurrency semantics: edits, editions, adoption, managed prepare/commit, copy, retirement.
- The Mastra edition provider's contract.
- WVW-02's tools and locator contract.
- All evidence and branches.

**Corrected by [WVW-10](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-10-text-storage/ISSUE.md) (joined on `implementation/domain-wave-v`, 2026-12-06):**

- **Schema:** a new migration on top of 0003, which is not edited, because migration history is preserved:
  - `document_body` → collection-scoped `collection_content`.
  - `document_search_chunk` → `collection_search_text` and `collection_search_chunk` (indexed text only), plus `collection_indexed_edition`.
  - Trigram index on indexed text only.
  - Existing bodies are backfilled as `raw` rows; obsolete tables are retired in the same migration.
  - Code paths in `src/bodies.ts`, `src/documents/edit.ts`, `src/editions/read.ts`, `src/managed/managed.ts`, `src/search/search.ts` and `src/adapters/mastra-filesystem/{edition-filesystem,grep}.ts`.
- **Codec placement:** `@offscreen/text-versioning` is repurposed as the shared codec. Its object-storage path and COPY/ADD codec are retired in the same Change (preproduction replacement rule).
- **LIB-Q3 test:** replaced with a realistic per-representation storage test from this lab.

**Requires Wave VI reconciliation** (Wave VI design coordinator; owner-ratified, coordination in progress):

- CONVERGENCE §3.3 / §4.1 / §4.3: `story_play_content.body text lz4` becomes the shared physical encoding, with parentless content as full zstd frames. Add:
  - the class base rule;
  - the upgrade re-encode, which replaces the packet's "never touches body";
  - the erasure procedure: scope advisory lock, then domain rows in the writers' order, then content rows ancestor-first, dependent re-encoding, tombstone without a base;
  - invariant I-1 and the fork-copy order;
  - optional removal through erasure;
  - the column-level `UPDATE` grants.
- Digest references, PK, story-scoped erasure, `class` and same-transaction capture are unchanged.
- WVW-07/08 schema tasks and WVW-09 proofs.

**May continue independently:** grep safety (worker-thread executor, `bindLocalTool`), and WVW-07 parts that do not create or write bodies (admission, attempts, command receipts, fence, effects), if commissioned.

## 10. Decisions and remaining evidence

| ID      | Item                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| STOR-D1 | **Ratified (owner, 2026-12-06):** §7 architecture                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| STOR-D2 | **Ratified (owner, 2026-12-06):** collection bodies scoped per collection, ending global cross-collection deduplication                                                                                                                                                                                                                                                                                                                                                              |
| P-1     | **Ratified (owner, 2026-12-06):** eager ranked search covers current corpora and adopted editions. Historical editions get on-demand grep and ranked search within the existing bounds and deadlines, with the explicit `incomplete` result beyond them (§7.1 Search). No capability is removed. An adopted historical edition whose not-yet-indexed text exceeds 64 MiB or 500 bodies is recorded `on-demand` and searched on demand instead (OD-W10-1, owner-approved 2026-12-06). |
| Erasure | **Ratified (owner, 2026-12-06):** synchronous, single-transaction erasure under the §7.1 procedure                                                                                                                                                                                                                                                                                                                                                                                   |
| STOR-Q1 | Codec module qualification: parentless full-frame capture cost on the paid-result path, Story Play overlay grep cost, async decode, peak RSS at 8 MiB, 8–64 concurrent readers and writers, admission bound, event-loop latency, on-demand historical search latency at the 64 MiB bound, `EXPLAIN (ANALYZE, BUFFERS)` of the chain CTE and current searches at realistic volume; maintained native binding as a fallback                                                            |
| STOR-Q2 | Erasure with dependents: re-encode, tombstone, projection removal, concurrent writers and readers, two concurrent erasures of a base and its dependent (no deadlock), a multi-row writer racing an erasure of one of its bases, a two-story withdrawal fan-out racing another, stored `depth`/`chain_bytes` stay upper bounds, measured work bound                                                                                                                                   |
| STOR-Q3 | Corruption and missing-base detection; conflict and upgrade rules; idempotent replay                                                                                                                                                                                                                                                                                                                                                                                                 |

**Proof owners.**

- [WVW-10 PROOF](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-10-text-storage/VERIFICATION.md) proved STOR-Q3 natively for the codec and Collections. Its G03 (STOR-Q1) and G04 (STOR-Q4) remain with the acceptance lead and are NOT RUN.
- STOR-Q2 (erasure), and the Story Play parts of Q1 and Q3, belong to the Story Play erasure and content Changes (WVW-07, proven jointly in WVW-09), because Collections has no erasure operation.
- STOR-Q5 is retained for real-agent workload calibration after first playable.
  | STOR-Q4 | Backup/restore round trip and logical replication of content rows |
  | STOR-Q5 | **Retained (owner):** re-measure on recorded real agent edit traces; tune chain bounds and evaluate intermediate snapshots |

## 11. Review record

- **Review 1** (fresh-context design challenger, against `60f06ea7c`): DEFENDED WITH CHANGES.
  - H1: hot text copy outside erasure.
  - H2: base erased between encode and insert.
  - H3: unbounded erasure fan-out and unstated lock order.
  - H4: fleet comparison not like with like.
  - M1–M7: lab policy and DDL differing from the proposal, parameter disclosure, class and tombstone rules, fork invariant, P-1 bound, fixture realism, projection framing.
  - L1–L4.
- The Wave VI design coordinator raised the same contract points independently.
- Corrected at `80369bed7`. The lab was re-run end to end with no paragraph reuse, the proposed DDL and policy, and like-for-like projection.
- **Review 2** (focused fresh-context re-review, against `80369bed7`): DEFENDED WITH CHANGES.
  - It confirmed every §5–§6 figure against the raw results, and H1, H2, H4, M1, M5, M6 and M7 closed.
  - **High N1:** erasure-versus-erasure deadlock.
  - **Medium:** N2 stale `depth`/`chain_bytes`, N3 parentless Story Play content, N4 privileges, N5 upgrade without text, N6 fork-copy order and tombstones, N7 an overstated sensitivity claim.
  - **Low:** isolation level, tombstones counting toward K, values read under the base lock, lab fidelity, an unarchived codec probe, whole-scope deletion, overlay grep cost.
- **This revision corrects all of them** in §4–§10 and archives the codec probe. The Wave VI design coordinator then corrected the erasure lock order: the advisory lock comes before the domain rows. N1 and N2 are added to STOR-Q2.
- **Owner ratification (2026-12-06), against `baab6829d`:** STOR-D1, STOR-D2, P-1 and synchronous transactional erasure. Every existing product, historical-fidelity, authorization, transactional-publication, financial-custody and erasure guarantee is preserved. This authorizes design closure and implementation planning, not construction, production migrations or integration.
- **Review 3** (focused confirmation, against `baab6829d`): CONFIRMED WITH CHANGES. No Critical or High findings.
  - Medium: the deadlock argument assumed a writer holds one content-row lock.
  - Medium: cross-scope erasure order was undefined.
  - Low: erasure must not run inside a transaction that already holds domain locks.
  - All three are corrected here: the shared/exclusive content scope lock, digest-ordered multi-row writer locks, one transaction per scope in fan-out, and `eraseContent` always in its own transaction.
