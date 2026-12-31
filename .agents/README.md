# Agent instructions | file index

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Root [`AGENTS.md`](../AGENTS.md) is the only always-loaded instruction; it states the requirements law and routes each task to what it needs. [HARNESS.md](HARNESS.md) explains what each client loads and when. The [process model](../WORKFLOW.md) defines the lifecycle, artifacts, work items, roles and terms. [Repository structure](../REPOSITORY-STRUCTURE.md) owns where files belong; check it before adding instruction files.

## Where knowledge lives

| Kind                                        | Purpose                                                    | Loading                                  |
| ------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------- |
| `AGENTS.md`                                 | Requirements law, goal, construction rules, decision rights, safety, routing | Every session              |
| `WORKFLOW.md`                               | The process model and glossary                             | When process or terms are in question    |
| `.agents/rules/`                            | Binding engineering standards, one owner per rule          | When the task triggers them              |
| `.agents/references/`                       | Procedures for a role                                      | When the role needs them                 |
| `.agents/skills/<name>/SKILL.md`            | Repeatable task procedures                                 | Description advertised; body on demand   |
| [`.agents/knowledge/`](knowledge/README.md) | Engineering guides by domain                               | One relevant domain when warranted       |
| `docs/product`, `docs/system`            | Product and system requirements                            | The relevant section                     |
| Work items                                  | Initiatives, design proposals, issues ([artifacts](../WORKFLOW.md#artifacts)) | Only the selected item |
| Tests, fixtures, scripts                    | Executable evidence                                        | Run selectively                          |

## Rules

| Rule                                                       | Owns                                                                              |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [engineering-precision](rules/engineering-precision.md) | The standard of strictness for everything written here, and the index of the one format each kind of artifact has |
| [architecture-boundaries](rules/architecture-boundaries.md) | Responsibility allocation and its gate, the laws for apps (`web`, `api`, `worker`) and package shape |
| [requirement-sets](rules/requirement-sets.md) | The one format of a unit's requirement set: sections, tables and statements |
| [service-structure](rules/service-structure.md) | The one structure of server-side logic: services with injected dependencies, the kinds of file, names, and what to do with code that does not comply |
| [typescript](rules/typescript.md) | How a server-side file is written: its order, types, functions, verbs, outcomes, errors, logging, time and comments |
| [construction](rules/construction.md) | How a mechanism is understood, designed, changed and retired, for every role |
| [code-quality](rules/code-quality.md)                      | The readability bar, convention tiers, dependencies, retiring code and the structure gate |
| [stack-web](rules/stack-web.md) | Route files, web packages, components, hooks, client state and web tests |
| [web-data](rules/web-data.md) | Reading from the API, commands, streams, refusals and contract changes in web code |
| [web-interface](rules/web-interface.md) | Design system use, styling, forms, accessibility, wording, browser storage and performance |
| [stack-data](rules/stack-data.md), [stack-server](rules/stack-server.md) | Stack conventions by kind of work |
| [background-work](rules/background-work.md) | How work outside a request is cut into processes and steps, ended, repaired and given capacity, and the settings of every Workflow and Activity |
| [caching](rules/caching.md) | When a read is cached or refused, its layer, key, lifetime and failure |
| [sql](rules/sql.md) | The one layout and wording of every SQL statement |
| [design](rules/design.md)                                  | Requirements analysis, design, prototypes and design review                       |
| [decision-rights](rules/decision-rights.md)                | Roles, simplification authority, selection, stop conditions, resource permissions |
| [review-policy](rules/review-policy.md)                    | Review types, severity, what every review checks, plan review                     |
| [test-driven-development](rules/test-driven-development.md) | The only way any change is built: requirement, failing test, code, and its evidence |
| [testing](rules/testing.md) | The three kinds of test, which kind a case must be, separating decisions from storage, and stubs |
| [integration-testing](rules/integration-testing.md) | What an integration case may prove, its private dependency, helpers, time limits and coverage |
| [end-to-end-testing](rules/end-to-end-testing.md) | What an end-to-end case may prove, shortcuts and helpers, time limits and waiting |
| [verification](rules/verification.md)                      | Test levels, verification points, retiring code and tests, verification records   |
| [runtime-evidence](rules/runtime-evidence.md)              | When to consult logs, traces, metrics, workflow history and recorded model calls, and which answers what |
| [git-lifecycle](rules/git-lifecycle.md)                    | Branches, worktrees, locked merges, the structure gate at merge, issue closure    |
| [pull-requests](rules/pull-requests.md) | What one pull request to `main` holds: its kind, size, splitting, order, description and comments |
| [git-commits](rules/git-commits.md)                        | Commit message format and evidence                                                |
| [documentation](rules/documentation.md)                    | Requirement sets, current-state editing, page structure, retrieval, reconciliation |
| [product-documentation](rules/product-documentation.md)    | Product document types, boundaries and the compliance audit                        |
| [technical-documentation](rules/technical-documentation.md) | Technical document types, layers, boundaries and the compliance audit |
| [architecture-documentation](rules/architecture-documentation.md) | Architecture description: authority, views, conventions and the compliance audit |
| [operations-documentation](rules/operations-documentation.md) | Runbooks and guides: types, structure, content standards and the compliance audit |
| [decision-records](rules/decision-records.md) | Decision records (ADRs): when required, format, lifecycle and the compliance audit |
| [github-issues](rules/github-issues.md) | How work is tracked: what gets an issue, how one is written, labelled, chosen, handed over and closed, and whose words count |
| [domain-design](rules/domain-design.md)                    | Shared domain invariants and the benchmark corpus                                 |
| [spending](rules/spending.md)                              | Live model calls during development                                               |

## References

| Reference                                                    | For                                                                |
| ------------------------------------------------------------ | ------------------------------------------------------------------ |
| [feature-requests](references/feature-requests.md) | The tech lead: from the owner's large request to issues that are ready to build |
| [planning](references/planning.md)                           | The tech lead: from a baseline to issues and [subtasks](references/planning.md#subtasks) |
| [coordination](references/coordination.md)                   | The coordinator: running an issue with delegated subtasks          |
| [delivery](references/delivery.md) | Running a work session of several issues, and the measures it is judged by |
| [roles](references/roles.md)                                 | Choosing specialist roles; assignment briefs and handoff reports   |
| [checkpoint-report](references/checkpoint-report.md) | Any agent working with the owner: what it reports at every checkpoint |
| [decision-briefing](references/decision-briefing.md)         | Presenting a material decision to the owner                        |
| [repository-maintenance](references/repository-maintenance.md) | The periodic code health assessment                              |

## Skills

| Skill                                                                              | Use                                                         |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| [issue-workflow](skills/issue-workflow/SKILL.md)                                   | One issue from baseline to closure                          |
| [implementation](skills/implementation/SKILL.md)                                   | One subtask or small issue, as its developer                |
| [design-review](skills/design-review/SKILL.md)                                     | Challenging a design before it is planned                   |
| [diff-review](skills/diff-review/SKILL.md)                                         | Independent review of a built diff                          |
| [codebase-investigation](skills/codebase-investigation/SKILL.md)                   | Tracing a runtime path or diagnosing a defect               |
| [test-strategy](skills/test-strategy/SKILL.md)                                     | Risk-weighted test cases before code                        |
| [documentation-reconciliation](skills/documentation-reconciliation/SKILL.md)       | Repairing stale or contradictory specifications             |
| [component-requirements](skills/component-requirements/SKILL.md)                   | Writing or refining one unit's requirement set              |
| [harness-audit](skills/harness-audit/SKILL.md)                                     | Agent setup problems and expensive sessions                 |
| [storyteller-tuning](skills/storyteller-tuning/SKILL.md) | Tuning or diagnosing the product's Storyteller |
| [architecture-boundary-review](skills/architecture-boundary-review/SKILL.md), [api-contract-design](skills/api-contract-design/SKILL.md), [data-model-review](skills/data-model-review/SKILL.md), [transactional-correctness-review](skills/transactional-correctness-review/SKILL.md), [cache-performance-review](skills/cache-performance-review/SKILL.md), [security-architecture-review](skills/security-architecture-review/SKILL.md), [observability-design-review](skills/observability-design-review/SKILL.md), [release-readiness-review](skills/release-readiness-review/SKILL.md) | Specialist design and review                           |
| [frontend-engineering](skills/frontend-engineering/SKILL.md), [story-experience-design](skills/story-experience-design/SKILL.md), [ui-art-direction](skills/ui-art-direction/SKILL.md) | User interface design and implementation |

## Repository commands

- `pnpm check:structure`: the structure gate. Run it while building and before handoff; `--prune` after fixing inherited debt; merges run the target's copy ([Git lifecycle](rules/git-lifecycle.md#structure-gate-at-merge)).
- `pnpm repo:delivery --since <5h, 7d or time>`: what was delivered, how well, and what can start next.
- `pnpm repo:footprint --base <ref>`: lines added and removed per package and kind of file.
- `pnpm docs:check`: broken Markdown links and heading anchors, then the specification tests of the [documentation requirements](../docs/REQUIREMENTS.md) and of the [harness requirements](REQUIREMENTS.md), then `pnpm agents:lint` (agnix: agent-configuration errors fail, size and clarity warnings are reported). Passing it does not make a page true.
- `pnpm repo:snapshot`: writes `out/offscreen-snapshot.zip` from committed HEAD.
