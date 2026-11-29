# Structural atlas | operating surfaces and loading topology

**Evidence:** lean source snapshot `de6417da7a035f06bd18c9da35e368b1e84567a1`; pushed dossier verified at `22a57049b7f92e7d59d55d224a5257dbaeea54a7`. The two-commit comparison changes only the API Foundation and harness dossiers, their catalog and `packages/README.md`; existing harness source is unchanged. Local client versions, effective context and worktrees are not observed. All measurements are static. This is investigation evidence, not a selected policy.

## 1. Different graphs, different meanings

The [file register](INVENTORY.md) records 119 dedicated files. This atlas uses 116 Markdown/MDC files from those directories (excludes the Cursor hook configuration and two JS hook files) plus 17 root and work-routing Markdown files: 133 nodes and 1,015,815 source bytes. The 17 are `AGENTS.md`, `CHATGPT.md`, `CLAUDE.md`, `WORKFLOW.md`, `REPOSITORY-STRUCTURE.md`, `ENGINEERING.md`, `README.md`, `STATUS.md`, `ROADMAP.md`, `.github/copilot-instructions.md`, `work/README.md`, `work/QUEUE.md`, `work/WORK-TAXONOMY.md` and the four `work/{designs,changes,tasks,undertakings}/README.md` files.

| Graph | Meaning | Appropriate proof |
| --- | --- | --- |
| Navigation | Markdown links between documents | Static graph, link/anchor checks |
| Required reading | Conditional or unconditional instructions to load a particular owner/section | Inspect role and task routes; run representative client trials |
| Authority | Which policy defines a decision; which documents merely summarize or explain it | Semantic owner and transfer audit |
| Client discovery | Imports, native skill/agent metadata, rule globs, always-on settings | Installed-version documentation and actual client smoke tests |
| Enforcement | Commands, hooks, locks and permission boundaries | Inspect executable semantics, discriminating fixtures, actual authorized proof |

Never interpret a navigation link as a mandatory read or authority edge. A reciprocal link can be helpful. Multiple normative owners with differing conditions can be dangerous even when no link exists between them. A native agent with no Markdown backlinks may still be discoverable.

## 2. Navigation topology

Exploratory scan: traverse all included `.md` and `.mdc` files, excluding this new dossier; strip fenced blocks and inline code, match inline local Markdown links, remove fragments, normalize relative paths, resolve directory links to an existing README, discard same-file edges and deduplicate source/destination pairs. This approximate scan does not recognize all Markdown syntax, raw path references, imports, external SHA links or validate headings. It is not a second production wiki parser or a migration manifest. The existing link checker remains authoritative for its own coverage.

| Measure | Count |
| --- | ---: |
| Core nodes | 133 |
| Directed core edges | 531 |
| Reciprocal pairs | 78 |
| Nontrivial strongly connected components | 2 (57 and 2 nodes) |
| Core reachable from AGENTS, including itself | 75 |
| Scanned Markdown/MDC files in lean snapshot | 600 |
| Outside-core pages with inbound links into core | 86 |
| Unique outside-to-core edges | 178 |

Strongly connected means that each member is reachable from every other member; it does not imply a required read cycle. The largest component includes root entry/workflow/structure/status, both model policies, design/planning/verification/dispatch standards, knowledge index, skill routes and work catalogs. Six core nodes have no internal inline-link edges: three Cursor native agents (`design-challenger`, `test-strategist`, `failure-localizer`), two always-on Cursor rules (`local-infra-unblock`, `reply-tldr`) and Copilot instructions. Their separate discovery surfaces explain why link-based reachability alone is an inadequate completeness test.

```mermaid
flowchart TD
  A[Root entry] --> W[Workflow and taxonomy]
  A --> H[Harness and roles]
  A --> S[Design planning verification standards]
  W --> S
  S --> W
  H --> S
  S --> P[Skills and templates]
  P --> S
  H --> K[Knowledge index and manuals]
  H --> C[Native client adapters]
  C --> S
  C --> A
  W --> X[Current work catalogs and packets]
  X --> W
```

Concern-level illustration of observed links, not an exact edge list or loading algorithm.

