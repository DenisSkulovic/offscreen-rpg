# Repository tooling

Repository-level maintenance and architecture checks live here. `module-graph.mjs` discovers workspace packages and inspects their source imports; workspace discovery and source scanning must agree.

## Parallel workspace handoffs

`python3 scripts/repo-tools/session-notes.py list` or `read [--date YYYY-MM-DD] [--scope slug] [--ref HEAD]` reads a single committed tree's legacy daily notes and independent episode files. No writes or generated tracked index. See [session policy](../../.agents/rules/session-minutes.md).

`chatgpt-handoff.py` is the maintained text handoff engine (Linux/WSL, Python 3.9+, Git, Node for the commit-message check). The payload is a JSON object with these fields. `version: 2`. `branch`: the target branch, which must be checked out exactly once among the worktrees. `additions`: path → complete UTF-8 text. `edits`: path → ordered list of exact `[old, new]` anchors. `message`: the complete commit message. Optional `base`: the SHA the author read, informational only. Optional `dependencies`: path → blob SHA for files the edit relies on but does not change; a change to one stops the run. Use it only when it genuinely matters; it is normally empty. Legacy v1 fields `ancestors`, `base_blobs` and `strict` are accepted and ignored.

Anchors are matched against the current file. Each `old` must occur exactly once. An anchor whose `new` is already present counts as applied, so reruns are safe. A moving branch tip is not a conflict. `--apply` checks the edits and writes them, with no commit. `--publish` fetches the remote tip, reapplies the same anchors to it, commits there with the embedded message, pushes without force (retrying if the remote moves mid-push), and then fast-forwards the local branch when Git allows it. Both take the per-branch join lock. The run stops on a missing or ambiguous anchor, an addition that conflicts with an existing file, foreign dirty or staged content in an owned path, a changed pinned dependency, or a rejected commit message. Unrelated work is never touched. There is no reset, stash, rebase or force. The engine does not handle removals, renames or binary files.

`python3 scripts/repo-tools/chatgpt-handoff.py --pack payload.json delivered.py` writes the standalone helper. ChatGPT can produce the same bundle by embedding the payload in place of `PAYLOAD = None  # PACK_PAYLOAD_V1`. Its checks cover text, Python/JSON syntax and the commit message, not behavior.

Focused tests: `python3 scripts/repo-tools/parallel-workspace-test.py` uses temporary Git repositories only. No cluster or provider. These tests complement existing maintenance/retirement/selection checks; the catalog and ledger formats are unchanged.

## Repository Observatory

`pnpm repo:observatory` creates an offline HTML report in ignored `out/repo-observatory/` with a unique timestamp and commit identity. Use `pnpm repo:observatory --days 90 --ref main` for a longer history, or `--timezone UTC` for UTC day boundaries. Requires Git and Python 3.9+ with timezone data; no service, installation, or network access is needed. Open the printed HTML path in a browser. The default is 30 calendar days (today partial) on committed HEAD, independent of the working tree.

The twenty matrices distinguish end-of-day file counts and uncompressed blob sizes from adjacent-snapshot changes. Renames count as deletion plus addition, intra-day changes that cancel are invisible, missing history is unknown, and role classification is path-based. The scope filters affect the KPI cards as well as the matrix; cross-sections use the selected snapshot. Matrix totals and CSV export cover visible rows, not omitted rows. Reports contain file paths and sizes, including historical paths, so keep them local unless sharing is intentional. Reports are never automatically deleted or overwritten.

`pnpm repo:observatory:test` runs focused temporary-repository checks for snapshot identity, same-size changes, deletion, safe JSON embedding, exclusive output, ignored output and redirected directory refusal.

## Known limitations

**Wiki retrieval (E5, measured 2026-11-30 at `17059aa533e6f74eaa6e52c9935bb017bffd6da4`):** direct owner navigation is complete, but static v2 complete top-five retrieval is 33.33% for 30 original questions and 20% for ten derived paraphrases; primary-owner top-five recall is 66.67% and 30% respectively. Compound status retrieval is incomplete (0% complete top-five). The three E2 questions about item ownership, consequence admission and implemented standing returned misleading or incomplete primary destinations; historical distractors can rank highly. A search score or heading classification is not authority. Follow the permanent owner and its evidence/limits using [documentation navigation](../../docs/README.md). The migrated owner dataset is `wiki-static-v1-e5-owner-migration`; the v2 and paraphrase reports still carry the old version label, and those paraphrases are not an independent held-out evaluation. Preserve these limitations (E5 joint review M01/M04/M05); revisit ranking, authority classification, compound answer coverage and version propagation only through an explicitly selected bounded tooling improvement with independent questions and negative historical cases. Do not tune against the frozen gold alone.

**AC08 graph check:** `node scripts/repo-tools/module-graph.mjs --json` on the AC08 worktree still reports one `forbidden-authority-writer-import` in `packages/story-engine`, unchanged by Agent Core. Joint closure comparison remains NOT RUN.

**AC-M01 focused proof (2026-11-27, PASS):** `module-graph.mjs` loads manifests before listing source and keeps a file only when it sits under a loaded package `src/` tree. A temp Git fixture showed an undeclared grouped import of `@offscreen/fixture` from `packages/platform/nested/src/index.ts`, then a declared resolved edge, a README-only directory excluded, and a duplicate package name refused through the existing manifest-unreadable route. `node --test scripts/repo-tools/module-graph.test.mjs` passed, including the existing injected graph cases.

**Affected-check grouped manifests (2026-11-27, PASS):** `isWorkspacePackageManifest` recognizes `packages/(domain|ai|commerce|platform|foundation)/<leaf>/package.json` as well as flat `apps`, `packages`, and `tools` leaves. Grouped deletion and both sides of a rename select full scope. An ordinary grouped source path stays affected. `packages/not-a-family/leaf/package.json` is not a recognized manifest. `node --test scripts/repo-tools/affected-check.test.mjs` passed.

**Knowledge boundary (2026-11-27, PASS):** `classifyPackageExport` and `classifyCommandAuthority` accept one recognized family segment. Direct `classifyKnowledgeBoundary` cases cover a grouped manifest export, a grouped `src/index.ts` export, a grouped command schema, an unrecognized nested path, and a test file. Named persistence paths are unchanged. `node scripts/repo-tools/wiki-content-health.mjs --self-test` passed.

Joint E1 certification, the real repository graph after packages move, and broad wiki maintenance remain with AC08. These focused checks do not certify that layout.
