# Monorepo engineering and code quality

What the repository's engineering system must guarantee to the people and agents who build in it. It covers workspace and dependency management, compilation and task execution, static and semantic checks, architecture enforcement, structural quality, dead-code detection, quality admission and the root developer commands.

This page owns the requirements, not the rules or mechanisms that satisfy them. Each linked owner keeps its own content:

| Concern | Owner |
| --- | --- |
| How code is written, the structure gate and the list of quality controls | [Code quality](../../../.agents/rules/code-quality.md) |
| Where code lives and which dependency directions are allowed | [Architecture boundaries](../../../.agents/rules/architecture-boundaries.md) |
| What proof a change needs and what PASS means | [Verification](../../../.agents/rules/verification.md) |
| Branches, worktrees, the join lock and how joins enforce the gate | [Git lifecycle](../../../.agents/rules/git-lifecycle.md) |
| Who decides, commissions and live or paid operations | [Work authority](../../../.agents/rules/decision-rights.md) |
| Release images and deployment order | [Deployment and compatibility](deployment-and-compatibility.md) |
| Local services and the development stack | [Developer environments](developer-environments.md) |
| Selected tool direction and everyday commands | [Engineering tour](../../../ENGINEERING.md#selected-monorepo-engineering-direction) |

Player behavior, domain correctness, infrastructure operation and agent role governance are out of scope here.

## Purpose

Let a small team and its coding agents change any part of the workspace concurrently. Every result must build reproducibly, be checked by the agreed quality controls and stay readable by an engineer new to the code. Those controls must not be able to weaken themselves.

## Required behavior

**Human-ownable engineering.** The engineering system itself (configuration, scripts, task graph, CI) passes the same [tired-engineer test](../../../.agents/rules/code-quality.md#the-tired-engineer-test) as product code. It uses conventional tools in their conventional shape, so an engineer can find a check, run it and understand a failure without project-specific knowledge.

**No unnecessary machinery.** A repository script exists only when no native feature or maintained dependency can do the job, and its reason is stated. No second task orchestrator, dependency-graph checker, coverage registry or enforcement framework duplicates a selected tool. A maintained tool that does somewhat less is preferred over custom code ([repository tooling](../../../scripts/repo-tools/README.md)). **Policy:** the selected tools (pnpm workspaces, Turborepo, TypeScript, ESLint, dependency-cruiser, Knip, Prettier) are recorded in the [engineering tour](../../../ENGINEERING.md#selected-monorepo-engineering-direction).

**Declared, reproducible dependencies.** Each workspace declares every package it imports, in the package that imports it. Third-party versions are exact. Shared identical pins may use the pnpm catalog. One lockfile resolves the whole workspace, and installs in CI and release use it frozen. A release's pruned install, including the API's production-only install, resolves the same dependencies as the full workspace ([dependency rule](../../../.agents/rules/code-quality.md#dependencies)). The Node and pnpm versions are pinned, and installs refuse an unsupported Node version.

**Tasks run correctly under their documented prerequisites.**

- The root commands (`build`, `typecheck`, `test`) run every task after the tasks whose outputs it consumes.
- A direct package command is supported when its prerequisites are documented, for example a prior build of the package or its dependencies ([verification](../../../.agents/rules/verification.md#commands-and-environment)). A command never reports a result from output that is stale for the revision it claims.
- Incremental development (incremental compilation, watch mode, the local cache) stays available.
- Qualification uses outputs built from the stated revision; `build:clean` and a fresh CI checkout give that clean state.

**Strict typing and semantic checks.** Every TypeScript workspace compiles under the shared strict baseline. The flags that [code quality](../../../.agents/rules/code-quality.md#typescript-conventions) names as a correctness boundary are never weakened. Backend production source is also checked by type-aware rules for promise handling, exhaustiveness, thrown values and unsafe assertions. Browser and React source is checked by the React, hooks, Next and TanStack Query rules.

**Conventions by tier.** [Code quality](../../../.agents/rules/code-quality.md#convention-tiers) owns the tiers. A binding (B) convention that a tool can decide reliably is enforced by that tool where the cost is proportionate; the rest of it is held by review. Selected defaults (D) and advisory patterns (A) may be checked by a tool but are not required to be blocking rules, and a tool being able to express a rule does not make the rule binding. Formatting is enforced mechanically.

**Architecture laws are enforced within their accepted scope.** [Architecture boundaries](../../../.agents/rules/architecture-boundaries.md) owns the laws and what enforces each. This subsystem must keep these checks blocking:

- package `exports` and restricted subpaths;
- nothing importing an app, and runtime never importing tools. The one accepted exception is that `tools/api-integration` may import the `@offscreen/api` `./app` and `./config` exports;
- browser and server isolation, and safe `./schemas` entrypoints;
- web peer isolation;
- the database package as a leaf;
- framework-free domain packages;
- workflow import graphs free of nondeterministic imports;
- no workspace dependency cycle;
- no import of an undeclared workspace or third-party package.

Two limits are owned by review, not tools:

- A production import of a workspace package declared only as a devDependency is not detected mechanically.
- Graph and lint rules see direct imports. They do not prove transitive browser or workflow isolation; the Next production build, the Temporal workflow bundler and replay do, under their owners.

A rule held at `warn` reports without blocking. It needs a named owner and a stated condition for moving it to `error` (recorded in `.dependency-cruiser.cjs`).

**No new structural debt; inherited debt only shrinks.** New production source may not add a structural violation, and a file may not gain violations of a rule. Inherited violations are recorded per file and rule, may only be removed, and cannot be hidden by inline disables. Every workspace has no unused production code except those that inherited it; that list only shrinks, and a workspace leaves it once clean. Unused-code findings are leads, never automatic permission to delete ([code quality](../../../.agents/rules/code-quality.md#structure-gate)).

**Quality admission.** Before a candidate joins its target, its quality is judged by the target's own controls. That judgment cannot be changed by the candidate ([Git lifecycle](../../../.agents/rules/git-lifecycle.md#structure-gate-at-merge)). CI reports the code checks for every code change and the structure gate for every push and pull request. One failing check does not hide the results of independent checks in the same run.

**Quality controls are protected against unauthorized weakening.** Quality controls are the configurations and commands that decide admission: the structure gate and its thresholds, suppressions, lint and dependency rules and their scopes, compiler strictness and the CI checks. A product issue never changes them and never adds or raises a suppression ([AGENTS.md](../../../AGENTS.md#before-you-change-code-every-role)). Only a selected tooling issue changes them, bound to its reviewed revision.

- **Mechanical protection, required:** every control that materially determines admission is refused mechanically when it changes without that authorization (owner decision D3, 2026-12-09).
- **Built (MONO-CTL-01):** the structure gate refuses unauthorized changes to the lint, dependency-rule, formatting, Turbo, toolchain and CI configuration, the shared compiler configuration, the root check scripts and the quality tools' declaration and resolution, and refuses any workspace compiler configuration below the shared strictness. The list is in [code quality](../../../.agents/rules/code-quality.md#structure-gate).
- **Review-owned limits:** a package's own test and task scripts, compiler input coverage, package-level task overrides and the transitive dependency closure.

This protects the tools from silent change; it is not a supply-chain guarantee.

**New workspaces are covered automatically.** Every applicable check covers a new workspace through path conventions and native workspace discovery (owner decision D1, 2026-12-09). Checks use globs, not hand-written lists of workspaces. Creating a package that follows the conventions needs no tooling Change and no registry entry. Where a check still lists workspaces by name, that is an implementation gap for a tooling Change to close. A product Change that creates a workspace reports the gap and does not edit the list.

**Enforcement changes carry proportionate proof.** A consequential change to an enforcement mechanism (a rule added, tightened or moved, a gate change, a coverage change) shows a positive case that passes and a negative case that is refused. That proof is recorded with the Change. A durable automated witness is kept only where a material guarantee needs repeated proof. One example is the structure gate's control-authority witness, `check-structure.test.mjs`, which runs whenever the gate or its controls change (owner decision D2, 2026-12-09).

**Truthful, correctly scoped verification.** A check reports PASS only when it ran and succeeded on the stated revision. Affected selection is a local optimization: an empty or incomplete plan is never acceptance evidence. When selection cannot establish the scope, the full commands run ([engineering tour](../../../ENGINEERING.md#local-commands-and-developer-checks)). Mandatory CI checks do not depend on affected selection. A check's report states what it does not cover.

**Concurrent construction and serialized integration.** Every check and task runs correctly from any linked worktree, against a named target revision. It does not read or change another worktree's state; shared content-addressed stores are allowed. Integration into a target happens one candidate at a time under the join lock ([Git lifecycle](../../../.agents/rules/git-lifecycle.md#parallel-work-and-recovery)).

**Discoverable developer commands.** Root `package.json` scripts are the entry point for every check a contributor is expected to run: build, typecheck, test, lint, dependency rules, formatting, documentation checks and the structure gate. Each script has a plain name and one stable meaning. It runs the same way locally and in CI, and states its prerequisite (for example `lint:deps` needs a prior build). Operator and development-stack commands keep their own owners.

## Invariants

- **Every output has one owning task.** Each task declares the outputs it writes. Two tasks never write the same output concurrently, a task never reads an output another task is writing, and a test task does not rewrite a build output.
- **A cached result is equivalent to a fresh run** for every real consumer. A task whose cache correctness is unproven is not cached. Tasks with external or live effects are never cached: development servers, database integration, migrations and operations.
- **Ordinary lint never inherits structural debt.** The structure gate's inherited-debt baseline and ordinary lint suppressions are separate. Ordinary lint runs with no suppressions.
- **Automated checks are provider-free.** No build, test, lint or CI check calls a paid provider, needs a production or personal credential, or changes live infrastructure ([verification](../../../.agents/rules/verification.md#verification-records)). Database integration uses only a disposable PostgreSQL, under separate authorization.
- **An empty affected plan is never evidence** that a change is safe.
- **One owner per fact.** Each threshold, rule and covered scope has one configuration owner. Several tools may enforce the same law only when each serves a distinct purpose: ESLint gives direct-import feedback in the editor, and dependency-cruiser checks the resolved graph.

## Bounds

No quantitative limit or objective is set for check latency, CI duration or local resource use. Checks must be proportionate: heavy repository-wide runs belong at qualification boundaries, not after each edit ([verification](../../../.agents/rules/verification.md#commands-and-environment)). Structural thresholds are policy owned by [code quality](../../../.agents/rules/code-quality.md#structure-gate) and `eslint.quality.config.mjs`. Toolchain versions are policy owned by `package.json`, `.node-version` and the lockfile.

## Best effort

- **Affected selection and the local task cache** speed up local work. A wrong or empty plan never replaces the full commands.
- **The size-change report and Knip findings in the touched files of inherited workspaces** show existing debt in touched files. They do not block.
- **The pre-push hook and the CI structure workflow** warn before the join. Both can be bypassed; only the locked join enforces.
- **The commit-message hook** checks commit text locally and is not a server-side boundary.

## Not required

- **Remote caching, a second task orchestrator or a custom dependency graph.**
- **General test suites for repository tooling.** Scripts that only support developers are fixed when they break (owner direction 2026-12-08, confirmed by D2). This does not waive the proof that enforcement changes need, or the durable witnesses that material guarantees need (see above).
- **Absolute bypass prevention.** Main has no branch protection; adding it is an owner decision.
- **Making every mechanically expressible convention a blocking rule.**
- **Code-review judgment.** Duplicated state, speculative abstractions and change amplification are judged in [review](../../../.agents/rules/review-policy.md), not by tools.

## Current realization and gaps

Inspected at `main` `19de59dea`, 2026-12-09; typed-lint and dependency-rule coverage as changed by MONO-COV-01, control protection by MONO-CTL-01, Knip enforcement by MONO-KNIP-01. Configuration files and scripts hold the details; this table records what is enforced and where.

| Concern | Mechanism | Enforcement today (a failing CI step fails its job; main has no branch protection) |
| --- | --- | --- |
| Workspaces, versions | `pnpm-workspace.yaml` (catalog), `.npmrc` `save-exact` and `engine-strict`, `packageManager`, `engines` | Frozen install in every CI job |
| Tasks and cache | `turbo.json`: `^build` ordering, declared outputs, uncached Web build and serve tasks, toolchain `globalDependencies` | CI runs full `build`, `typecheck`, `test` |
| Compiler | `@offscreen/config` `typescript/{base,node,web}.json` | `typecheck` in CI |
| Formatting | Prettier | `format:check` in CI |
| Ordinary lint | `eslint.config.mjs`, all rules `error`, `--max-warnings 0` | `pnpm lint` is not in CI and does not pass yet (84 errors, 5 warnings at `73457cbe2`; [DEV-07C-5](../../../work/archive/2026-12/other/2026-12-10--mono-d01-monorepo-engineering/implementation/dev-07c-5-eslint-standard-remaining/ISSUE.md)) |
| Web lint | `lint:web`: `apps/web`, `packages/web/**`, `src/schemas` roots | Blocking step in CI |
| Typed lint | `lint:typed` with the `offscreen/backend-type-aware` block, both on `packages/{ai,commerce,domain,foundation,platform}/*/src` and `apps/{api,worker}/src` (19 workspaces, 407 files at MONO-COV-01). The CI prerequisite build selects the same directories, and Turborepo adds their `^build` dependencies | Blocking step in CI |
| Dependency rules | `.dependency-cruiser.cjs` via `lint:deps` after `build` on roots `apps/*`, `packages/*/*` and `tools/*/{src,test,scripts,runner,suites}`, plus a JSON error-count step on the same roots (the exit code wraps at 256) | Blocking steps in CI. `warn` only: non-workspace `no-unresolvable`, `no-cross-package-relative`, `no-cycle`, `schemas-pure`, each with a named owner |
| Structure | `eslint.quality.config.mjs`, seven rules, `noInlineConfig`; baseline `eslint-suppressions.json` (195 files, 605 suppressed violations); control protection and effective compiler strictness | `check:structure` at the locked join (enforcing), pre-push and CI (detection) |
| Unused code | Knip `--production --include-entry-exports` over every workspace, excluding those in `knip-inherited.json` by native negated `-W`; the excluded workspaces stay in the analysis as consumers | Blocking in `check:structure` for every other workspace, new ones included; inherited findings reported for touched files |
| Credentials | CI jobs: `contents: read`, `persist-credentials: false`; no secrets in code checks; DB integration uses a throwaway service container | Every CI job |
| Cycles, undeclared imports | dependency-cruiser `no-unresolvable` (workspace) and `no-undeclared` (`error`); Turborepo refuses a cyclic workspace graph | As above |

Known gaps against the requirements, at the same revision:

1. **Ordinary lint is not admitted.** Whole-repository `pnpm lint` fails and no CI step runs it. The DEV-07 lint campaign owns the correction.
2. **Inherited unused-code debt is not blocking (D1 built by MONO-COV-01 and MONO-KNIP-01).** Typed lint, its CI prerequisite build and the dependency-rule roots select workspaces by family glob, and Knip blocks every workspace not in `knip-inherited.json`, so a new workspace is covered without a tooling Change. A new finding inside an inherited workspace is only reported until that workspace is clean and leaves the list. Web packages stay with `lint:web` and tools workspaces stay outside typed lint by DEV-07 scope, not by omission.
3. **A workspace devDependency imported by production source is not detected.** This is the review-owned limit in principle P2 of the [solution strategy](../../architecture/solution-strategy.md#p2-dependencies-point-one-way).
4. **No maintained negative fixtures for dependency and web-lint rules.** The tooling cut `7516bab4a` deleted them. Under D2 this is accepted. Each future rule change records its own positive and negative proof.
5. **Mechanical control protection has review-owned limits (D3 built by MONO-CTL-01).** The gate does not judge a package's own test and task scripts, which files a compiler configuration includes, package-level task overrides or the transitive dependency closure. Review and commission protect them, and the protection is not a claim of complete adversarial bypass prevention.
6. **MONO-D01 qualification is outstanding and CI is red on baseline failures.** [Design §10](../../../work/archive/2026-12/other/2026-12-10--mono-d01-monorepo-engineering/WAVE-VII-CANDIDATE.md#10-qualification-still-outstanding-not-pass) still requires the following, which this page does not waive:
   - frozen pruned API and Web installs;
   - image builds and content checks;
   - the non-root runtime;
   - migration CLI and journal closure;
   - full CI;
   - third-party browser closure and Next client chunks;
   - workflow replay and Activity closure;
   - current-revision full verification.

   §10 still names the retired `pnpm lint:deps:test`; its replacement is the proportionate positive and negative dependency-rule proof that D2 requires.
7. **Tests that read the root `content/` folder can return a cached PASS.** Turborepo hashes only a package's own files for `test`, but the Content Packages, Story Play and Storyteller tests read starter and Storyteller content from `content/`. An edit only to `content/` does not invalidate those cached results.
