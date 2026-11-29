# Inventory | frozen baseline and audit scope

**Evidence:** `main@de6417da7a035f06bd18c9da35e368b1e84567a1`, lean committed snapshot. File counts and byte sizes below were computed from its extracted content; the remote Git tree was separately observed at the same SHA. This is a path/size inventory, not yet a semantic disposition or proof of effective client loading.

## Dedicated harness corpus

| Area | Files | Bytes |
| --- | ---: | ---: |
| `.agents/(root)` | 2 | 22,793 |
| `.agents/knowledge` | 14 | 245,329 |
| `.agents/references` | 16 | 155,146 |
| `.agents/roles` | 4 | 30,682 |
| `.agents/rules` | 10 | 119,045 |
| `.agents/skills` | 25 | 89,460 |
| `.claude/(root)` | 1 | 6,793 |
| `.claude/agents` | 6 | 7,028 |
| `.claude/skills` | 22 | 7,776 |
| `.cursor/(root)` | 2 | 9,593 |
| `.cursor/agents` | 10 | 14,631 |
| `.cursor/hooks` | 2 | 5,825 |
| `.cursor/rules` | 5 | 8,898 |
| **Total** | **119** | **722,999** |

The 119 files exclude root-level instructions, shared workflow/catalogs, research, runbooks and tools. There are 23 portable skill bodies, two skill assets, 22 Claude adapters, six Claude native agent definitions, ten Cursor native agent definitions and five Cursor rule files. `task-workflow` is the only canonical skill name without a same-named Claude adapter in this snapshot; its effective discoverability and whether a bridge is needed are open questions.

## Exact file register

Paths in each row are relative to the indicated group root. Size in bytes follows each filename. This frozen register is evidence, not an instruction list to preload.

### `.agents/(root)`

| Path | Bytes |
| --- | ---: |
| `HARNESS.md` | 16,593 |
| `README.md` | 6,200 |

### `.agents/knowledge`

| Path | Bytes |
| --- | ---: |
| `README.md` | 9,543 |
| `api-and-network-contracts.md` | 20,913 |
| `architecture-decision-space.md` | 22,116 |
| `caching-and-performance.md` | 19,306 |
| `data-modeling-and-migrations.md` | 19,445 |
| `durable-operations.md` | 23,411 |
| `frontend-state-and-async.md` | 17,812 |
| `interface-design-craft.md` | 15,524 |
| `observability-and-production-diagnostics.md` | 17,047 |
| `pack-standard.md` | 10,510 |
| `release-and-delivery-engineering.md` | 18,550 |
| `scenario-lab.md` | 11,269 |
| `security-and-trust.md` | 19,426 |
| `testing-and-quality-evidence.md` | 20,457 |

### `.agents/references`

| Path | Bytes |
| --- | ---: |
| `bounded-parent-orchestration.md` | 21,142 |
| `change-packet-profiles.md` | 4,740 |
| `change-work-unit-standard.md` | 16,036 |
| `commit-history-audit-2026-11-20.md` | 3,762 |
| `context-economics.md` | 5,673 |
| `cursor-usage-evaluation.md` | 3,749 |
| `documentation-navigation-standard.md` | 9,189 |
| `industry-practices.md` | 5,895 |
| `packet-design-manual.md` | 7,509 |
| `packet-readiness-review.md` | 13,155 |
| `packet-review-checklist.md` | 3,430 |
| `planner-investigation-standard.md` | 17,836 |
| `planning-artifact-quality.md` | 22,066 |
| `repository-maintenance.md` | 3,480 |
| `role-orchestration.md` | 7,787 |
| `task-execution-standard.md` | 9,697 |

### `.agents/roles`

| Path | Bytes |
| --- | ---: |
| `README.md` | 8,673 |
| `assignments.md` | 4,146 |
| `catalog.md` | 10,804 |
| `playbooks/ui-feature.md` | 7,059 |

### `.agents/rules`

| Path | Bytes |
| --- | ---: |
| `code-quality.md` | 19,373 |
| `documentation.md` | 9,136 |
| `domain-design.md` | 3,043 |
| `git-commits.md` | 4,778 |
| `session-minutes.md` | 6,043 |
| `spending.md` | 5,416 |
| `storyteller.md` | 2,989 |
| `target-driven-renewal.md` | 39,129 |
| `verification.md` | 18,886 |
| `working-agreement.md` | 10,252 |

