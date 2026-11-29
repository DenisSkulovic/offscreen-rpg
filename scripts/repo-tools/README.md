# Repository tooling

Repository-level maintenance and architecture checks live here. `module-graph.mjs` discovers workspace packages and inspects their source imports; workspace discovery and source scanning must agree.

## Repository Observatory

`pnpm repo:observatory` creates an offline HTML report in ignored `out/repo-observatory/` with a unique timestamp and commit identity. Use `pnpm repo:observatory --days 90 --ref main` for a longer history, or `--timezone UTC` for UTC day boundaries. Requires Git and Python 3.9+ with timezone data; no service, installation, or network access is needed. Open the printed HTML path in a browser. The default is 30 calendar days (today partial) on committed HEAD, independent of the working tree.

The twenty matrices distinguish end-of-day file counts and uncompressed blob sizes from adjacent-snapshot changes. Renames count as deletion plus addition, intra-day changes that cancel are invisible, missing history is unknown, and role classification is path-based. The scope filters affect the KPI cards as well as the matrix; cross-sections use the selected snapshot. Matrix totals and CSV export cover visible rows, not omitted rows. Reports contain file paths and sizes, including historical paths, so keep them local unless sharing is intentional. Reports are never automatically deleted or overwritten.

`pnpm repo:observatory:test` runs focused temporary-repository checks for snapshot identity, same-size changes, deletion, safe JSON embedding, exclusive output, ignored output and redirected directory refusal.

## Known limitations

**AC08 graph check:** `node scripts/repo-tools/module-graph.mjs --json` on the AC08 worktree still reports one `forbidden-authority-writer-import` in `packages/story-engine`, unchanged by Agent Core. Joint closure comparison remains NOT RUN.

**AC-M01 focused proof (2026-11-27, PASS):** `module-graph.mjs` loads manifests before listing source and keeps a file only when it sits under a loaded package `src/` tree. A temp Git fixture showed an undeclared grouped import of `@offscreen/fixture` from `packages/platform/nested/src/index.ts`, then a declared resolved edge, a README-only directory excluded, and a duplicate package name refused through the existing manifest-unreadable route. `node --test scripts/repo-tools/module-graph.test.mjs` passed, including the existing injected graph cases.

**Affected-check grouped manifests (2026-11-27, PASS):** `isWorkspacePackageManifest` recognizes `packages/(domain|ai|commerce|platform|foundation)/<leaf>/package.json` as well as flat `apps`, `packages`, and `tools` leaves. Grouped deletion and both sides of a rename select full scope. An ordinary grouped source path stays affected. `packages/not-a-family/leaf/package.json` is not a recognized manifest. `node --test scripts/repo-tools/affected-check.test.mjs` passed.

**Knowledge boundary (2026-11-27, PASS):** `classifyPackageExport` and `classifyCommandAuthority` accept one recognized family segment. Direct `classifyKnowledgeBoundary` cases cover a grouped manifest export, a grouped `src/index.ts` export, a grouped command schema, an unrecognized nested path, and a test file. Named persistence paths are unchanged. `node scripts/repo-tools/wiki-content-health.mjs --self-test` passed.

Joint E1 certification, the real repository graph after packages move, and broad wiki maintenance remain with AC08. These focused checks do not certify that layout.
