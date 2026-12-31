# Commit messages

**Owns:** the commit message format, for every new commit by a person or an agent, including writes through the GitHub API. **Does not own:** branches, merges and closure ([Git lifecycle](git-lifecycle.md)), the description that explains a change and its proof ([pull requests](pull-requests.md#the-description)), or what a change must prove ([verification](verification.md)).

It is [Conventional Commits](https://www.conventionalcommits.org/). The owner merges a pull request with a merge commit, whose subject is the pull request's title and whose body is its description. So the pull request holds the reasons and the evidence, and the commits of a branch are working steps that stay in the history. `git log --first-parent main` shows one line for each pull request. Never rewrite published history to apply this rule.

## Format

```text
fix(story-play): show new options without another click
```

**Subject: `type(scope): achieved outcome`,** at most 100 characters, with no trailing period.

- The scope names a real system or subsystem (`web`, `worker`, `api/auth`, `repo`) or a real issue ID (`STORY03`, `STORY03/control`).
- State the achieved effect with an active verb and an object, preferably with its effect or failure mode. Never "work on", "update", "misc changes" or an intended future.
- If the outcome cannot be summarized coherently, split the commit.

**Body: optional,** after a blank line. Write one when the diff does not show why, in plain sentences. A check that it names is one that ran, with the result that was seen. `Refs: #<issue>` is optional; never invent tracking codes.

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

## Enforcement and its limits

1. Check a proposed message with `node scripts/repo-tools/check-commit-message.ts <message-file>`.
2. `pnpm repo:hooks:install` sets the local `core.hooksPath=.githooks`.
   - This installs three hooks: `commit-msg` checks the message, `pre-commit` the staged files and `pre-push` the [quick checks](../../docs/system/engineering-environment.md#what-runs-locally).
   - `pnpm install` runs it too, except in CI. It replaces a custom hooks path.
   - Each clone installs its own hooks.
3. **The hooks are local, not server-side enforcement.** `--no-verify` and direct GitHub API writes bypass them. A client that commits through an API must check the message's shape and truthfulness itself. Remote rejection would need a server rule or a required status check, and neither is configured.
4. **Older commits are unaffected.** The check never rejects a branch because an ancestor commit predates it.
