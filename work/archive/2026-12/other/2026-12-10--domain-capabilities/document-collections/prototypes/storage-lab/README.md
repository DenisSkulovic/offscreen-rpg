# STOR-INV-1 storage lab

This lab supplies the evidence for [STOR-INV-1](../../STORAGE-INVESTIGATION.md). It is not product source. Every strategy reads the same revision files.

| Script | Purpose |
| --- | --- |
| `gen.mjs <corpusDir> <notesRoot> <outDir>` | Deterministic traces H1–H7 (seed 20261206). The prose corpus is 28 Project Gutenberg novels; the notes corpus is every Markdown file under this repository's `docs/`, `work/` and `.agents/`. Pools are deduplicated and reset per history, so no history reuses a paragraph (generation fails instead). |
| `strategies.mjs <historyDir> [names]` | In-process payload replay of full zstd/deflate, anchored zstd, the proposed chain policy and segments. It also replays Text Versioning, which needs two copies of its `dist` beside the script: `tv-asis/`, and `tv-lifted/` with the size caps raised. |
| `git.mjs <historyDir> <workDir>` | Native Git: `fast-import`, default and aggressive `repack`, and `cat-file --batch` reads |
| `pg.mjs <historyDir> constructed\|lz4-plain\|chain-bytea [max]` | Native PostgreSQL. `constructed` is migration 0003's body and search DDL with the source chunking. `chain-bytea` is the proposed scoped DDL (digest PK, base FK, base index) and policy, including the base lock and dependent count. |
| `pgread.mjs <historyDir>` | Read latency for full bodies vs chains, sequential and 8 concurrent |
| `codec-probe.mjs <historyDir> <outDir>` | Delta size and time, proposed vs default zstd parameters; writes files for a reference `zstd` CLI decode (`results/codec-probe.jsonl`) |
| `project.py` | Like-for-like fleet projection; run inside `results/` |

The PostgreSQL scripts need two environment variables:
- `LAB_DATABASE_URL`: a disposable PostgreSQL 18 database.
- `PG_RESOLVE_FROM`: the path of any `package.json` whose `node_modules` contains `pg`.

The recorded run used Node 24.19.0, Git 2.43.0 and PostgreSQL 18.7 (Docker), on 2026-12-06.

**Lab fidelity limits.**
- The lab is single-connection and encodes inside the transaction, so no lock contention, K-cap trigger under concurrency, erasure or class upgrade is exercised.
- It computes the full frame only when the delta is at least a quarter of the text. Below that it assumes the delta is smaller.
- `pg.mjs` declares the base FK `ON DELETE RESTRICT`, and `pgread.mjs` orders chains by `depth`; the proposal uses `NO ACTION` and recursion order. Neither changes sizes or latency.

The CLI check used the reference `zstd` 1.5.4 in the `postgres:18.7-bookworm` image, running `zstd -d --long=27 --patch-from=base.txt delta.zst` on each probe directory. All three outputs matched their targets byte for byte.