| Core target | Distinct core sources | Outside-core sources |
| --- | ---: | ---: |
| `AGENTS.md` | 26 | 6 |
| `.agents/references/planning-artifact-quality.md` | 20 | 0 |
| `REPOSITORY-STRUCTURE.md` | 19 | 4 |
| `.cursor/MODEL-POLICY.md` | 18 | 0 |
| `work/QUEUE.md` | 17 | 7 |
| `.agents/references/bounded-parent-orchestration.md` | 17 | 0 |
| `.agents/rules/target-driven-renewal.md` | 16 | 2 |
| `.claude/MODEL-POLICY.md` | 15 | 0 |
| `.agents/references/task-execution-standard.md` | 15 | 0 |
| `work/changes/README.md` | 15 | 22 |
| `WORKFLOW.md` | 14 | 3 |
| `.agents/rules/verification.md` | 14 | 5 |
| `.agents/references/change-work-unit-standard.md` | 13 | 2 |
| `.agents/references/packet-readiness-review.md` | 12 | 0 |
| `work/WORK-TAXONOMY.md` | 11 | 0 |

These are migration-risk signals, not a requirement to move the highest-degree files. For example STATUS receives 42 outside-core links, and the Change catalog receives 22. Root paths and established anchors may be worth preserving. Before any retirement, recompute exact path/heading dependents against the then-current full checkout, including scripts, templates, plain references, native metadata and historical provenance. Lean archives are incomplete by design.

## 3. Client loading and discovery

| Client | Declared entry path | Source footprint (bytes; whitespace-separated words) | Conditional/native surfaces |
| --- | --- | ---: | --- |
| Shared | `AGENTS.md` | 29,644; 3,784 | Role first reads; conditional standards |
| ChatGPT | `AGENTS.md` + `CHATGPT.md` by explicit read | 34,141; 4,337 | GitHub connector or committed ZIP; manual reads, owner-operated commands, patches |
| Claude Code | `CLAUDE.md` has `@AGENTS.md` | 30,864; 3,941 | 22 thin skill adapters, six native agent definitions, model policy |
| Cursor | root AGENTS (per repository adapter) + three `alwaysApply: true` rules | 36,609; 4,762 | 23 portable skills expected by harness; ten native agents, two conditional rules, model policy and hook |
| Copilot | `.github/copilot-instructions.md` routes to AGENTS | 504 adapter bytes | No native roster inventoried; current behavior not tested |

These figures sum file lengths, not prompt tokens or actual effective context. They exclude metadata advertisements, per-user settings, client system instructions, nested agents, conditional reads and conversation history. ChatGPT is not automatically loaded by reading a repository. The installed client version may change the mechanics. The repository's statements about Cursor and Claude discovery need independent pinned documentation and client observations before choosing a replacement.

Cursor explicit rule declarations: `execution-depth.mdc` (3,777 bytes), `reply-tldr.mdc` (2,090), and `local-infra-unblock.mdc` (1,098) are always-on. `frontend-implementation.mdc` has `apps/web/**, work/changes/*--web-*/CHANGE.md` globs and is not always-on; `project.mdc` is description-triggered and not always-on. The frontend packet glob predates the grouped `work/changes/open/<design-slug>/<leaf>/CHANGE.md` layout; actual matching and desired scope require verification. Do not assume the glob is the only activation path.

Claude's 22 skill wrappers each link to a same-named canonical skill. `task-workflow` is the sole portable skill without a wrapper. The `change-workflow` wrapper's description narrows discovery to code-bearing work while its body delegates to a canonical skill that includes documentation Changes. A missing wrapper is a static coverage gap, not proof of failed discovery. Native `.cursor/agents` and `.claude/agents` are separate from the conceptual role catalog. Their model/frontmatter/tool semantics must be checked by client, not normalized by copying one client's declarations to another.

## 4. Present role routes (not a universal preload)

| Intent | Current route | What must not happen |
| --- | --- | --- |
| Material design | AGENTS investigation depth → target-driven renewal → selected knowledge and affected contracts → candidate defense/committee | Treat legacy code as design authority or start Change construction prematurely |
| Planning | AGENTS → planner investigation → selected canonical owners and source → artifact quality + packet manual + task format → readiness | Delegate unresolved architecture or give cheap workers the complete planner corpus |
| Independent review | exact candidate/SHA → design committee or packet readiness → severity + affected source/contract/proof | Self-certify author or require unrelated future scope |
| Change coordinator | named Change and target → TASKS index → bounded parent policy + applicable client model policy → branch guard and assigned proof | Redesign, whole-repo survey, uncommissioned next Change, or leave a safe assigned join undone |
| Child task | one T-ID and exact anchors → settled contract → assigned source gate/check → short receipt | Preload whole design, spawn additional workers, run unassigned suite |
| Acceptance lead/operator | exact candidate → PROOF/Design acceptance matrix → verification and required runbooks → authorize exact local/live environment as applicable | Assume construction or a source join is full certification; infer permission from a passing test |
| Standalone operational Task | selected Task → task-workflow skill and Task catalog → exact scope/permission/runbook → evidence and retirement | Treat a check or experiment as permission to edit source or operate on foreign resources |
| Harness audit | AGENTS → harness/index → harness-audit skill → applicable client and source references | Change gameplay, add retrieval vendors or make static claims about actual client behavior |

