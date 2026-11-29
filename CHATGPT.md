# ChatGPT | client adapter

Start with [AGENTS.md](AGENTS.md), then the relevant shared owner sections for roles, severity, investigation depth, safety and lifecycle. This adapter does not make ChatGPT the exclusive designer, planner or reviewer. Another capable client may hold those roles. Portable planner procedure lives in the [planner investigation standard](.agents/references/planner-investigation-standard.md), including [continuous development flow](.agents/references/planner-investigation-standard.md#continuous-development-flow) and the [artifact handoff](.agents/references/planner-investigation-standard.md#artifact-handoff). Implementation launches use [implementation handoff](.agents/skills/implementation-handoff/SKILL.md). Prepare client-neutral packets and launch prompts unless the owner selects a client. Do not assume Cursor, Claude Code or a particular model is the default executor. If the owner selects one, adapt only invocation, model routing and native tool mechanics; retain the same accepted Change and checks. This file does not duplicate that procedure.

## Continuous development flow

Normative batch completion is the [planner continuous-development flow](.agents/references/planner-investigation-standard.md#continuous-development-flow). This heading remains so older links resolve.

## Current read-only setup

The owner's ChatGPT session has read-only GitHub access. It may investigate, design and review, and it delivers complete artifacts. It does not attempt remote writes. A write-authorized local custodian persists them and verifies the imported content against the reviewed candidate. Optional frozen source packaging is `pnpm repo:snapshot:chatgpt`; see the [snapshot runbook](docs/runbooks/chatgpt-design-snapshot.md). A snapshot is a frozen revision, not a live worktree.

### Local Git patch delivery

**Download formats (owner requirement):** Do not deliver downloadable JavaScript files (`.js`, `.mjs`, `.cjs`); the owner’s browser blocks them. Prefer `.patch` for repository changes and `.sh` or `.py` for local helpers, with explicit WSL invocation. If Node.js is necessary, provide a clearly identified shell helper containing the Node source inline, or a `.patch` that creates the needed source locally. Do not ask the owner to disable browser protection. This is a delivery-format rule, not a restriction on repository JavaScript source.

For this owner's Windows browser downloads applied in WSL, assume Windows executable interoperability is unavailable. Use this Linux-native command template, substituting the actual delivered patch filename, not a placeholder in the handoff. Invoke Bash explicitly so the interactive shell need not be Bash. Do not use `powershell.exe`, `cmd.exe`, Windows environment variables, `wslpath` or inferred usernames to discover the download. The normal Windows Downloads location is `/mnt/c/Users/*/Downloads/`; if it is unavailable, redirected or ambiguous, stop and ask for the actual Linux-visible file path. Never silently select the first match.

```bash
bash -c 'shopt -s nullglob; p=(/mnt/c/Users/*/Downloads/"$1"); if (( ${#p[@]} != 1 )) || [[ ! -f ${p[0]:-} ]]; then printf "Expected exactly one patch file in Windows Downloads: %s\n" "$1" >&2; exit 1; fi; git apply --stat "${p[0]}" && git apply --check "${p[0]}" && git apply "${p[0]}" && git status --short' bash actual-patch-filename.patch
```

Use the exact literal filename as the final argument (quote it if needed). The command stops on missing, multiple or non-file matches or any failed Git check. Before application verify the repository, branch, HEAD and affected-file drift; afterward inspect `git diff` and any new untracked files. Adapt the path only when the owner confirms a different location.

Prefer a downloadable, repository-relative Git patch for coordinated design, planning, review or instruction edits when this session is read-only and the owner has a local checkout. Follow the existing [artifact handoff](.agents/references/planner-investigation-standard.md#artifact-handoff): identify the actual base branch/full SHA, affected paths, intended changes, validation performed and limitations. Use the latest accessible source or reconcile affected-file drift; include the complete scoped diff, including authorized additions, moves and removals. Validate patch applicability against the inspected base when possible and state what was actually checked.

The owner or authorized local custodian downloads the patch, checks the current branch, HEAD and dirty paths, previews and checks applicability, applies it, inspects the resulting diff, runs proportionate checks and commits under repository policy. See the [local patch round trip](docs/runbooks/chatgpt-design-snapshot.md#local-patch-round-trip). A local helper is optional. Do not force a conflicting patch, overwrite unrelated work, stage or commit unrelated edits, or claim that a generated patch has been applied or accepted. Reconcile changed affected files before generating the next patch; the committed snapshot and remote HEAD do not include uncommitted local edits.

Do not delegate routine translation of an already-decided document diff to a paid implementation agent merely because ChatGPT cannot write remotely. Use a local custodian or implementation agent when actual execution, integration or local investigation is required. This delivery mechanism does not change design review, approval, commission or proof boundaries.

A new chat does not see this file unless it retrieves it. Load `AGENTS.md` and this adapter from the active branch, then follow the planner standard, before a handoff. If current files are unavailable, say so and request a snapshot or repository access.

Cold-start prompt: “Offscreen RPG planning: load AGENTS.md and CHATGPT.md from the active branch, then follow the planner investigation standard before any implementation handoff.”
