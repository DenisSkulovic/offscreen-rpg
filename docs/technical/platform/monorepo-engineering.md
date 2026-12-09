# Monorepo engineering and code quality

What the repository's engineering system must guarantee to the people and agents who build in it. It covers workspace and dependency management, compilation and task execution, static and semantic checks, architecture enforcement, structural quality, dead-code detection, quality admission and the root developer commands.

This page owns the requirements, not the rules or mechanisms that satisfy them. Each linked owner keeps its own content:

| Concern | Owner |
| --- | --- |
| How code is written, the structure gate and the list of quality controls | [Code quality](../../../.agents/rules/code-quality.md) |
| Where code lives and which dependency directions are allowed | [Architecture boundaries](../../../.agents/rules/architecture-boundaries.md) |
| What proof a change needs and what PASS means | [Verification](../../../.agents/rules/verification.md) |
| Branches, worktrees, the join lock and how joins enforce the gate | [Git lifecycle](../../../.agents/rules/git-lifecycle.md) |
| Who decides, commissions and live or paid operations | [Work authority](../../../.agents/rules/work-authority.md) |
| Release images and deployment order | [Deployment and compatibility](deployment-and-compatibility.md) |
| Local services and the development stack | [Developer environments](developer-environments.md) |
| Selected tool direction and everyday commands | [Engineering tour](../../../ENGINEERING.md#selected-monorepo-engineering-direction) |

Player behavior, domain correctness, infrastructure operation and agent role governance are out of scope here.

## Purpose

Let a small team and its coding agents change any part of the workspace concurrently. Every result must build reproducibly, be checked by the agreed quality controls and stay readable by an engineer new to the code. Those controls must not be able to weaken themselves.

## Required behavior

**Human-ownable engineering.** The engineering system itself (configuration, scripts, task graph, CI) passes the same [tired-engineer test](../../../.agents/rules/code-quality.md#the-tired-engineer-test-owner-direction-2026-12-08) as product code. It uses conventional tools in their conventional shape, so an engineer can find a check, run it and understand a failure without project-specific knowledge.

**Native tools before custom machinery.** Each job has one maintained tool:

- pnpm workspaces own dependencies;
- Turborepo owns task ordering, caching and affected selection;
- TypeScript owns type checking;
- ESLint owns per-file rules;
- dependency-cruiser owns the import-graph rules;
- Knip owns unused code;
- Prettier owns formatting.

A repository script exists only when no maintained dependency or native feature can do the job, and its reason is stated. No second task orchestrator, graph checker or enforcement framework duplicates one of these tools. The owner chose a tool that does somewhat less over custom code ([repository tooling](../../../scripts/repo-tools/README.md)).

**Declared, reproducible dependencies.** Each workspace declares every package it imports, in the package that imports it. Third-party versions are exact. Shared identical pins may use the pnpm catalog. One lockfile resolves the whole workspace, and installs in CI and release use it frozen. A release's pruned install, including the API's production-only install, resolves the same dependencies as the full workspace ([dependency rule](../../../.agents/rules/code-quality.md#dependencies)). The Node and pnpm versions are pinned, and installs refuse an unsupported Node version.

**Correct tasks and outputs.**

- A task runs after the tasks whose outputs it consumes.
- A fresh run of any task, without the scheduler, produces exactly the outputs and the test set of the current source.
- A cached result restored for any real consumer is indistinguishable from a fresh run. A task whose cache correctness is unproven is not cached.
- Two tasks never write the same output concurrently. A test task does not rewrite a build output.
- Generated output is current when it is consumed.
- Tasks with live or write effects are never cached: development servers, database integration, migrations and operations.

**Strict typing and semantic checks.** Every TypeScript workspace compiles under the shared strict baseline. The flags that [code quality](../../../.agents/rules/code-quality.md#typescript-conventions) names as a correctness boundary are never weakened. Backend production source is also checked by type-aware rules for promise handling, exhaustiveness, thrown values and unsafe assertions. Browser and React source is checked by the React, hooks, Next and TanStack Query rules.

**Objective conventions.** Rules that a tool can decide (formatting, import style, braces, unused code, the structural limits) are enforced by the tool, not left to review. Rules that need judgment stay in [code quality](../../../.agents/rules/code-quality.md) and review.

**Architecture boundaries are enforced mechanically where a tool can decide them.** The checks cover:

- package `exports` and restricted subpaths;
- nothing importing an app, and runtime never importing tools;
- browser and server isolation, and safe `./schemas` entrypoints;
- web peer isolation;
- the database package as a leaf;
- framework-free domain packages;
- deterministic workflow import graphs;
- no workspace dependency cycle;
- no import of an undeclared workspace or third-party package.

[Architecture boundaries](../../../.agents/rules/architecture-boundaries.md) owns what those laws are. Anything a tool cannot see is review's job, and the gap is written down.

**No new structural debt; inherited debt only shrinks.** New production source may not add a structural violation, and a file may not gain violations of a rule. Inherited violations are recorded per file and rule, may only be removed, and cannot be hidden by inline disables. A package with no unused production exports stays that way. Unused-code findings elsewhere are leads, never automatic permission to delete ([code quality](../../../.agents/rules/code-quality.md#structure-gate)).

**Quality admission.** Before a candidate joins its target, its quality is judged by the target's own controls. That judgment cannot be changed by the candidate ([Git lifecycle](../../../.agents/rules/git-lifecycle.md#structure-gate-at-the-join)). CI reports the code checks for every code change and the structure gate for every push and pull request. One failing check does not hide the results of independent checks in the same run.

**Truthful, correctly scoped verification.** A check reports PASS only when it ran and succeeded on the stated revision. Affected selection is a local optimization: an empty or incomplete plan is never acceptance evidence. When selection cannot establish the scope, the full commands run ([engineering tour](../../../ENGINEERING.md#local-commands-and-developer-checks)). Mandatory CI checks do not depend on affected selection. A check's report states what it does not cover.

**Concurrent construction and serialized integration.** Every check and task runs correctly from any linked worktree, against a named target revision. It does not read or change another worktree's state; shared content-addressed stores are allowed. Integration into a target happens one candidate at a time under the join lock ([Git lifecycle](../../../.agents/rules/git-lifecycle.md#concurrent-joins-and-revision-recovery)).

**Discoverable developer commands.** Root `package.json` scripts are the entry point for every check a contributor is expected to run: build, typecheck, test, lint, dependency rules, formatting, documentation checks and the structure gate. Each script has a plain name and one stable meaning. It runs the same way locally and in CI, and states its prerequisite (for example `lint:deps` needs a prior build). Operator and development-stack commands keep their own owners.

**Coverage keeps up with the workspace.** A new workspace is covered by every check that applies to its kind, as part of the Change that creates it. Checks that select workspaces by path convention cover it automatically. Where a check lists workspaces by name, adding the workspace to that list is part of the same Change.

> **Wiki: Needs clarification.** Whether coverage of enumerated checks must be asserted mechanically or only checked in review. See [current gaps](#current-realization-and-gaps).

## Invariants

- **Controls cannot weaken themselves.** A product Change never changes a quality control and never adds or raises a suppression ([AGENTS.md](../../../AGENTS.md#before-you-change-code-every-role)). Quality controls include the gate, thresholds, lint and dependency rules, typed-lint scope, compiler strictness and CI checks. Only a commissioned tooling Change changes them, bound to its reviewed revision. The structure gate refuses such a change mechanically for its own controls, listed in [code quality](../../../.agents/rules/code-quality.md#structure-gate); the remaining controls are protected by review and commission. This protects the tools from silent change; it is not a supply-chain guarantee.
- **Ordinary lint never inherits structural debt.** The structure gate's inherited-debt baseline and ordinary lint suppressions are separate. Ordinary lint runs with no suppressions.
- **Automated checks are provider-free.** No build, test, lint or CI check calls a paid provider, needs a production or personal credential, or changes live infrastructure ([verification](../../../.agents/rules/verification.md#evidence-receipt)). Database integration uses only a disposable PostgreSQL, under separate authorization.
- **A cached result never differs from a fresh run** for any consumer, and a task never reads an output another task is writing.
- **An empty affected plan is never evidence** that a change is safe.
- **One owner per fact.** Each threshold, rule and list of covered workspaces has one configuration owner. Several tools may enforce the same law only when each serves a distinct purpose: ESLint gives direct-import feedback in the editor, and dependency-cruiser checks the resolved graph.

## Bounds

No quantitative limit or objective is set for check latency, CI duration or local resource use. Checks are expected to be proportionate: heavy repository-wide runs belong at qualification boundaries, not after each edit ([verification](../../../.agents/rules/verification.md#commands-and-environment)). CI cancels superseded pull-request runs.

Selected policy values, owned where linked and changed only through those owners:

- **Policy:** the structure gate limits complexity to 10, nesting depth to 3, a module to 300 lines, a function to 60 substantive lines and parameters to 4 ([code quality](../../../.agents/rules/code-quality.md#structure-gate)).
- **Policy:** Node `>=24.19.0 <25` (`.node-version` pins the exact version), pnpm `11.19.0`, exact dependency versions.

## Best effort

- **Affected selection and the local task cache** speed up local work. A wrong or empty plan never replaces the full commands.
- **The size-change report and Knip findings in packages not on the enforced list** show how existing violations grew in touched files. They do not block.
- **The pre-push hook and the CI structure workflow** warn before the join. Both can be bypassed; only the locked join enforces.
- **The commit-message hook** checks commit text locally and is not a server-side boundary.

## Not required

- **Remote caching, a second task orchestrator or a custom dependency graph.** These are not used.
- **Test suites for repository tooling** (owner direction, 2026-12-08), with one exception: a Change to the structure gate or its controls also runs its control-authority witness.
- **Absolute bypass prevention.** Main has no branch protection; adding it is an owner decision.
- **Proving the transitive browser bundle or workflow isolation through lint or graph rules.** That proof belongs to the Next production build, the Temporal workflow bundler and replay, under their owners.
- **Code-review judgment.** Duplicated state, speculative abstractions and change amplification are judged in [review](../../../.agents/rules/review-policy.md), not by tools.

## Current realization and gaps

Inspected at `main` `19de59dea`, 2026-12-09. Configuration files and scripts hold the details; this table records what is enforced and where.

| Concern | Mechanism | Enforcement today (a failing CI step fails its job; main has no branch protection) |
| --- | --- | --- |
| Workspaces, versions | `pnpm-workspace.yaml` (catalog), `.npmrc` `save-exact` and `engine-strict`, `packageManager`, `engines` | Frozen install in every CI job |
| Tasks and cache | `turbo.json`: `^build` ordering, declared outputs, uncached Web build and serve tasks, toolchain `globalDependencies` | CI runs full `build`, `typecheck`, `test` |
| Compiler | `@offscreen/config` `typescript/{base,node,web}.json` | `typecheck` in CI |
| Formatting | Prettier | `format:check` in CI |
| Ordinary lint | `eslint.config.mjs`, all rules `error`, `--max-warnings 0` | `pnpm lint` is not in CI and does not pass yet (84 errors, 5 warnings at `73457cbe2`; [DEV-07C-5](../../../work/changes/open/monorepo-engineering/dev-07c-5-eslint-standard-remaining/CHANGE.md)) |
| Web lint | `lint:web`: `apps/web`, `packages/web/**`, `src/schemas` roots | Blocking step in CI |
| Typed lint | `lint:typed` with the `offscreen/backend-type-aware` block: 19 backend production scopes listed by name | Blocking step in CI |
| Dependency rules | `.dependency-cruiser.cjs` via `lint:deps` after `build`, plus a JSON error-count step (the exit code wraps at 256) | Blocking steps in CI. `warn` only: non-workspace `no-unresolvable`, `no-cross-package-relative`, `no-cycle`, `schemas-pure`, each with a named owner |
| Structure | `eslint.quality.config.mjs`, seven rules, `noInlineConfig`; baseline `eslint-suppressions.json` (195 files, 605 suppressed violations) | `check:structure` at the locked join (enforcing), pre-push and CI (detection) |
| Unused code | Knip `--production --include-entry-exports` | Blocking for `foundation/config`, `web/admin`, `web/authn` only; reported for touched files elsewhere; `pnpm knip` is manual |
| Credentials | CI jobs: `contents: read`, `persist-credentials: false`; no secrets in code checks; DB integration uses a throwaway service container | Every CI job |
| Cycles, undeclared imports | dependency-cruiser `no-unresolvable` (workspace) and `no-undeclared` (`error`); Turborepo refuses a cyclic workspace graph | As above |

Known gaps against the requirements:

1. **Ordinary lint is not admitted.** Whole-repository `pnpm lint` fails and no CI step runs it. The DEV-07 lint campaign owns the correction.
2. **Typed-lint coverage is a hand-written list.** A new backend workspace is not type-lint checked until it is added to both `lint:typed` and the ESLint block. `lint:typed` is a protected control, so the addition needs a tooling Change. `lint:deps` lists its `tools/*` roots by name in the same way. Nothing checks either list since the dependency-rule coverage assertion was deleted with the tooling cut `7516bab4a`.
3. **A workspace devDependency imported by production source is not detected.** pnpm still resolves it, and dependency-cruiser cannot classify it. Review covers it ([architecture boundaries](../../../.agents/rules/architecture-boundaries.md#the-prime-laws), law 2).
4. **Dependency and web-lint rules have no maintained negative fixtures.** The fixtures were deleted in `7516bab4a`.
5. **Mechanical control protection is narrower than the policy.** The gate refuses changes to its own controls only. It does not refuse changes to `eslint.config.mjs`, `.dependency-cruiser.cjs`, the `lint:deps` script, `code.yml`, `turbo.json` or the shared TypeScript configuration; review and commission protect those.
6. **CI is red on baseline failures and qualification is outstanding.** The [MONO-D01 construction register](../../../work/changes/open/monorepo-engineering/README.md) records the failing steps and the outstanding joint acceptance.

> **Wiki: Needs clarification.** Gaps 2, 4 and 5 are owner decisions about how much enforcement to make mechanical. The options and recommendations are in the [requirements Change](../../../work/changes/open/monorepo-engineering/monorepo-engineering-requirements/CHANGE.md#owner-decisions).
