# Commit messages

**Owns:** the commit message format and its evidence trailers, for every new commit by a person or an agent, including writes through the GitHub API. **Does not own:** branches, merges and closure ([Git lifecycle](git-lifecycle.md)), or what a change must prove ([verification](verification.md)).

It builds on [Conventional Commits](https://www.conventionalcommits.org/) and adds evidence trailers, so the history works as an index of what was done, why, and what was proved. Never rewrite published history to apply it.

## Format

```text
fix(STORY03/control): publish saved results through story play

Why: Direct SQL adoption in the control worker bypassed publication authority.
Evidence: focused publish/replay checks PASS; browser NOT RUN (no kind cluster).
Remaining: TURN03 cold browser verification is still open.
Refs: STORY03 T07
```

**Subject: `type(scope): achieved outcome`,** at most 100 characters, with no trailing period.

- The scope names a real system or subsystem (`web`, `worker`, `api/auth`, `repo`) or a real issue ID (`STORY03`, `STORY03/control`).
- State the achieved effect with an active verb and an object, preferably with its effect or failure mode. Never "work on", "update", "misc changes" or an intended future.
- If the outcome cannot be summarized coherently, split the commit.

**`Why:` (required),** after a blank line. Give the concrete reason, not a restatement of the subject. A future reviewer should understand the problem without opening the diff.

**`Evidence:` (required).**

- Name the check and the outcome actually observed, or write `NOT RUN (reason)`. For documentation and rules, say what was reviewed.
- Existing tests, earlier reported successes and copied verification records are not evidence that this change was verified.
- Never fabricate a PASS to satisfy the hook. The hook checks syntax, not truth.

**`Remaining:` (when material).** Name unproved integration, failure cases, partial completion or known blockers.

**`Refs:` (optional).** Name a real issue, subtask or decision. Never invent tracking codes.

**Types:**

| Type       | Use for                                             |
| ---------- | --------------------------------------------------- |
| `feat`     | Observable new behavior                             |
| `fix`      | A bug                                               |
| `refactor` | Behavior-preserving structure                       |
| `perf`     | Measured performance                                |
| `test`     | Tests and fixtures                                  |
| `docs`     | Specifications, design proposals, indexes and links |
| `policy`   | Agent and process rules                             |
| `build`    | Dependencies and toolchain                          |
| `ci`       | Automation                                          |
| `infra`    | Deployment                                          |
| `lab`      | Controlled experiments and instrumentation          |
| `chore`    | Maintenance                                         |
| `revert`   | Undo                                                |

Choose the type by effect and name the component in the scope. There is no fixed list of scopes.

**Git compatibility.** Keep `Co-authored-by`, `Signed-off-by` and `BREAKING CHANGE` trailers. Git's own merge (`Merge ...`), revert (`Revert "..."`) and autosquash (`fixup!`, `squash!`, `amend!`, `reword!`) messages are exempt.

## Examples

```text
test(HK03): isolate activity families from shared worker state

Why: The combined suite had mixed unrelated worker and task-queue failures.
Evidence: isolated families 44/44 twice on disposable SQL; shared suite NOT RUN.
Refs: HK03
```

```text
docs(repo): clarify how to install the commit-message hook

Why: Commit formats varied between agents and omitted failure boundaries.
Evidence: sampled history reviewed; local hook acceptance and rejection tested.
```

## Enforcement and its limits

1. Check a proposed message with `node scripts/repo-tools/check-commit-message.ts <message-file>`.
2. `pnpm repo:hooks:install` sets the local `core.hooksPath=.githooks`.
   - This installs three hooks: `commit-msg` checks the message, `pre-commit` the staged files and `pre-push` the [local admission checks](../../docs/system/engineering-environment.md#what-runs-locally).
   - `pnpm install` runs it too, except in CI. It replaces a custom hooks path.
   - Each clone installs its own hooks.
3. **The hooks are local, not server-side enforcement.** `--no-verify` and direct GitHub API writes bypass them. A client that commits through an API must check the message's shape and truthfulness itself. Remote rejection would need a server rule or a required status check, and neither is configured.
4. **Older commits are unaffected.** The check never rejects a branch because an ancestor commit predates it.

**Final test.**

- From the subject and `Why:`, can a reader tell what was done and why?
- From `Evidence:` and `Remaining:`, do they know what was proved and what was not?

A short honest message beats an elaborate fabricated one.
