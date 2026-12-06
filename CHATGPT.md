# ChatGPT | client adapter

Start with [AGENTS.md](AGENTS.md), then the relevant shared owner sections for roles, severity, investigation depth, safety and lifecycle. This adapter does not make ChatGPT the exclusive designer, planner or reviewer. Another capable client may hold those roles. Portable planner procedure lives in the [planner investigation standard](.agents/references/planner-investigation-standard.md), including [continuous development flow](.agents/references/planner-investigation-standard.md#continuous-development-flow) and the [artifact handoff](.agents/references/planner-investigation-standard.md#artifact-handoff). Implementation launches use [implementation handoff](.agents/skills/implementation-handoff/SKILL.md). Prepare client-neutral packets and launch prompts unless the owner selects a client. Do not assume Cursor, Claude Code or a particular model is the default executor. If the owner selects one, adapt only invocation, model routing and native tool mechanics; retain the same accepted Change and checks. This file does not duplicate that procedure.

## Continuous development flow

Normative batch completion is the [planner continuous-development flow](.agents/references/planner-investigation-standard.md#continuous-development-flow). This heading remains so older links resolve.

## Current read-only setup

The owner's ChatGPT session has read-only GitHub access. It may investigate, design and review, and it delivers complete artifacts. It does not attempt remote writes. A write-authorized local custodian persists them and verifies the imported content against the reviewed candidate. Optional frozen source packaging is `pnpm repo:snapshot:chatgpt`; see the [snapshot runbook](docs/runbooks/chatgpt-design-snapshot.md). A snapshot is a frozen revision, not a live worktree.

### Local Git patch delivery

**Owner direction (2026-12-01, simplified 2026-12-05): Python helper, two commands, tolerant of a moving branch.** The heading is retained for existing links. For a repository edit from read-only ChatGPT, deliver one downloadable, self-contained `.py` helper built from the maintained [handoff engine](scripts/repo-tools/chatgpt-handoff.py) (payload contract in [tooling](scripts/repo-tools/README.md#parallel-workspace-handoffs)). Never `.js`/`.mjs`/`.cjs` (the owner's browser blocks them). Do not use `.sh` for content edits: exact text replacement inside a shell script is fragile to quote and escape. A raw `.patch` is used only when the owner asks for one. The engine handles ordinary UTF-8 additions and exact anchor edits. Anything else (removals, moves, binaries) needs a small guarded specialized helper, with the reason stated.

**Parallel commits are normal.** The owner runs many agents in parallel, and `main` moves constantly. A newer HEAD, unrelated commits, or other edits elsewhere in the same file are **never** a reason to refuse. Edits are exact `[old, new]` anchors matched against the file as it is *now*. Publication fetches the current remote tip, applies the same anchors to it and pushes on top, so no hash pinning of the base, ancestors or whole files is needed. `base` is informational only. Stop only for a real problem:

- an anchor that is missing (someone changed that exact text) or occurs more than once;
- a new file that already exists with different content;
- uncommitted or staged local content in an owned path that is not this handoff's result;
- a file listed in `dependencies` that changed.

Use `dependencies` (path → blob SHA) only when the edit would become wrong if a file it does not touch changed, such as a SHA-bound verdict or a contract being quoted. It is normally empty. Already-applied anchors and identical additions are no-ops, so rerunning is safe.

**Anchor hygiene (the usual cause of failed validation):** copy `old` verbatim from the current file, include enough surrounding text to be unique, keep anchors small and local (a sentence or a paragraph, not a whole section), and prefer several small anchors over one large one. Do not anchor on text another parallel stream is likely to touch, such as status tables or shared progress lines, unless that text is the subject of the edit. Use exact replacement anchors to remove obsolete text from living files, not a technically convenient appended correction. Anchor safety is not a reason to leave a contradictory current specification or create a superseding companion file; if an actual overlap prevents a safe edit, re-read and reconcile the affected owner. Preserve unique historical evidence separately as required by the [binding root rule](AGENTS.md#current-state-editing-and-preproduction-replacement-owner-direction-2026-12-06). Use a new independent file for a session entry, not an edit to a shared daily note. The commit message must pass `scripts/repo-tools/check-commit-message.mjs`: `type(scope): outcome`, a blank line, then `Why:` and `Evidence:` (see [commit policy](.agents/rules/git-commits.md)).

**Two copy-paste commands, both run from the primary checkout on `main`.** The helper locates the single existing checkout of the target branch through `git worktree list`, so the owner never runs `cd`, switches branches or fills in placeholders. It refuses if the branch is not checked out exactly once. Use a unique helper filename per delivery (e.g. `fsx-e1-candidate-2026-12-05a.py`). If a file of the same name is already in Downloads, the browser renames the new download and the command would find the old one. Command 1 checks and applies, then shows status, with no commit. Command 2 publishes: it builds the commit on the current remote tip, pushes without force, retries if the remote moves during the push, and then fast-forwards the local branch when it safely can. Otherwise it leaves the applied edits in place and says to `git pull --ff-only` later. Show the full commit message in the response text; it is embedded in the helper, which prints it before publishing. Both commands take the per-branch join lock from [Git lifecycle](.agents/rules/git-lifecycle.md#mandatory-change-branch-policy). Never use `git add -A`, force-push, reset, stash or rebase. Unrelated dirty or staged files are left alone. The owner decides when to run command 2.

```bash
bash -c 'shopt -s nullglob; p=(/mnt/c/Users/*/Downloads/"$1"); (( ${#p[@]} == 1 )) || { echo "Expected exactly one $1 in Windows Downloads" >&2; exit 1; }; python3 "${p[0]}" --apply' bash actual-helper-filename.py
```

```bash
bash -c 'shopt -s nullglob; p=(/mnt/c/Users/*/Downloads/"$1"); (( ${#p[@]} == 1 )) || { echo "Expected exactly one $1 in Windows Downloads" >&2; exit 1; }; python3 "${p[0]}" --publish' bash actual-helper-filename.py
```

Substitute the real filename in both. Assume no Windows interop (`powershell.exe`, `wslpath`). An older helper or a different working directory still has to obey the primary-checkout rule: resolve the attached branch from `git worktree list --porcelain -z` inside the command and refuse if the result is missing or ambiguous. For delivery mechanics, follow the current `main` version of this section even when the substantive work is on an older branch.

Report what was actually validated. A generated helper is not evidence that the checkout changed, was committed or was accepted, and this transport does not change design review, approval, commission or proof boundaries. Follow [artifact handoff](.agents/references/planner-investigation-standard.md#artifact-handoff) and the [local patch round trip](docs/runbooks/chatgpt-design-snapshot.md#local-patch-round-trip). Do not delegate routine translation of decided edits to a paid implementation agent.

A new chat does not see this file unless it retrieves it. Load `AGENTS.md` and this adapter from the active branch, then follow the planner standard, before a handoff. If current files are unavailable, say so and request a snapshot or repository access.

Cold-start prompt: “Offscreen RPG planning: load AGENTS.md and CHATGPT.md from the active branch, then follow the planner investigation standard before any implementation handoff.”
