# STOR-INV-1 storage lab

This lab supplies the evidence for [STOR-INV-1](../../STORAGE-INVESTIGATION.md). It is not product source. Every strategy reads the same revision files.

| Script | Purpose |
| --- | --- |
| `gen.mjs <corpusDir> <notesRoot> <outDir>` | Deterministic traces H1–H7 (seed 20261206). The prose corpus is 28 Project Gutenberg novels; the notes corpus is every Markdown file under this repository's `docs/`, `work/` and `.agents/`. Pools are deduplicated and reset per history, so no history reuses a paragraph (generation fails instead). |
| `strategies.mjs <historyDir> [names]` | In-process payload replay of full zstd/deflate, anchored zstd, the proposed chain policy and segments. It also replays Text Versioning, which needs two copies of its `dist` beside the script: `tv-asis/`, and `tv-lifted/` with the size caps raised. |
| `git.mjs <historyDir> <workDir>` | Native Git: `fast-import`, default and aggressive `repack`, and `cat-file --batch` reads |
| `pg.mjs <historyDir> constructed\|lz4-plain\|chain-bytea [max]` | Native PostgreSQL. `constructed` is migration 0003's body and search DDL with the source chunking. `chain-bytea` is the proposed scoped DDL (digest PK, base FK, base index) and policy, including the base lock and dependent count. |
| `pgread.mjs <historyDir>` | Read latency for full bodies vs chains, sequential and 8 concurrent |
| `project.py` | Like-for-like fleet projection; run inside `results/` |

The PostgreSQL scripts need two environment variables:
- `LAB_DATABASE_URL`: a disposable PostgreSQL 18 database.
- `PG_RESOLVE_FROM`: the path of any `package.json` whose `node_modules` contains `pg`.

The recorded run used Node 24.19.0, Git 2.43.0 and PostgreSQL 18.7 (Docker), on 2026-12-06.
