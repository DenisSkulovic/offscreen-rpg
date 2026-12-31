# ChatGPT | client adapter

Start with [AGENTS.md](AGENTS.md), then the process sections the task needs in [WORKFLOW.md](WORKFLOW.md) and its rules. This adapter covers only how ChatGPT reads and delivers. It does not make ChatGPT the designer, tech lead or reviewer by default: any capable client may hold those roles.

Tech lead work follows [planning](.agents/references/planning.md), including [delivering the whole assignment](.agents/references/planning.md#deliver-the-whole-assignment) and [artifact handoff](.agents/references/planning.md#artifact-handoff). Delegated implementation uses [subtasks](.agents/references/planning.md#subtasks) and [coordination](.agents/references/coordination.md). Write client-neutral issues and launch prompts unless the owner selects a client. When the owner selects one, adapt only invocation, model routing and native tool mechanics; the issue and its checks stay the same.

## Read-only setup

The owner's ChatGPT session has read-only GitHub access. It investigates, designs and reviews, and delivers complete artifacts. It never attempts remote writes. A local integrator with write access applies them and verifies the imported content against the reviewed candidate. The [snapshot](.agents/project/PROJECT.md#commands) writes an archive from committed HEAD, without closed work records and session notes; a snapshot is a frozen revision, not a live worktree.

A new chat does not see this file unless it retrieves it. Load `AGENTS.md` and this adapter from the active branch, then follow planning, before any handoff. If current files are unavailable, say so and ask for a snapshot or repository access.

Cold-start prompt: "Planning: load AGENTS.md, .agents/project/PROJECT.md and CHATGPT.md from the active branch, then follow .agents/references/planning.md before any implementation handoff."

## Delivering a product design

The owner often works out a large feature here and hands it to an agent with write access, which takes it through [feature requests](.agents/references/feature-requests.md) as a proposal. Deliver one Markdown file with these parts:

- **What the owner said,** in their words, apart from what you suggest. Name every earlier decision that the design changes.
- **What people get,** and what is not part of it.
- **The design,** with the alternatives and why they lost, and what is lost or cannot be undone.
- **The requirements it changes,** by their IDs, and the revision that you read.
- **What is open:** questions for the owner, and what you could not check.

Suggest increments, but no finished issues: the tech lead breaks the work down against the current code.

## Delivering repository edits

Deliver a repository edit as one downloadable, self-contained `.py` helper built from the [handoff engine](.agents/project/PROJECT.md#commands). Its payload contract is in [the same place](.agents/project/PROJECT.md#commands).

- **Never deliver `.js`, `.mjs` or `.cjs`,** because the owner's browser blocks them.
- **Never deliver `.sh` for content edits,** because exact text replacement inside shell is fragile to quote and escape.
- **Deliver a raw `.patch` only when the owner asks.**

The engine handles ordinary UTF-8 additions and exact anchor edits. Removals, moves and binaries need a small guarded specialized helper, with the reason stated.

**Parallel commits are normal.** `main` moves constantly. A newer HEAD, unrelated commits, or other edits elsewhere in the same file are never a reason to refuse.

How the engine applies an edit:

- Edits are exact `[old, new]` anchors, matched against the file as it is now.
- Publishing fetches the current remote tip, applies the same anchors and pushes on top. No hash pinning is needed; `base` is informational only.
- An anchor that is already applied, or an identical addition, is a no-op, so rerunning is safe.

Stop only for a real problem:

- an anchor that is missing or occurs more than once;
- a new file that already exists with different content;
- uncommitted or staged content in an owned path that is not this handoff's result;
- a changed file listed in `dependencies`.

Use `dependencies` (path → blob SHA) only when the edit would become wrong if an untouched file changed, such as a SHA-bound verdict or a quoted contract. Normally it is empty.

**Anchor hygiene.** Most failed validations come from poor anchors.

- **Copy `old` verbatim** from the current file.
- **Make each anchor unique, small and local.** Include enough context to be unique, and keep it to a sentence or a paragraph, not a section. Prefer several small anchors to one large one.
- **Avoid busy text.** Do not anchor on text that parallel work is likely to touch, such as status tables or shared progress lines, unless that text is the subject of the edit.
- **Remove obsolete text with replacement anchors.** Never append a correction. Anchor safety is no excuse for leaving a contradictory specification or adding a companion file. If a real overlap prevents a safe edit, re-read and reconcile the affected file.

The commit message must pass the [message check](.agents/project/PROJECT.md#commands) ([commit policy](.agents/rules/git-commits.md)). Show the full message in the response; the helper also prints it before publishing.

**Two commands, both run from the primary checkout.** The payload's `branch` is an issue branch that has a worktree, never `main`: GitHub refuses a push to `main`, and the published branch reaches it through a [pull request the owner merges](.agents/rules/git-lifecycle.md#pull-request-to-main).

- **The helper finds the branch itself.** It locates the single existing checkout of the target branch through `git worktree list`, so the owner never runs `cd`, switches branch or fills placeholders. It refuses if the branch is not checked out exactly once.
- **Use a unique filename per delivery,** for example `fsx-e1-candidate-2026-12-05a.py`. If a file of the same name is already in Downloads, the browser renames the new one and the command finds the old one.
- **Command 1 checks and applies,** then shows status. It does not commit.
- **Command 2 publishes:**
  - it builds the commit on the current remote tip;
  - it pushes without force, and retries if the remote moves during the push;
  - it then fast-forwards the local branch when it safely can;
  - otherwise it leaves the applied edits in place and says to run `git pull --ff-only` later.
- **Both commands take the per-branch merge lock** from the [Git lifecycle](.agents/rules/git-lifecycle.md#issue-branch-procedure).
- **Never use** `git add -A`, force-push, reset, stash or rebase. Unrelated dirty or staged files are left alone.
- **The owner decides when to run command 2.**

```bash
bash -c 'shopt -s nullglob; p=(/mnt/c/Users/*/Downloads/"$1"); (( ${#p[@]} == 1 )) || { echo "Expected exactly one $1 in Windows Downloads" >&2; exit 1; }; python3 "${p[0]}" --apply' bash actual-helper-filename.py
```

```bash
bash -c 'shopt -s nullglob; p=(/mnt/c/Users/*/Downloads/"$1"); (( ${#p[@]} == 1 )) || { echo "Expected exactly one $1 in Windows Downloads" >&2; exit 1; }; python3 "${p[0]}" --publish' bash actual-helper-filename.py
```

Substitute the real filename in both commands.

- Assume no Windows interop: no `powershell.exe` and no `wslpath`.
- Any helper must resolve the attached branch from `git worktree list --porcelain -z` inside the command, and refuse if the result is missing or ambiguous.
- For delivery mechanics, follow the version of this section on `main`, even when the work itself is on another branch.

Report what was actually validated. A generated helper is not evidence that the checkout changed, was committed or was accepted. This transport does not change design review, approval, selection or verification. Do not hand routine translation of decided edits to a paid implementation agent.
