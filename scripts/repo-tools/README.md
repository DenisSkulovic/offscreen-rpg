# Repository tooling

Repository-level maintenance and architecture checks live here. `module-graph.mjs` makes the workspace checks dependency-cruiser cannot yet make and runs as part of `pnpm lint:deps`.

## Parallel workspace handoffs

`python3 scripts/repo-tools/session-notes.py list` or `read [--date YYYY-MM-DD] [--scope slug] [--ref HEAD]` reads a single committed tree's legacy daily notes and independent episode files. No writes or generated tracked index. See [session policy](../../.agents/rules/session-minutes.md).

`chatgpt-handoff.py` is the maintained text handoff engine (Linux/WSL, Python 3.9+, Git, Node for the commit-message check). The payload is a JSON object with these fields. `version: 2`. `branch`: the target branch, which must be checked out exactly once among the worktrees. `additions`: path → complete UTF-8 text. `edits`: path → ordered list of exact `[old, new]` anchors. `message`: the complete commit message. Optional `base`: the SHA the author read, informational only. Optional `dependencies`: path → blob SHA for files the edit relies on but does not change; a change to one stops the run. Use it only when it genuinely matters; it is normally empty. Legacy v1 fields `ancestors`, `base_blobs` and `strict` are accepted and ignored.

Anchors are matched against the current file. Each `old` must occur exactly once. An anchor whose `new` is already present counts as applied, so reruns are safe. A moving branch tip is not a conflict. `--apply` checks the edits and writes them, with no commit. `--publish` fetches the remote tip, reapplies the same anchors to it, commits there with the embedded message, pushes without force (retrying if the remote moves mid-push), and then fast-forwards the local branch when Git allows it. Both take the per-branch join lock. The run stops on a missing or ambiguous anchor, an addition that conflicts with an existing file, foreign dirty or staged content in an owned path, a changed pinned dependency, or a rejected commit message. Unrelated work is never touched. There is no reset, stash, rebase or force. The engine does not handle removals, renames or binary files.

`python3 scripts/repo-tools/chatgpt-handoff.py --pack payload.json delivered.py` writes the standalone helper. ChatGPT can produce the same bundle by embedding the payload in place of `PAYLOAD = None  # PACK_PAYLOAD_V1`. Its checks cover text, Python/JSON syntax and the commit message, not behavior.

Focused tests: `python3 scripts/repo-tools/parallel-workspace-test.py` uses temporary Git repositories only. No cluster or provider. These tests complement existing maintenance/retirement/selection checks; the catalog and ledger formats are unchanged.

## Change footprint

`pnpm repo:footprint --base <ref>` prints lines added, removed and net since the current branch left `<ref>`, split into code and config, tests, docs, work records and generated files. It includes uncommitted and new files. [Review policy](../../.agents/rules/review-policy.md#what-every-review-checks-owner-direction-2026-12-08) says how reviewers read the numbers.

## Known limitations

**Wiki retrieval (E5, measured 2026-11-30 at `17059aa533e6f74eaa6e52c9935bb017bffd6da4`):** direct owner navigation is complete, but static v2 complete top-five retrieval is 33.33% for 30 original questions and 20% for ten derived paraphrases; primary-owner top-five recall is 66.67% and 30% respectively. Compound status retrieval is incomplete (0% complete top-five). The three E2 questions about item ownership, consequence admission and implemented standing returned misleading or incomplete primary destinations; historical distractors can rank highly. A search score or heading classification is not authority. Follow the permanent owner and its evidence/limits using [documentation navigation](../../docs/README.md). The migrated owner dataset is `wiki-static-v1-e5-owner-migration`; the v2 and paraphrase reports still carry the old version label, and those paraphrases are not an independent held-out evaluation. Preserve these limitations (E5 joint review M01/M04/M05); revisit ranking, authority classification, compound answer coverage and version propagation only through an explicitly selected bounded tooling improvement with independent questions and negative historical cases. Do not tune against the frozen gold alone.

**Knowledge boundary (2026-11-27, PASS):** `classifyPackageExport` and `classifyCommandAuthority` accept one recognized family segment. Direct `classifyKnowledgeBoundary` cases cover a grouped manifest export, a grouped `src/index.ts` export, a grouped command schema, an unrecognized nested path, and a test file. Named persistence paths are unchanged. `node scripts/repo-tools/wiki-content-health.mjs --self-test` passed.

Joint E1 certification and broad wiki maintenance remain with AC08. These focused checks do not certify that layout.