### `.agents/skills`

| Path | Bytes |
| --- | ---: |
| `api-contract-design/SKILL.md` | 2,173 |
| `architecture-boundary-review/SKILL.md` | 5,639 |
| `cache-performance-review/SKILL.md` | 2,163 |
| `change-workflow/SKILL.md` | 7,311 |
| `change-workflow/assets/CHANGE.md` | 11,119 |
| `change-workflow/assets/PLAN.md` | 2,228 |
| `codebase-investigation/SKILL.md` | 2,014 |
| `context-economics/SKILL.md` | 1,689 |
| `data-model-review/SKILL.md` | 2,325 |
| `diff-review/SKILL.md` | 2,190 |
| `documentation-reconciliation/SKILL.md` | 4,614 |
| `frontend-engineering/SKILL.md` | 5,324 |
| `harness-audit/SKILL.md` | 1,933 |
| `implementation-handoff/SKILL.md` | 3,767 |
| `implementation-slice/SKILL.md` | 2,068 |
| `independent-design-review/SKILL.md` | 4,867 |
| `observability-design-review/SKILL.md` | 2,070 |
| `player-experience-design/SKILL.md` | 4,910 |
| `release-readiness-review/SKILL.md` | 2,212 |
| `role-orchestration/SKILL.md` | 3,019 |
| `security-architecture-review/SKILL.md` | 2,313 |
| `task-workflow/SKILL.md` | 3,456 |
| `test-strategy/SKILL.md` | 3,015 |
| `transactional-correctness-review/SKILL.md` | 4,686 |
| `ui-art-direction/SKILL.md` | 2,355 |

### `.claude/(root)`

| Path | Bytes |
| --- | ---: |
| `MODEL-POLICY.md` | 6,793 |

### `.claude/agents`

| Path | Bytes |
| --- | ---: |
| `design-challenger.md` | 1,450 |
| `evidence-runner.md` | 839 |
| `failure-localizer.md` | 787 |
| `implementer.md` | 1,825 |
| `test-strategist.md` | 1,342 |
| `utility-worker.md` | 785 |

### `.claude/skills`

| Path | Bytes |
| --- | ---: |
| `api-contract-design/SKILL.md` | 368 |
| `architecture-boundary-review/SKILL.md` | 331 |
| `cache-performance-review/SKILL.md` | 419 |
| `change-workflow/SKILL.md` | 384 |
| `codebase-investigation/SKILL.md` | 285 |
| `context-economics/SKILL.md` | 311 |
| `data-model-review/SKILL.md` | 403 |
| `diff-review/SKILL.md` | 252 |
| `documentation-reconciliation/SKILL.md` | 303 |
| `frontend-engineering/SKILL.md` | 327 |
| `harness-audit/SKILL.md` | 290 |
| `implementation-handoff/SKILL.md` | 462 |
| `implementation-slice/SKILL.md` | 279 |
| `independent-design-review/SKILL.md` | 345 |
| `observability-design-review/SKILL.md` | 390 |
| `player-experience-design/SKILL.md` | 322 |
| `release-readiness-review/SKILL.md` | 399 |
| `role-orchestration/SKILL.md` | 405 |
| `security-architecture-review/SKILL.md` | 405 |
| `test-strategy/SKILL.md` | 355 |
| `transactional-correctness-review/SKILL.md` | 343 |
| `ui-art-direction/SKILL.md` | 398 |

### `.cursor/(root)`

| Path | Bytes |
| --- | ---: |
| `MODEL-POLICY.md` | 9,420 |
| `hooks.json` | 173 |

### `.cursor/agents`

| Path | Bytes |
| --- | ---: |
| `boundary-reviewer.md` | 1,451 |
| `design-challenger.md` | 1,361 |
| `documentation-integrator.md` | 1,323 |
| `evidence-runner.md` | 1,418 |
| `failure-localizer.md` | 948 |
| `implementer.md` | 1,956 |
| `researcher.md` | 1,602 |
| `reviewer.md` | 1,369 |
| `test-strategist.md` | 1,253 |
| `utility-worker.md` | 1,950 |

### `.cursor/hooks`

| Path | Bytes |
| --- | ---: |
| `model-budget-guard.cjs` | 3,046 |
| `model-budget-guard.test.cjs` | 2,779 |

