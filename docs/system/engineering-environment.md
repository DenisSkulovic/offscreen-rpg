# Engineering environment

**Type:** system requirements. **Owns:** what the repository's engineering system and local development environments guarantee to the people and agents who build Storyhand: reproducible builds, correct tasks, quality admission, truthful verification and independent local environments. **Does not own:** the architecture principles and the laws on where code lives ([solution strategy](../architecture/solution-strategy.md#principles), [architecture boundaries](../../.agents/rules/architecture-boundaries.md)), how code is written and the structure gate's thresholds ([code quality](../../.agents/rules/code-quality.md)), what proof a change needs ([verification](../../.agents/rules/verification.md)), branches and joins ([Git lifecycle](../../.agents/rules/git-lifecycle.md)), credentials and supply-chain integrity ([security boundaries](security-boundaries.md)), or the selected tools ([engineering tour](../../ENGINEERING.md#selected-monorepo-engineering-direction)).

## Purpose

Let a small team and its coding agents change any part of the workspace concurrently, with every result built reproducibly, checked by the agreed quality controls that cannot weaken themselves, and readable by an engineer new to the code; and let each developer run the whole system locally without sharing anything with another.

## Required behavior

### Engineering system

- **Human-ownable.** Configuration, scripts, the task graph and CI pass the same [readability standard](../../.agents/rules/code-quality.md#the-tired-engineer-test) as product code, using conventional tools in their conventional shape, so an engineer can find a check, run it and understand its failure without project-specific knowledge.
- **No unnecessary machinery.** A repository script exists only where no native feature or maintained dependency can do the job, and states why. No second tool duplicates a selected tool's job.
- **Declared, reproducible dependencies.** Each unit declares every package it imports. Third-party versions are exact, one lockfile resolves the whole workspace, and CI and release installs use it unchanged. A release's pruned install resolves the same dependencies as the full workspace. Toolchain versions are pinned, and an unsupported toolchain is refused.
- **Reproducible builds.** A build is reproducible from the pinned toolchain and the lockfile. Qualification uses outputs built from the stated revision, and a clean build is always available.
- **Tasks run correctly.** Each root command runs every task after the tasks whose outputs it consumes. A direct unit command is supported when its prerequisites are documented. No command reports a result from output that is stale for the revision it claims. Incremental development stays available.
- **Strict checking.** Every unit compiles under the shared strict type-checking baseline, and the settings [code quality](../../.agents/rules/code-quality.md#typescript-conventions) names as correctness boundaries are never weakened. All TypeScript, browser and server, production and test, is linted with type information under the strictest presets its maintained linters publish (for typescript-eslint, its strict and stylistic type-checked sets), and each framework's code under that framework's recommended rule sets (React, accessibility, Next.js, TanStack Query, Node). A preset rule is turned off or relaxed only with its reason written beside it in the configuration.
- **Conventions are enforced by tools.** Every binding (B) or project-default (D) convention that a maintained tool can decide is enforced, blocking, by that tool: naming of files and identifiers, export and import style, forbidden constructs, import cycles, undeclared dependencies and formatting among them. Review holds only what no tool can decide. Advisory (A) patterns do not become rules ([convention tiers](../../.agents/rules/code-quality.md#convention-tiers)).
- **One way to do each recurring thing.** Every workspace has the same manifest shape: an ES module package with declared `exports`, the same task names with the same meaning (`build`, `typecheck`, `test`, `lint`), one test runner, and a compiler configuration that extends the shared one. A check refuses a workspace that departs from that shape. Shared configuration (compiler, lint, test) lives once and is extended, never copied.
- **Every file is checked.** Each check covers every file of its kind in the repository: production source, tests, tools, scripts, configuration and infrastructure code. Only generated output, vendored code and throwaway prototypes are excluded, and each exclusion is written in the check's configuration.
- **Architecture laws are enforced.** The [architecture laws](../../.agents/rules/architecture-boundaries.md) are checked mechanically and blocking. Each law has one enforcing tool and is written once per package family or path convention, not as a list of per-package exceptions; a package narrows what it offers through its declared `exports`. The limits that review owns instead are stated with the laws.
- **No hidden debt.** No check carries a record of tolerated violations, and every existing violation is reported by the ordinary command until it is fixed. A rule is introduced at full strength even when the code does not yet meet it. An inline exception names its rule and its reason, covers the smallest site, and is reported when it no longer suppresses anything. It cannot disable a correctness-boundary check (`any`, a non-null assertion, an unsafe typed operation, a `@ts-` suppression, a deprecated API, or an unsupported Node builtin): those findings are fixed in the code or decided in the linter configuration. A candidate never adds a violation, so work that reduces existing violations stays admissible while others remain. An unused-code finding is a lead, never permission to delete.
- **Quality admission by the target.** A candidate is admitted by its target's own quality controls, which the candidate cannot change. CI runs every check over the whole repository for every code change, and one failing check never hides independent results.
- **`main` stays green.** A revision is **green** when every job of the required workflows (Code checks, Documentation checks and Structure gate) succeeded on that exact commit. A commit lands on `main` only when it is green, and the remote refuses any other: `main` is branch-protected with those checks required, and no one bypasses the protection. A local run is evidence for a candidate, not a substitute for its required checks.
- **Controls are protected.** The configurations and commands that decide admission change only through an authorized tooling issue bound to its reviewed revision, and every control that materially determines admission refuses an unauthorized change mechanically. The limits left to review are stated in [code quality](../../.agents/rules/code-quality.md#structure-gate). This protects the tools from silent change; it is not a supply-chain guarantee.
- **New units are covered automatically.** Every applicable check covers a new unit through path conventions and native workspace discovery, without a tooling change or a registry entry.
- **Enforcement changes carry proof.** A change to an enforcement mechanism shows a case that passes and a case that is refused. A durable automated witness is kept only where a material guarantee needs repeated proof.
- **Concurrent construction.** Every check and task runs correctly from any checkout against a named target revision and never reads or changes another checkout's state; shared content-addressed stores are allowed. Integration into a target happens one candidate at a time.
- **Discoverable commands.** Every check a contributor is expected to run has a root command with a plain name and one stable meaning, runs the same way locally and in CI, and states its prerequisites.

### Verification

- **Truthful results.** A check reports PASS only when it ran and succeeded on the stated revision. PASS, FAIL, BLOCKED, NOT RUN and TIMEOUT are distinct. Nothing passes from empty results, a bare exit status or omitted cases; a blocked case is reported BLOCKED or NOT RUN; an absent optional subject is NOT RUN, never PASS; an unimplemented subject never returns empty success. A timeout is not proof that the work stopped.
- **Correct scope.** Affected selection is a local optimization: an empty or incomplete plan is never evidence that a change is safe. When selection cannot establish the scope, the full commands run. Mandatory CI checks do not depend on affected selection. A report states what it does not cover.
- **Evidence tiers stay apart.** Source, fixture and live evidence are distinct: a fake or compiled-source test does not establish a real connection, a real paid request or a deployed application.
- **Explicit, bounded runs.** A verification run names its subject, profile, dependencies, time and resources, and refuses unknown subjects and unsupported combinations. Independent checks continue after a failure; dependent checks are blocked.
- **Owned, disposable targets.** Integration tests and native qualification use run-owned, isolated resources with exact identities, and never a tenant, a shared development store or a release service as a fallback. They refuse ambient credentials, stop on an unknown mutation outcome and clean up in reverse order; a failed cleanup fails the run.

### Local environments

- **Independent checkouts.** Each developer works on one workstation without sharing another developer's credentials, data or processes. Each checkout has its own identity, endpoints, credentials and data, so several checkouts run side by side, and its endpoints are reachable only from the workstation.
- **No mandatory always-on services.** Only the authoritative store starts by default; every other service starts on request. Daily development needs no orchestrator and no application containers.
- **A safe edit loop.** Rebuilding is incremental, a failed compile never replaces runnable output, and an edit never cuts off in-flight durable work. A clean build is available.
- **Explicit, preserving lifecycle.** The schema is applied only by an explicit step ([compatibility and delivery](compatibility-and-delivery.md#schema-changes)). Setup never regenerates an existing environment's secrets or data, stopping preserves data, and an uncertain shutdown or migration outcome is resolved before anything proceeds. Local lifecycle commands follow the [infrastructure lifecycle](observability-and-operability.md#infrastructure-lifecycle) rule.

## Invariants

- **Automated checks are provider-free.** No build, test, lint or CI check calls a model provider, even a nominally free route, needs a production or personal credential, or changes live infrastructure. Store integration uses only a disposable instance under separate authorization.
- **Every output has one owning task.** Two tasks never write the same output concurrently, a task never reads an output another task is writing, and a test task never rewrites a build output.
- **A build output holds only what the current sources produce.** No file from a removed or renamed source survives a build, so neither a stale output nor a cache entry that captured one hides a broken consumer.
- **A cached result equals a fresh run** for every consumer. A cached task's inputs name every file it reads outside its unit that no dependency's task already covers. A task whose cache correctness is unproven is not cached, and tasks with external or live effects are never cached.
- **No check inherits debt.** No suppression baseline or allowance list exists for any check; what a check finds, its ordinary command reports.
- **One owner per fact.** Each threshold, rule and covered scope has one configuration owner. Several tools enforce the same law only when each serves a distinct purpose.

## Bounds

**Objective:** when the shared task cache holds the target's results, the required checks of a change that touches one or two units finish in about 3 minutes of CI wall time, and those of a documentation-only change in under 90 seconds. A cold run of every check may take longer. No limit is set for local resource use. Heavy repository-wide runs belong at qualification boundaries, not after each edit. Structural thresholds are policy owned by [code quality](../../.agents/rules/code-quality.md#structure-gate); toolchain versions are policy owned by the pinned manifests.

## Best effort

- **Affected selection and the shared task cache** speed up local work; a wrong or empty plan never replaces the full commands. Every checkout of a workstation shares one task cache (Turbo's shared worktree cache, in the primary checkout), so a task that passed in one worktree is a hit in another, at the locked merge and in the hooks, for the same inputs. CI keeps its own cache between runs. A cache hit restores a unit's outputs over its existing ones, so a file left by a deleted source can survive a hit locally until the unit is built (`pnpm build --force`); CI always starts from a clean checkout.
- **Local hooks** (installed by `pnpm install`) warn before integration and can be bypassed. Pre-commit checks the staged files, and pre-push runs the affected units' checks on the shared cache. The locked join and the required checks on `main` enforce.

## Not required

- Remote caching, a second task orchestrator or a custom dependency graph.
- General test suites for repository tooling. Scripts that only support developers are fixed when they break; enforcement changes still carry their proof.
- Making an advisory pattern a rule, or replacing review judgment of duplicated state, speculative abstraction and change amplification.
- A workstation other than Linux, natively or under WSL.