The repeated first-read tables in AGENTS, WORKFLOW, HARNESS and client adapters are observed routes, not separate authorities. Some steps link to a specific heading, others to whole pages. The target must choose a direct sufficient route and preserve permission, evidence and stop semantics. Role loading is independent of client selection.

## 5. Tool and transport interfaces

| Existing surface | Observed interface / consequence |
| --- | --- |
| `scripts/check_docs.py` | Scans root, `.agents`, `.claude`, `.cursor`, `.github`, open work and selected other docs; checks paths/headings. Does not prove policy or native discovery. |
| `scripts/repo-tools/wiki-core/route.mjs` | `routePages()` adds `.agents/rules` and `.agents/references` to maintained pages; changing their location requires review of retrieval coverage. |
| Portable `WIKI-INDEX.json` | Actual lean snapshot: 2,211 sections, 275 distinct paths. Includes 26 `.agents` paths (rules/references only), no `.cursor` or `.claude` paths. Includes AGENTS/CLAUDE, not CHATGPT, WORKFLOW, REPOSITORY-STRUCTURE, HARNESS or knowledge index. The source ZIP does include these files. Indexed discovery and source availability are not the same. |
| `scripts/repo-tools/chatgpt-snapshot.mjs` and `chatgpt-snapshot-knowledge.mjs` | Committed source transport, default required portable index, lean/full profiles, classified omitted links; no dirty local source included. Reuse the current mechanism. |
| `scripts/repo-tools/maintenance-core.mjs` | Explicit root paths, `.claude`/`.cursor` exclusions and special `.agents/README.md` handling; review before changing paths or lifecycle semantics. |
| `scripts/repo-tools/wiki-core/change-guard.mjs` | Contains `.agents/`-specific recognition in planning checks; migration of owner directories or packet shape needs source-level impact review. |
| `scripts/repo-tools/change-branch-guard.mjs` and `change-lifecycle.mjs` | Operational branch and join surfaces, distinct from prose navigation. Preserve actual lock, isolation and retirement behavior; inspect exact interfaces before implementation planning. |
| `.cursor/hooks.json` → `.cursor/hooks/model-budget-guard.cjs` | Declares fail-closed `subagentStart`; code permits Auto and exact Composer 2.5 Standard variant, optionally exact Grok variants with environment opt-in; malformed/missing inputs denied. It does not control parent selection, task suitability or billing. Actual hook installation/dispatch NOT RUN. |
| `pnpm repo:brief`, `repo:retirement`, `repo:maintenance`, `repo:code-health`, `repo:cursor-usage`, wiki commands | Existing discovery, diagnostics and lifecycle evidence routes; no new persistent harness tooling selected. |

Direct local links: [wiki routing](../../../../scripts/repo-tools/wiki-core/route.mjs), [snapshot runbook](../../../../docs/runbooks/chatgpt-design-snapshot.md), [maintenance](../../../../scripts/repo-tools/maintenance-core.mjs), [Cursor hook](../../../../.cursor/hooks/model-budget-guard.cjs), [package scripts](../../../../package.json). Tool tests and installed-client smoke tests have not been executed in this investigation.

## 6. Architectural implications (hypotheses)

- Separate canonical policy, reader-specific routes, explanatory cross-links and native discovery. Do not optimize away useful links merely to eliminate graph cycles.
- Retain stable root entrypoints and established operational contracts where justified. A relocation is a semantic transfer plus compatibility problem, not a folder rename.
- Preserve the role/client/skill separation. The universal policy cannot depend on whether a vendor supports native subagents.
- Consider explicit knowledge routing because the current portable wiki index is not a harness-wide discovery index. First test whether a compact direct route is sufficient; do not select another retrieval engine from this result.
- A smaller always-on entry is a measurable design goal, not a hard byte quota. Role-specific context must still preserve safeguards and complete assigned work.

See [semantic ownership audit](OWNERSHIP-AUDIT.md) for the concrete first policy collisions. A final semantic transfer map, full checkout backlink inventory and real client proof remain outstanding.
