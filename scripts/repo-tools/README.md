# Repository tooling

A script lives here only when Git, pnpm, Turborepo, dependency-cruiser or another maintained dependency cannot do the job. Prefer deleting one over extending it. Most have no tests: if one breaks, fix it. The gates have, as integration tests, and the `*.check.ts` files are static checks of the repository itself, run by `pnpm docs:check` ([code quality](../../.agents/rules/code-quality.md#structure-gate)).

| File | What it does |
| --- | --- |
| `check-structure.mjs` | The structure gate, `pnpm check:structure` ([code quality](../../.agents/rules/code-quality.md#structure-gate)) |
| `test-kinds.check.ts` | Every permitted test script and CI test command; refuses any other ([testing](../../.agents/rules/testing.md)) |
| `ci-scope.check.ts` | Proves [the table of CI](../../docs/system/engineering-environment.md#what-ci-runs); [`tools/ci-scope`](../../tools/ci-scope/README.md) decides by it |
| `local-tasks.check.ts` | Proves the table of [what runs locally](../../docs/system/engineering-environment.md#what-runs-locally): which cached tasks each file reruns |
| `pre-push.check.ts` | Compares the push hook with [the list of its steps](../../docs/system/engineering-environment.md#what-runs-locally) |
| `red-main.ts` | Opens an issue when a run on `main` is red |
| `advisories.ts` | Opens an issue for a new advisory against the production dependencies, daily |
| `issue-report.ts` | Writes to the open issue of `red-main.ts` or `advisories.ts`, or opens it |
| `delivery.ts` and the other `delivery-*.ts` | The [measures of delivery](../../.agents/references/delivery.md#the-measures) for a period, `pnpm repo:delivery` |
| `footprint.ts` | Files, and lines added and removed, by kind of file |
| `check-commit-message.ts` | The `commit-msg` hook (`pnpm repo:hooks:install`) |
| `chatgpt-handoff.py` | Applies and publishes text edits from a ChatGPT session |
| `stack*.mjs`, `offscreen.mjs`, `headlamp-kubeconfig.ts`, `repair-docker-desktop.ps1` | Operator commands for the release cluster and the retired release stack |

## ChatGPT handoff

`chatgpt-handoff.py` is the maintained text handoff engine (Linux/WSL, Python 3.9+, Git, Node for the commit-message check). The payload is a JSON object with these fields. `version: 2`. `branch`: the target branch, never `main` (GitHub refuses a push to it), which must be checked out exactly once among the worktrees. `additions`: path → complete UTF-8 text. `edits`: path → ordered list of exact `[old, new]` anchors. `message`: the complete commit message. Optional `base`: the SHA the author read, informational only. Optional `dependencies`: path → blob SHA for files the edit relies on but does not change; a change to one stops the run. Use it only when it genuinely matters; it is normally empty. Legacy v1 fields `ancestors`, `base_blobs` and `strict` are accepted and ignored.

Anchors are matched against the current file. Each `old` must occur exactly once. An anchor whose `new` is already present counts as applied, so reruns are safe. A moving branch tip is not a conflict. `--apply` checks the edits and writes them, with no commit. `--publish` fetches the remote tip, reapplies the same anchors to it, commits there with the embedded message, pushes without force (retrying if the remote moves mid-push), and then fast-forwards the local branch when Git allows it. Both take the per-branch join lock. The run stops on a missing or ambiguous anchor, an addition that conflicts with an existing file, foreign dirty or staged content in an owned path, a changed pinned dependency, or a rejected commit message. Unrelated work is never touched. There is no reset, stash, rebase or force. The engine does not handle removals, renames or binary files.

`python3 scripts/repo-tools/chatgpt-handoff.py --pack payload.json delivered.py` writes the standalone helper. ChatGPT can produce the same bundle by embedding the payload in place of `PAYLOAD = None  # PACK_PAYLOAD_V1`. Its checks cover text, Python/JSON syntax and the commit message, not behavior.

## Footprint

`pnpm repo:footprint --base <ref>` prints files, and lines added, removed and net, since the current branch left `<ref>`, split into code and config, tests, docs and generated files. `.gitattributes` names the generated files, which GitHub collapses in a diff. It includes uncommitted and new files. [Review policy](../../.agents/rules/review-policy.md#what-every-review-checks) says how reviewers read the numbers.