### `.cursor/rules`

| Path | Bytes |
| --- | ---: |
| `execution-depth.mdc` | 3,777 |
| `frontend-implementation.mdc` | 1,387 |
| `local-infra-unblock.mdc` | 1,098 |
| `project.mdc` | 546 |
| `reply-tldr.mdc` | 2,090 |

## Shared surfaces and boundaries

| Surface | Audit question |
| --- | --- |
| [AGENTS](../../../../AGENTS.md), [CHATGPT](../../../../CHATGPT.md), [CLAUDE](../../../../CLAUDE.md), [Copilot instructions](../../../../.github/copilot-instructions.md) | Universal policy vs client-specific instructions; explicit imports and manual entry |
| [Workflow](../../../../WORKFLOW.md), [Repository structure](../../../../REPOSITORY-STRUCTURE.md), [Engineering tour](../../../../ENGINEERING.md), [Status](../../../../STATUS.md), [Roadmap](../../../../ROADMAP.md) | Normative lifecycle vs orientation and demonstrated reality |
| [Work taxonomy](../../../WORK-TAXONOMY.md), [Queue](../../../QUEUE.md), [Design catalog](../../README.md), [Change catalog](../../../changes/README.md), [Tasks](../../../tasks/README.md), [Undertakings](../../../undertakings/README.md), [Sessions](../../../sessions/README.md) | Classification, selection, authority, custody, evidence and retirement |
| [Native harness evaluation](../../../../docs/runbooks/agent-native-harness-evaluation.md), [ChatGPT snapshot](../../../../docs/runbooks/chatgpt-design-snapshot.md) | Historical protocol vs working transport; actual client observation |
| [Agent practice research](../../../../research/agent-practice/README.md), [existing Workbench](../../open/repository-agent-workbench/README.md) | Prior experiments, rejected alternatives and remaining unique evidence |
| [Package scripts](../../../../package.json), [repo tools](../../../../scripts/repo-tools/README.md), [Markdown checker](../../../../scripts/check_docs.py) | Existing enforcement, discovery and maintenance; check actual implementation before changing it |

Extend the audit to inbound references across the full current tree, hooks, templates, Git/CI checks, snapshot/wiki routing and active work packets that rely on the harness. The listed neighboring surfaces are starting anchors, not a claim that every transitive consumer is mapped. Historical Change bodies and some evidence are intentionally absent from the lean snapshot; obtain exact SHA/path history only where needed.

## Initial static observations

- `AGENTS.md` is 29,644 bytes despite being described as a short default entry; `target-driven-renewal.md` is 39,129 bytes. Both contain multiple policy concerns. Size is a diagnostic signal, not a defect by itself.
- `CLAUDE.md` explicitly imports `@AGENTS.md`; `.claude/skills` contains thin skill bridges. Cursor declares `execution-depth.mdc`, `local-infra-unblock.mdc` and `reply-tldr.mdc` always-on; `project.mdc` and `frontend-implementation.mdc` are conditional. These are configuration observations, not a measured effective prompt.
- Shared policy statements around Change sizing, branch/worktree custody, commission, review and acceptance recur across root instructions, lifecycle, standards and adapters. Determine which are full duplicates, contextual summaries, legitimate procedures or actual contradictions before proposing retirement.
- Role responsibility appears in the root entry, role index, catalog, assignments, research reference and role skill. Audit whether these have distinct consumers and ownership.
- The existing Workbench dossier preserves the decision not to adopt a retrieval vendor and the limits of prior experiments. Its nine files remain untouched; explicitly reconcile its historical/remaining study before any retirement.
- Snapshot metadata records pre-existing documentation-health failures: full-checkout regression count 1, portable unresolved included links 63 and wiki-health hard errors 69; these are exported observations, not fresh executions in ChatGPT. Do not confuse excluded history with broken links or enlarge this Design into unrelated link repair.

## Next audit output

Build a concern-level map: current owner and competing statements; mandatory vs optional routes; client discovery/effective-load evidence; candidate disposition (retain, merge, split, relocate, rewrite, retire); semantic obligations and inbound consumers. Validate representative role journeys and identify actual gaps before deciding the target. Preserve source facts and uncertainty; do not equate a keyword count or link edge with semantic duplication.
