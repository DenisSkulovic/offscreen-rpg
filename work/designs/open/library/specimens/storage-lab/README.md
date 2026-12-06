# STOR-INV-1 storage lab

This lab supplies the evidence for [STOR-INV-1](../../STORAGE-INVESTIGATION.md). It is not product source. Every strategy reads the same revision files.

| Script | Purpose |
| --- | --- |
| `gen.mjs <corpusDir> <docsDir> <outDir>` | Deterministic traces H1–H7 from a prose corpus and a Markdown notes corpus. The prose corpus was Project Gutenberg #2701, 1342, 2600, 98, 1400, 84, 345 and 174; the notes corpus was this repository's `docs/`. |
| `strategies.mjs <historyDir> [names]` | In-process payload replay of full zstd/deflate, anchored zstd, chained zstd and segments. It also replays Text Versioning, which needs two copies of its `dist` beside the script: `tv-asis/`, and `tv-lifted/` with the size caps raised. |
| `git.mjs <historyDir> <workDir>` | Native Git: `fast-import`, default and aggressive `repack`, and `cat-file --batch` reads |
| `pg.mjs <historyDir> constructed\|lz4-plain\|chain-bytea [max]` | Native PostgreSQL. The constructed variant uses migration 0003's body and search DDL. |
| `pgread.mjs <historyDir>` | PostgreSQL read latency, sequential and 8 concurrent, for full bodies vs chains |
| `project.py` | Fleet projection from `results/*.jsonl` (run from `results/`) |

The PostgreSQL scripts need two environment variables:
- `LAB_DATABASE_URL`: a disposable PostgreSQL 18 database.
- `PG_RESOLVE_FROM`: the path of any `package.json` whose `node_modules` contains `pg`.

The recorded run used Node 24.19.0, Git 2.43.0 and PostgreSQL 18.7 (Docker), on 2026-12-06.
