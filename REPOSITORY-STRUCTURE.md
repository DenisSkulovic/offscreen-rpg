# Repository structure | owners, permanence, and retirement

**The repository geography handbook.** This is the **single navigation entrypoint for deciding where things belong, how long they should remain, and what to review when a folder becomes stale**. Pair it with [How We Work](WORKFLOW.md), which owns the end-to-end engineering _process_. This page owns **placement, discoverability and lifecycle**. Detailed rules remain in the linked standards, not duplicated here.

> **Core rule:** Make the current tree truthful and small. Put each accepted rule in one maintained home, each observed result in evidence, and each temporary working artifact on a lifecycle with an exit. Do not create a new folder because an agent wants somewhere to dump prose.

## 1. Four kinds of material, four retention behaviors

| Class                                | Examples                                                                                       | Correct treatment                                                                                                                                                                                                     |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Living permanent authority**       | `docs/product/`, `docs/system/`, root agent entrypoints, `.agents/` rules, maintained runbooks | Keep one canonical owner and revise it in place. Check current meaning and dependencies, **not age-based deletion**. Replace obsolete meaning at its owner; Git retains prior versions, not a chain of override notes |
| **Durable historical records**       | `evidence/`, curated `research/`, decision rationale, work ledgers, immutable Git history      | Preserve provenance, conclusions, limitations and recovery routes. Old does **not** mean obsolete. Review rights, sensitivity, duplicates and discoverability                                                         |
| **High-turnover workspaces**         | `work/open/`, `work/backlog/`, `work/archive/`, `work/sessions/`                               | Every folder needs a current owner/outcome, a next decision/check, and terminal disposition. Promote **results** to durable homes; retire the temporary scaffolding                                                   |
| **Source-owned or generated output** | `apps/`, `packages/`, `tools/`, `infra/`, `scripts/`, ignored `out/` and caches                | Code owners decide internal structure. Local/generated data should normally remain ignored; deliberately preserved, safe results go into evidence                                                                     |

**Aging is a prompt to inspect, not proof of worthlessness.** A year-old selected invariant can be more current than yesterday's unratified proposal. Deleting a directory is never a substitute for resolving its authority, references and unique evidence.

## 2. Where should a new document go?

