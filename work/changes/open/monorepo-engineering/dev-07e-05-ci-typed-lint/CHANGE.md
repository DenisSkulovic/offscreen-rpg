# DEV-07E-05 | CI enforcement of qualified production typed lint

**State: IMPLEMENTED — ACCEPTANCE PENDING.** Compact direct Change. No Design, packet-readiness review or task DAG. Stop before `main` join for focused independent review.

## Authority

Owner commission 2026-12-09 (Cursor). Planner-inspected baseline `6d38405efd9447bedf4185ab4e7f7f0fdc5bb966` (`origin/main` at worktree creation). DEV-07E-03 and DEV-07E-04 are accepted and integrated on `main`.

## Baseline and custody

| Item               | Value                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------- |
| Baseline           | `6d38405efd9447bedf4185ab4e7f7f0fdc5bb966`                                                    |
| Candidate          | `5c3ec13e7b93758bf0b77a089f21488a4835bff1`                                                    |
| CI exercise commit | `31d06587c3e79ae43e6e7911c78d3de94b8fd450` (workflow change; run 48329899856)                 |
| Branch             | `change/DEV-07E-05-ci-typed-lint`                                                             |
| Worktree           | `/home/dskul/projects/offscreen-rpg-dev-07e-05`                                               |
| Integration target | `main` (not joined; review pending)                                                           |
| Primary checkout   | `/home/dskul/projects/offscreen-rpg` on `change/story-play-dual-execution-mode`; not switched |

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

| Path                                                                    | Change                                                 |
| ----------------------------------------------------------------------- | ------------------------------------------------------ |
| `.github/workflows/code.yml`                                            | Prerequisite scoped build + `pnpm lint:typed` step     |
| `work/designs/open/monorepo-engineering/AGENT-RESILIENT-ENGINEERING.md` | Post–DEV-07E-04 lint status; CI pointer to this Change |
| `work/changes/open/monorepo-engineering/dev-07e-05-ci-typed-lint/`      | This packet and local proof evidence                   |

## Local proof

**YAML:** `node work/changes/open/monorepo-engineering/dev-07e-05-ci-typed-lint/validate-code-yml.mjs` — parse via root `yaml` dependency; order, `if` expressions and commands match assignment.

**Scoped build (exit 0):** same Turbo filter line as CI; 19 tasks, ~14 s (see `evidence/scoped-build.log`).

**Prerequisite graph:** `pnpm turbo run build --dry-run=json` with the same filters — 20 packages / 20 build tasks (`evidence/turbo-build-dry-run.json`).

| Command           | Exit | Notes                     |
| ----------------- | ---: | ------------------------- |
| `pnpm lint:web`   |    0 | `evidence/lint-web.log`   |
| `pnpm lint:typed` |    0 | `evidence/lint-typed.log` |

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

| Item                                     | Value                                                                                                                      |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Published candidate SHA                  | `31d06587c3e79ae43e6e7911c78d3de94b8fd450`                                                                                 |
| `origin/change/DEV-07E-05-ci-typed-lint` | matches candidate SHA                                                                                                      |
| Workflow                                 | [Code checks run 48329899856](https://github.com/DenisSkulovic/offscreen-rpg/actions/runs/48329899856) (push of candidate) |

**Job `code` — new steps (run 48329899856, inspected while job continued):**

| Step                           | Outcome                                                |
| ------------------------------ | ------------------------------------------------------ |
| Build typed lint prerequisites | **success** (ran despite **Check formatting** failure) |
| Lint web                       | **success**                                            |
| Lint typed production          | **success**                                            |

**Full `code` job step outcomes (run 48329899856):** formatting **failure**; prerequisite build **success**; lint web **success**; **lint typed production success**; typecheck **success**; unit tests **failure**; full build **success**; dependency rules and depcruise gate **success**; Storybook build **success**. Job conclusion **failure**.

**Unrelated failures (not DEV-07E-05 scope):** `database` job `pnpm test:db` **failure**; `infrastructure` job **failure**; workflow conclusion **failure**.

## Acceptance

No owner join or architectural acceptance claimed. Repository qualification on GitHub is evidence for review only; unrelated job failures do not waive this Change’s scope.
