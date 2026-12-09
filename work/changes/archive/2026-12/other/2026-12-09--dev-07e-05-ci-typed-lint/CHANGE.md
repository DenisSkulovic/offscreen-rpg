# DEV-07E-05 | CI enforcement of qualified production typed lint

**State: Done at source scope (2026-12-09).** ChatGPT **ACCEPT** of accepted published candidate `9160adcb8a44e673bb3308ea37dec20c571a9359` on `change/DEV-07E-05-ci-typed-lint`; L01 closure correction reconciles custody identities and evidence paths. Compact direct Change. Seven-line `.github/workflows/code.yml` modification accepted unchanged.

## Authority

Owner commission 2026-12-09 (Cursor). DEV-07E-03 and DEV-07E-04 are accepted and integrated on `main`.

## Custody

| Item                         | Value                                                                                                                                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Review-time `origin/main`    | `6d38405efd9447bedf4185ab4e7f7f0fdc5bb966`                                                                                                                               |
| CI exercise commit           | `31d06587c3e79ae43e6e7911c78d3de94b8fd450` (executable workflow; [Code checks run 48329899856](https://github.com/DenisSkulovic/offscreen-rpg/actions/runs/48329899856)) |
| Accepted published candidate | `9160adcb8a44e673bb3308ea37dec20c571a9359` (CI exercise plus Change documentation and tracked evidence only; `.github/workflows/code.yml` identical to CI exercise)      |
| Branch                       | `change/DEV-07E-05-ci-typed-lint`                                                                                                                                        |
| Worktree                     | `/home/dskul/projects/offscreen-rpg-dev-07e-05`                                                                                                                          |
| Integration target           | `main` (squash join)                                                                                                                                                     |
| Joined `main`                | `32966babfff77415872a905f61e476297de86e84` (squash)                                                                                                                      |
| Primary checkout             | `/home/dskul/projects/offscreen-rpg` on `change/story-play-dual-execution-mode`; not switched                                                                            |

## Scope

Wire the existing native `pnpm lint:typed` command into GitHub Actions job `code` in `.github/workflows/code.yml`, after a scoped Turbo build that establishes `projectService` declaration outputs for the five backend scopes.

**In scope**

- Two new steps in `jobs.code.steps` only (prerequisite build + typed lint).
- Reconcile [AGENT-RESILIENT-ENGINEERING.md](../../../../designs/open/monorepo-engineering/AGENT-RESILIENT-ENGINEERING.md) CI/outstanding wording.

**Out of scope**

- New lint runners, Turbo tasks, package scripts, workflow jobs or dependencies.
- Production source repairs, frontend typed lint, test coverage, strict/stylistic presets, branch protection, unrelated CI remediation.
- Changes to triggers, concurrency, permissions, action versions or other jobs.

### Workflow behavior (exact)

1. After **Check formatting**, **Build typed lint prerequisites** (`id: typed_lint_build`) runs when dependencies succeeded:

   `pnpm turbo run build --filter=@offscreen/api... --filter=@offscreen/worker... --filter=@offscreen/models... --filter=@offscreen/usage... --filter=@offscreen/story-play...`

2. **Lint web** keeps `if: ${{ !cancelled() && steps.dependencies.outcome == 'success' }}` (independent of prerequisite build failure).

3. After **Lint web**, **Lint typed production** runs when `typed_lint_build` succeeded: `pnpm lint:typed`.

4. Full **Build**, **Dependency rules**, modulo-256 depcruise gate and all other steps unchanged.

## Changed paths

| Path                                                                       | Change                                                     |
| -------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `.github/workflows/code.yml`                                               | Prerequisite scoped build + `pnpm lint:typed` step         |
| `work/designs/open/monorepo-engineering/AGENT-RESILIENT-ENGINEERING.md`    | DEV-07E-05 acceptance, CI execution receipts, continuation |
| `work/changes/archive/2026-12/other/2026-12-09--dev-07e-05-ci-typed-lint/` | This packet and local proof evidence                       |

## Local proof

**YAML (historical qualification only):** `node validate-code-yml.mjs` in this archive folder parsed `.github/workflows/code.yml` via the root `yaml` dependency during implementation; retained as evidence, not a maintained verification framework.

**Scoped build (exit 0):** same Turbo filter line as CI; 19 tasks, ~14 s (executor-reported; not committed as a log file).

**Prerequisite graph:** `pnpm turbo run build --dry-run=json` with the same filters — 20 packages / 20 build tasks ([evidence/turbo-build-dry-run.json](./evidence/turbo-build-dry-run.json)).

| Command           | Exit | Evidence                                                                                   |
| ----------------- | ---: | ------------------------------------------------------------------------------------------ |
| `pnpm lint:web`   |    0 | executor-reported success                                                                  |
| `pnpm lint:typed` |    0 | executor-reported success; raw JSON [evidence/lint-typed.json](./evidence/lint-typed.json) |

**Scoped ESLint JSON** (`pnpm exec eslint` with `lint:typed` globs, `-f json` → `evidence/lint-typed.json`):

| Metric                      |         Value |
| --------------------------- | ------------: |
| Production files            |           245 |
| Errors                      |             0 |
| Warnings                    |             0 |
| Parser fatals               |             0 |
| `suppressedMessages`        | 5 (unchanged) |
| Five selected-rule findings |             0 |

**Prettier:** `.github/workflows/code.yml`, `AGENT-RESILIENT-ENGINEERING.md`, this `CHANGE.md`.

## Remote CI qualification

Applicable to the CI exercise commit `31d06587c3` (workflow bytes unchanged on the accepted candidate). Documentation-only commits after the exercise do not invalidate these step outcomes.

| Item       | Value                                                                                                                         |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Workflow   | [Code checks run 48329899856](https://github.com/DenisSkulovic/offscreen-rpg/actions/runs/48329899856) (push of `31d06587c3`) |
| Job `code` | [148395160788](https://github.com/DenisSkulovic/offscreen-rpg/actions/runs/48329899856/job/148395160788)                      |

**Job `code` — new steps:**

| Step                           | Outcome                                                |
| ------------------------------ | ------------------------------------------------------ |
| Build typed lint prerequisites | **success** (ran despite **Check formatting** failure) |
| Lint web                       | **success**                                            |
| Lint typed production          | **success**                                            |

**Full `code` job (run 48329899856):** formatting **failure**; prerequisite build **success**; lint web **success**; lint typed production **success**; typecheck **success**; unit tests **failure**; full build **success**; dependency rules and depcruise gate **success**; Storybook build **success**. Job conclusion **failure**.

**Unrelated failures (not DEV-07E-05 scope):** `database` job `pnpm test:db` **failure**; `infrastructure` job **failure**; overall workflow **failure**. Do not claim full CI success.

**Merge protection:** remote step execution is evidence only; this Change does not configure required checks, rulesets or branch protection.

## Acceptance

ChatGPT independent review ACCEPT of `9160adcb8`; Critical **0**, High **0**, Medium **0**, Low **1** (evidence bookkeeping). Owner-authorized integration and closure without further independent review.
