# Agent knowledge and operating model

**Where files belong / what retires:** [Repository structure](../REPOSITORY-STRUCTURE.md). Use its file placement and lifecycle rules before writing new harness folders, parallel instruction files or other documentation zones.

**Whole lifecycle in one place:** [How we work](../WORKFLOW.md) gives role-oriented decision diagrams and routes for Undertakings, Designs, docs-first Changes, bounded implementation tasks, branches, review and cleanup. This is the recommended reading bridge between root AGENTS and the specific reference/skill needed for a task.

**New engineer / portfolio evaluator?** Start with the [Engineering System Tour](../ENGINEERING.md) for the *why*, then this index for the *where*, and [HARNESS.md](HARNESS.md) for the loading and discovery model. For an ordinary scoped task, skip the public tour and load only what the task needs.

Root [`AGENTS.md`](../AGENTS.md) is the short default instruction. Start from [STATUS.md](../STATUS.md) and the single selected item in [work/QUEUE.md](../work/QUEUE.md): a Change, a standalone Task or none. See [work taxonomy](../work/WORK-TAXONOMY.md). [Layer-zero harness](HARNESS.md) and [context economics](references/context-economics.md) own coding-agent setup, not the in-game Storyteller.

Permanent product and technical truth lives under [docs/product](../docs/product/README.md) and [docs/technical](../docs/technical/README.md). Do not cold-start from an expired handoff or a retired study. Git history is not current authority.

## Put knowledge in the correct place

[Planning artifact submission standard](references/planning-artifact-quality.md) owns Design/Change scale, file roles, measurements and rejection rules. The agent handbook follows current-state editing, one policy owner and short role-specific routes; knowledge packs are conditional references, not automatic startup context.

| Kind | Purpose | Loading policy |
| --- | --- | --- |
| `AGENTS.md` | Safety and essential task routing | Small; every agent session |
| `STATUS.md` / `ROADMAP.md` | Demonstrated boundary / strategy | Orientation; not a Change authorization |
| `.agents/rules/` | Durable project-specific constraints | Only if the task triggers them |
| `.agents/skills/<name>/SKILL.md` | Repeatable procedure | Discover description; load body on demand |
| [`.agents/knowledge/`](knowledge/README.md) | Deep professional manuals | One relevant domain when warranted |
| `docs/product`, `docs/technical` | Product bible and technical guarantees | Read the relevant owner/section |
| `work/changes/…/CHANGE.md` | Bounded implementation or substantive documentation diff | Only when selected; a Change-local `TASKS.md` is subordinate |
| `work/tasks/…/TASK.md` | Independent operational verification, migration or controlled run | Only when selected and explicitly authorized for its environment |
| `work/designs/open`, `evidence`, `research` | Named proposals, proof, nonbinding studies | On demand; never silent product authority |
| Tests, fixtures, scripts | Executable evidence | Run selectively |

**Working-session continuity:** [daily minutes rule](rules/session-minutes.md); prefer promoting decisions to permanent owners. Rolling notes live under [work/sessions](../work/sessions/README.md).

**Owner decisions:** [Visual ratification and commission briefing](references/owner-decision-briefing.md) is mandatory when requesting material owner approval. Load it at the decision checkpoint, not for routine worker tasks.

## Roles and delegation

- [Role orchestration](roles/README.md), [catalog](roles/catalog.md), [assignments](roles/assignments.md), [UI playbook](roles/playbooks/ui-feature.md).
- Optional native subagents remain explicitly scoped read-only.

## Conditional rules

- [`git-commits`](rules/git-commits.md) — mandatory format and verifiable rationale/evidence for all new commits.
- [`architecture-boundaries`](rules/architecture-boundaries.md) — **binding laws** for apps (web, api, worker) and the standard shape of packages; load before placing or adding any code.
- [`code-quality`](rules/code-quality.md) — TypeScript, test and dependency conventions and the B/D/A convention tiers; stack conventions load by work type: [`stack-web`](rules/stack-web.md), [`stack-data`](rules/stack-data.md), [`stack-server`](rules/stack-server.md).
- [Work authority](rules/work-authority.md), [review policy](rules/review-policy.md), [Git lifecycle](rules/git-lifecycle.md), [documentation](rules/documentation.md), [domain design](rules/domain-design.md), [Storyteller](rules/storyteller.md), [verification](rules/verification.md), [spending](rules/spending.md).

## Skills

Discover under [`skills/`](skills/) — load bodies on demand when the task matches the skill description. Change workflow: [`change-workflow`](skills/change-workflow/SKILL.md); standalone operational Task workflow: [`task-workflow`](skills/task-workflow/SKILL.md).

**Cursor cost/outcome evaluation:** [small measurement procedure](references/cursor-usage-evaluation.md) and `pnpm repo:cursor-usage` (offline CSV summarizer). Keep raw chat transcripts and exported usage files local, not in the public repository.

## Repository commands (read-only orientation)

- `pnpm repo:brief` — STATUS + Current work (Change, standalone Task, or none) (optional `--checkpoint`; `--json` prints the local SHA and dirty paths and does not contact a remote)
- `pnpm repo:snapshot:chatgpt` — export revision-stamped source + **required portable wiki index** for ordinary ChatGPT. Explicit `--no-index` creates a source-only ZIP; see the [runbook](../docs/runbooks/chatgpt-design-snapshot.md).
- `pnpm repo:docs-health` — Change checkpoints and docs taxonomy checks
- `pnpm repo:maintenance` — read-only route, lifecycle, and freshness report. `--strict` fails high-confidence lifecycle defects. Warnings are review candidates, not permission to edit product docs. See [repository maintenance](references/repository-maintenance.md).
- `pnpm repo:brief --health` — the same brief plus the top three maintenance candidates
- `python scripts/check_docs.py` — Markdown link check
- `pnpm wiki:health` — maintained wiki graph (`docs/`, open designs, open Changes, source READMEs). Exit 1 on broken paths, broken anchors, or a docs page with no directed route from `docs/README.md`. `pnpm wiki:graph` writes JSON and DOT under gitignored `out/wiki-health/`. Neither command calls a model, and neither score is a quality grade.
- `pnpm wiki:bench:static` — zero-model routes, Wiki Hopper, and lexical Recall/MRR/nDCG for the frozen 30-question set. A graph hard error marks the run blocked. It is not an agent trial.
- Retired, not runnable: `repo:retrieval-compare`, `repo:semantic-pilot`, and `wiki:bench:agent`. Their results stay in the [experiment register](../research/agent-practice/RETRIEVAL-EXPERIMENTS-2026-11-17.md). Git history keeps the old runners.