Choose the existing owner using the permanent, temporary and evidence tables below. Accepted requirements belong to their home under [where requirements live](#where-requirements-live); rationale to decisions; operations to runbooks; unresolved choices to a design proposal; a lasting diff to an issue; an action with no lasting diff to an operation issue; actual proof to evidence; concluded study to research; handoff to sessions. Code belongs to its owning package; local generated scratch is ignored unless curated as evidence.

**Before creating a new directory:** (1) inspect this map and the nearest existing README; (2) search for an existing owner or sibling artifact; (3) decide _selected vs proposed vs observed_; (4) prefer a file or section in an established home; (5) specify maintainer, entry link and terminal condition if a new folder is truly needed. A new root-level folder needs a genuinely distinct responsibility and a discovery link. Avoid `misc/`, `old/`, `new-docs/`, duplicate `plans/` and per-agent work silos.

## 3. Root and permanent document zones

| Location                                                         | Expected to contain                                                                                                                              | Should not contain                                                                     | Staleness review                                                          |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [`README.md`](README.md)                                         | Human introduction and route to major subsystems                                                                                                 | Execution diary or a full competing handbook                                           | Product description/links after material changes                          |
| [`WORKFLOW.md`](WORKFLOW.md)                                     | **How we work:** the process model, work items, roles, approvals and verification                                                                | The content of individual work items                                                   | When actual workflow rules change                                         |
| **`REPOSITORY-STRUCTURE.md` (this page)**                        | **Where things live**, their permanence, classification and cleanup rules                                                                        | Every individual folder's ever-changing status                                         | When directory ownership, retention or controls change                    |
| `AGENTS.md`, `CHATGPT.md`, `CLAUDE.md`                           | Compact agent entry and client-specific rules                                                                                                    | Copies of product law and dated Change handoffs                                        | Verify all point at current canonical process                             |
| [`.agents/`](.agents/README.md)                                  | Maintained coding-agent harness, roles, rules, skills, references, curated knowledge                                                             | Runtime Storyteller prompts or product commitments                                     | After harness/model policy changes; avoid competing client rules          |
| [`docs/product/`](docs/product/README.md)                        | **Approved product intent, rights, story behavior and user experience**, in the [product document types](.agents/rules/product-documentation.md) | Brainstorming, implementation diary, test-as-law, increment scope, standing, rationale | Impact review on related Changes; periodic semantic audit                 |
| [`docs/system/`](docs/system/README.md)                          | **System requirements**, one document per guarantee concern in the [technical document types](.agents/rules/technical-documentation.md)          | Technology choices, configuration, standing, evidence, amendment chains                | Cross-check source/STATUS after code changes                              |
| [`docs/decisions/`](docs/decisions/README.md)                    | Decision records: one accepted consequential choice each, in the [decision record format](.agents/rules/decision-records.md)                     | Requirements, proposals, drafts, standing narrative, edits to accepted reasoning       | Immutable; status line changes on supersession or deprecation             |
| [`docs/architecture/`](docs/architecture/README.md)              | Architecture description: the binding design for structure, in the [architecture views](.agents/rules/architecture-documentation.md)             | Requirements, configuration values, commands                                           | Refresh when model or source flow changes                                 |
| [`docs/runbooks/`](docs/runbooks/README.md)                      | Runbooks: one environment, one trigger, in the [operations document types](.agents/rules/operations-documentation.md)                            | Requirements, design, history, standing, retired environments, single-unit procedures  | Same change as the entrypoint, environment or alert; exercised by running |
| [`docs/guides/`](docs/guides/README.md)                          | Contributor guides for one's own checkout, in the [operations document types](.agents/rules/operations-documentation.md)                         | Requirements, design, history, operations on shared or non-disposable environments     | Validate when the toolchain or local commands change                      |
| `STATUS.md` / `ROADMAP.md`                                       | Demonstrated realization / strategic direction                                                                                                   | A second current-work queue or aspirational implementation claims                      | STATUS against source/evidence, roadmap against accepted choices          |
| [`content/` authoring](docs/guides/content-package-authoring.md) | Versioned story worlds, rule samples and starts consumed by the product                                                                          | Developer planning dossiers                                                            | Content-specific contract, not work-document lifecycle                    |

**Code zones intentionally out of scope:** `apps/`, `packages/`, `tools/`, `infra/` and `scripts/` have dynamic internal ownership. Follow nearest package README, build boundaries and tests. The one fixed rule inside them is where a package's requirement set lives (below). Never restructure source simply because this handbook categorizes the repo root. `.github/`, `.cursor/`, `.claude/` and `.githooks/` include executable automation/adapters; verify actual code and tool behavior before changing them.

### Where requirements live

Requirements live close to the boundary that owns them, in the [requirement-set shape](.agents/rules/documentation.md#requirement-sets). Each requirement has one home; dependents link it.

| Scope                                                                      | Home                                                                                                                                                      |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product and user expectations                                              | `docs/product/`                                                                                                                                           |
| System-wide requirements and cross-package interactions                    | The existing `docs/system/` owner of that concern                                                                                                         |
| One unit's own requirements (package, app, infrastructure unit or `docs/`) | The unit root: a `## Requirements` section in `README.md`, or for a substantial unit `REQUIREMENTS.md`, linked from the README's first lines              |
| A local invariant of one algorithm                                         | A comment beside the governing code                                                                                                                       |
| Design rationale and rejected alternatives                                 | `docs/decisions/` or the design proposal                                                                                                                  |
| The route from the current implementation to the target                    | The issue record or epic plan                                                                                                                             |
| The executable form of one unit's requirements                             | Its specification tests, under the unit's `test/` or beside the source ([tests are specification](.agents/rules/verification.md#tests-are-specification)) |
| Proof of a run                                                             | `evidence/` and verification records                                                                                                                      |

- A package states its requirements in one document. `REQUIREMENTS.md` is the preferred name for a dedicated one; an existing `CONTRACT.md` that already serves that purpose clearly keeps its name.
- The rest of the README is the source map, build and test notes, and known gaps. Folders, classes and helpers inside a package get no requirement files of their own.
- A design proposal under `work/` is never the only place an accepted requirement is written. Writing it into its home is part of baseline approval and a condition of Ready. A missed one is an engineering failure to repair before implementation, not a deferred activity.

### Agent rules live in layers

| Area                                                                   | Purpose                                             | Anti-drift discipline                                               |
| ---------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------- |
| [`.agents/HARNESS.md`](.agents/HARNESS.md)                             | Stable coding-agent loading/authority contract      | Keep distinct from the product's runtime agents                     |
| `.agents/rules/`                                                       | Triggered, binding local engineering rules          | One owner; do not clone into tool adapters                          |
| `.agents/skills/`                                                      | On-demand repeatable procedures                     | Consolidate overlapping recipes where evidenced, preserve discovery |
| `.agents/references/`                                                  | Detailed standards, rationale and practices         | Selected policy vs dated findings clearly labeled                   |
| `.agents/roles/`                                                       | Responsibility and delegation, not automatic swarms | Check access/permissions and keep optional agents optional          |
| `.agents/knowledge/`                                                   | Curated professional background                     | Not a product rule or required cold-start dump                      |
| `.cursor/rules/`, `.claude/skills/`, `.github/copilot-instructions.md` | Thin platform adapters                              | Refer to canonical rules; no divergent development policy           |

## 4. `work/` is temporary coordination, not product truth

[Work](work/README.md) owns the layout: top-level items under `open/`, `backlog/` and `archive/`, each nested item inside its parent, one typed record per item. [How we work](WORKFLOW.md#work-items) owns the work items and their states. This section owns admission and retention.

| Folder                                      | Admission                                                                                                        | Exit                                                                                                                                                                                                         |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`work/QUEUE.md`](work/QUEUE.md)            | The owner's current selection, or `none`                                                                         | Changed only by the owner's selection                                                                                                                                                                        |
| [`work/open/`](work/README.md#open)         | Every current work item the owner intends, in any state from Proposed to In verification, including blocked ones | The top-level item closes as Done or Cancelled and its folder moves to `archive/`. A design proposal can close once its baseline is in the specifications, even while its epic continues as a top-level item |
| [`work/backlog/`](work/backlog/README.md)   | Worthwhile deferred work, with the reason and the trigger to revisit                                             | Moves to `open/` when the owner makes it current; a rejected item is closed with a ledger entry                                                                                                              |
| [`work/archive/`](work/archive/README.md)   | Closed items whose results are still being reconciled                                                            | Deleted with a [ledger](work/ledger/) entry once the gate below is met. Age prompts a review; it never authorizes deletion                                                                                   |
| [`work/ledger/`](work/ledger/)              | One line per closed item: disposition, full Git SHA and original path                                            | Kept; compact, never a reprinted archive                                                                                                                                                                     |
| [`work/sessions/`](work/sessions/README.md) | Session logs for resuming work                                                                                   | Decisions move to their owners; old logs retire                                                                                                                                                              |

**Every open item needs an exit:** an owner, an outcome and the next decision or check. Backlog is for work deferred by weeks or months; do not hide a current blocker there. Placement, Ready, selection and permissions are separate. Planning file roles and scale signals belong to [planning](.agents/references/planning.md#issue-record-files-and-scale); what blocks belongs to [finding severity](.agents/rules/review-policy.md#finding-severity-and-blocking). Archived records are history: they are not rewritten to match a later procedure.

**Branches are not work folders.** See [branch procedure](.agents/references/coordination.md#before-dispatch) for ownership and safe retirement.

## 5. Durable history, evidence, and concluded research

| Area                                          | Expected artifacts                                                                     | Review / preservation                                                                                                      |
| --------------------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `evidence/runs/`                              | Actual commands, source SHA, environment, negative observations, failure/proof results | Keep unique proof and reproducibility; an unexecuted test plan belongs in the issue's verification plan, not a PASS record |
| `evidence/inspections/`                       | Source/UX/system inspections, dated review snapshots and immutable observations        | Preserve causal provenance; detect duplicate retained copies and sensitivity before any consolidation                      |
| `research/`                                   | Concluded studies, alternatives tested, negative results and reopening conditions      | Non-normative. Promote accepted decisions to product/technical wiki, never turn research into silent code authority        |
| [`docs/decisions/`](docs/decisions/README.md) | Accepted rationale and alternatives                                                    | Supersede or deprecate per [decision records](.agents/rules/decision-records.md#lifecycle); the norm keeps its own owner   |
| `Git commits / full-SHA ledger links`         | Recoverable original work item and its disposition                                     | Source history complements curated evidence; don't assume Git is sufficient for all external/required proof retention      |

Run receipts and experiments are distinct from proposed design dossiers. Historical or archived does not mean safe to erase. Preserve security, privacy and financial evidence where applicable.

## 6. Housekeeping procedure by zone

**Read-only triage needs no issue.** Choose one zone and inspect current branch/HEAD, actual contents, owners and inbound references. A lasting new validator or script is an issue. A scheduled cleanup with no lasting diff is an operation issue. A small safe link edit needs no issue record.

| Zone                                     | Typical stale signal                                                              | Action                                                                                                       |
| ---------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Root, `.agents/`, Cursor/Claude adapters | Contradictory branching/cost rule; obsolete skill; duplicated owner               | Trace to canonical rule, reconcile adapter and remove duplicate _after_ dependency check                     |
| Product/technical wiki                   | Selected target mislabeled implemented, stale guarantee, contradictory claim      | Semantic review against actual current owners, code, and STATUS; do not rewrite canon merely to flatter code |
| Architecture/runbooks                    | Diagram shows retired route; command no longer works                              | Verify actual path/command and distinguish target from source                                                |
| `work/open/`                             | Done or Cancelled but still open; stale blocked reason; no owner or next decision | Verify the actual state, reconcile results and archive; never mark Done without the evidence                 |
| `work/archive/`, sessions                | Results reconciled and no unique value left                                       | Check the ledger entry, unique evidence and inbound links; delete only when authorized                       |
| Evidence/research                        | Duplicate snapshots, missing SHA/context, unlinked result, sensitive old artifact | Curate or preserve, not bulk age deletion                                                                    |

### Safe read-only scan

```bash
git status -sb
pnpm docs:check
pnpm lint:deps
```

Use the commands relevant to the zone and real available runtime. `pnpm docs:check` verifies links and the mechanically checkable [documentation requirements](docs/REQUIREMENTS.md), **not semantic correctness**. `pnpm lint:deps` needs a prior `pnpm build`. It runs the dependency-cruiser rules; the native exit status is the error count modulo 256, so CI also gates on the native JSON error count. No huge full-test suite for a narrow documentation move.

For each candidate record briefly: **path, current owner/lane, exact observed problem, inbound references, unique evidence, current successor, proposed keep/update/promote/retire disposition and authorization gate**. Inspect and resolve link dependencies first; don't replace broken citations with silence.

### Durable engineering knowledge

Work item folders (including backlog and archive) are temporary coordination and provenance, never the sole location of current engineering knowledge. When a design, review, investigation or implementation identifies a known limitation, unresolved decision, intentionally low-resolution area, deferred capability, substantive Medium/Low finding, risk or remaining proof, the responsible designer/planner or implementation coordinator must record its actionable meaning outside `work/`. Prefer an existing README adjacent to the affected package, app, subsystem or tooling for local constraints, under its known-gaps heading and apart from its requirement statements; use the existing `docs/system/` concern for cross-boundary guarantees, and the risks and technical debt view of the [architecture description](docs/architecture/README.md) for architectural limitations. If the code owner does not yet exist, use the durable technical owner now and link it from the future package README. Do not create a new findings ledger, separate file per finding or shadow backlog.

Keep entries compact: stable finding ID when available, affected source/contract, observed fact or explicitly unverified risk, consequence, current disposition/limitation, next trigger or proof owner, and immutable source/review provenance. Distinguish a planned capability from realized behavior and a missing proof from a defect. Security findings follow their real severity and applicable exposure boundary; do not demote them to documentation tasks. Preserve unique evidence in `evidence/` or curated `research/`; those historical records support, not replace, the current owner entry. An obsolete, corrected or purely dossier-local finding can close with a brief disposition and immutable provenance rather than pollute current code documentation. Reviewers name destinations in their verdicts; custodians reconcile them without modifying the independently reviewed candidate or inventing owner acceptance. No unapproved implementation follows from an entry. Maintain the same durable entry in later evolutions, removing or updating it only when resolved or superseded with evidence.

### Promotion and deletion gate

Before deleting a closed work item:

1. Confirm its actual terminal **meaning/status** and where approved output now lives. Reconcile every still-relevant finding, low-resolution area, limitation and deferred proof with its durable owner above; verify the entry and link, or record why it was resolved/obsolete.
2. Preserve unique proof in `evidence/` and distinct concluded findings in `research/`; do not duplicate text wholesale.
3. Record a compact disposition with **full immutable Git SHA** and original path (plus current owner).
4. Audit inbound paths/anchors, indexes, queues and external consumers where known; repair references to permanent successor or exact Git history.
5. Check privacy/rights/retention/operational requirements and get appropriate owner permission for destructive cleanup.
6. Perform small reversible moves or deletion only after these gates, then run proportionate documentation/maintenance checks. Never infer deletion authority from seven days elapsed.

### Smell: loose planning documents outside an owner

Do **not** place `AUDIT-*.md`, `HANDOFF-*.md`, `ROADMAP-*.md`, `PROGRAM-*.md`, `REVIEW-*.md` or `REMEDIATION-*.md` loose in `work/`, `work/open/` or `work/backlog/`. They have no lifecycle there. A sequence across issues belongs in its epic or initiative; an unsettled architectural question in a design proposal; accepted implementation in specific issues; concluded unique evidence in its durable home. Otherwise rely on Git history and delete the loose file after checking backlinks.

**Review clues:** a document claims to be “current” but cites an older branch/SHA; dated override notes or parallel drafts required to determine current meaning (consolidate affected current owners under the [binding root rule](.agents/rules/documentation.md#current-state-not-an-edit-log)); copied issue tables after the issues are Done; a free-floating Markdown in a catalog root; duplicate plans that conflict with an issue record. Inspect owner, current successor, inbound links, unique proof and deletion authorization. The strict maintenance checker now rejects unowned top-level work docs, but cannot prove semantic freshness.

## 7. Anti-drift rules for an unfamiliar agent

1. **Find the owner first.** Start with `AGENTS.md` → [WORKFLOW](WORKFLOW.md) and this map → nearest README/topic. Do not search the entire tree unless the actual owner is unknown.
2. **Classify the assertion and artifact:** selected, proposed, implemented, observed, active work, concluded historical. Directory placement alone does not grant authority.
3. **One canonical home per claim.** Cross-link instead of duplicating. New folders need owner, entrance link, bounded purpose and retirement condition.
4. **Work items are not permanent encyclopedias.** Their decisions and evidence outlive their folders, in the proper durable owner.
5. **No new uncontrolled queue or cemetery.** The [backlog](work/backlog/README.md) is the one catalog of deferred work; [`work/QUEUE.md`](work/QUEUE.md) is the only selection. Avoid other shadow work queues. In particular, avoid `work/features/`, `work/audits/`, `work/plans/`, permanent per-agent work dumps without showing why existing types fail.
6. **Preserve safely and honestly.** Do not mass-move or delete unknown files; don't mark Done just to clear the backlog; do not claim unrun checks passed.
7. **Code internals belong to code owners.** This guide should not be used to force a source package layout.

## 8. Inspected tree snapshot (dated evidence, not a second status index)

The [21 November structural audit](https://github.com/DenisSkulovic/offscreen-rpg/blob/af30d67c9c1eb73f9d240e16917b1a0cfc65f58d/REPOSITORY-STRUCTURE.md#8-inspected-tree-snapshot-dated-evidence-not-a-second-status-index) is historical evidence (original inspected tree: `0025370d5859c50c4dae53b7aff9fdfe616bde69`). It is not a current inventory or deletion authority. Measure the actual current Git tree and inspect owners, inbound references and unique evidence when auditing a zone.

## 9. Specialized references

| Need                                          | Detailed owner                                                                                                                 |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Development lifecycle and branch choreography | [WORKFLOW.md](WORKFLOW.md) · [Implementation coordination](.agents/references/coordination.md)                                 |
| Work items, states and selection              | [Work items](WORKFLOW.md#work-items) · [work layout](work/README.md) · [QUEUE](work/QUEUE.md)                                  |
| Design proposals                              | [Design practice](.agents/rules/design.md)                                                                                     |
| Issues: planning, execution and closure       | [Issue workflow](.agents/skills/issue-workflow/SKILL.md) · [planning](.agents/references/planning.md) · [ledger](work/ledger/) |
| Documentation integrity, staleness and guards | [documentation rule](.agents/rules/documentation.md) · [repository maintenance](.agents/references/repository-maintenance.md)  |
