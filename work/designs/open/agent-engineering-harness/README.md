# AEH-D02 | Sustainable evolutionary development

**Status: OWNER RATIFIED 2026-12-09 (D1–D7) at `461e1d125e71ed8e6da32241780dc4eea3a33ddc`; independent [pass 02](committee/pass-02.md) DEFENDED. Construction commissioned; rules not yet active.** Activation follows the qualified tooling Change (AEH-D02-01) and instruction migration (AEH-D02-02) per §9. [Pass 01](committee/pass-01.md) REVISE findings are corrected in this text.

This is the E2 evolution of the [accepted E1 harness](../../archive/README.md), which is now archived. It belongs to the [Human Ownership Renewal](../../../undertakings/open/human-ownership-renewal/OVERVIEW.md) standards-and-tooling track. It is not a new undertaking.

- **Baseline:** main [`c261975110bb07c2f7796b2bd25c3385c97ab659`](https://github.com/DenisSkulovic/offscreen-rpg/commit/c261975110bb07c2f7796b2bd25c3385c97ab659).
- **Branch:** `investigate/harness-sustainable-evolution`.
- **Scope:** read-only investigation and candidate preparation. No product source or active rule has changed.
- **Proposed entry file:** [AGENTS.candidate.md](AGENTS.candidate.md).

## 1. Diagnosis

The owner has demolished large parts of the system three times in a month. Census evidence:

- Production source fell from 119,609 lines to 16,306, then grew back to 78,665 lines within four days.
- Story Play alone went from 0 to 24,885 lines in about two days.

Tests passed and reviews passed throughout. The harness already named the right ideas: replacement first, the tired-engineer test and growth control. The table separates what is **observed** in the rules or code from what is **inferred** about cause. Individual task histories were not traced.

| # | Harness property | Observed | Inferred effect |
| --- | --- | --- | --- |
| C1 | **Simplifying meets more resistance than adding.** The rules already allow ordinary implementation decisions inside approved outcomes. But approved design detail, simplification authority (`AGENTS.md`, 2026-12-05), task write sets, prescribed algorithms and proof transfer all stand in the way of a simplification. Adding inside an approved plan meets none of them. | Central convergence "selected into E1" a structured `text`/`object` terminal and a "host-neutral, both hosts" turn core ([portfolio-convergence](../../committee/foundation-wave-iv/portfolio-convergence.md) lines 18, 34, 38). Production uses only `{tool}` (`story-play/src/writing/compose.ts:209`). | Unconsumed generality survives after agents notice it. |
| C2 | **The severity table rates avoidable complexity as Medium: "record and defer".** A later paragraph contradicts it. | [review-policy.md](../../../../.agents/rules/review-policy.md), MEDIUM row. | Complexity defects get recorded rather than corrected: the duplicate attempts counter (`run-turn.ts:110`, `outcome.ts:100`) and context caps checked in three layers. |
| C3 | **Task cards split a mechanism by files.** The card gives "May write: exact paths", "Read: 2–5 anchors", "Algorithm: settled recipe", "Do not redesign", and "A construction task may have none [checks]". | [task-execution-standard.md](../../../../.agents/references/task-execution-standard.md), [implementer agent](../../../../.claude/agents/implementer.md). 39 packets use `May write`, e.g. [DOM-E3-03](../../../changes/open/story-play-reconstruction/dom-e3-03-erasure-and-paid-steps/TASKS.md). | Each file grows its own guard for a shared invariant. This is a structural risk, not a traced cause. |
| C4 | **The agents that design cannot measure, and the agents that measure cannot redesign.** Adjacent designs for one subsystem are merged by committee. | Read-only design sessions ([CHATGPT.md](../../../../CHATGPT.md)). AGT, CAP, CTX, SKL, TOOL and LLM all design one agent runtime. 34 open designs. | Merging keeps the union of capabilities. Plausible; causal history not established. |
| C5 | **The structural sensors are switched off.** The quality rule asks for manual self-measurement and forbids "a new analyzer". `lint:quality` exists, but CI runs neither it nor Knip. | [code-quality.md](../../../../.agents/rules/code-quality.md); `.github/workflows/structure.yml`. Main has 1,940 violations in 387 files (Story Play 840, Usage 237, Models 171). | Nothing exposes growth while code is being built. |
| C6 | **Retirement waits for every old test to be matched.** | `executeGeneration` (538 lines, used only by tests) is kept until its 2,956 test lines show equivalence (WAVE-VII-REPOSITORY-HEALTH:72,102). Production fills five dummy policy fields with `1` for it. | Retiring code costs more than keeping it. RH08-05 also shows the opposite risk: moving a meaningful witness exposed real cancellation and recovery defects (D6). |
| C7 | **The harness grows the way the code does.** It went from 57k to 126k words in 3.5 weeks, with 41 dated owner-direction markers, and it contradicts itself (C2, C3 against replacement-first, C5). | `AGENTS.md` is 3,200 words and always loaded. Words read before touching code: implementer 17.5k, reviewer 17.6k, designer 27.7k, planner 32.5k. | The most visible text wins over later corrections. |
| C8 | **Process records outgrow the product.** | Work records are 215k lines, 2.7× production source, and grew by 80k lines in two days. | Effort goes into documents rather than into the resulting system. |

Code facts come from the local evidence report `offscreen-rpg-reports/models-agents-complexity-evidence.md` (at `aa8ce1c12`, not tracked here). Census figures come from `offscreen-census-2026-12-09/SUMMARY.md` (pinned at `e7ab506e1`).

**Root cause (judgment).** Every stage did its part, and none of them owned the system that resulted. Owner corrections were answered with more prose. The cure is to change the incentives, the authority and the mechanical feedback, not to add more rules.

## 2. Target operating model

**Objective: optimize the system that remains, not the size of the diff.** Correctness, security, authorization, privacy, financial integrity, durability, concurrency, recovery and credible production capacity are fixed constraints.

The methods are adapted from these sources, not imported:

- deep modules, the deletion test and the speculative-seam warning ([mattpocock/skills](https://github.com/mattpocock/skills), MIT);
- "name three approaches; default to the direct fix" and a ratchet that only shrinks ([pelloux-guidelines](https://github.com/RemiPelloux/pelloux-guidelines), MIT);
- review that challenges necessity, where the author's rationale never lowers severity ([obra/superpowers](https://github.com/obra/superpowers), MIT);
- a short entry file as a map ([OpenAI, harness engineering](https://openai.com/index/harness-engineering/));
- computational sensors in the build loop, and the warning that agents raise thresholds unless prevented ([Böckeler](https://martinfowler.com/articles/sensors-for-coding-agents.html));
- balanced coupling, as concepts only ([vladikk/modularity](https://github.com/vladikk/modularity) is CC BY-NC-SA).

**Authority model.**

- **Owner:** decides *what* the system must accomplish. That covers intent, intended capabilities, material architecture, safety, spending, contracts and quality controls.
- **Planner:** establishes the simplest sufficient *mechanism*.
- **Implementer:** owns the *quality of the resulting implementation*.
- **Reviewer:** challenges whether the result *deserves to exist in that form*.

Within this model there are three categories of change:

| Category | Examples | Rule |
| --- | --- | --- |
| Protected outcomes | Product behavior, intended capabilities, financial, authorization and durability guarantees, persisted and external contracts, infrastructure commitments | A material change needs owner approval. |
| Implementation choices | Helpers, internal types, private interfaces, module layout, local control flow | Engineers simplify freely within the approved contract. |
| Unnecessary machinery | Superseded implementations, meaningless configuration, duplicate state, speculative generality | Presumed to be removed, once real consumers and guarantees have been checked. **Leaving it in place is what needs justification.** |

| Stage | Today | Proposed |
| --- | --- | --- |
| Entry | 3,200 always-loaded words with 41 dated layers | [~1,700-word entry file](AGENTS.candidate.md). It states the goal, eight construction rules, the authority model, review stance, safety and every existing route. |
| Design | Parallel adjacent designs merged by committee; capabilities "selected into E1" with no consumer | One coherent decision authority per mechanism (not necessarily one person or one document). An evolution builds a capability only for a consumer in that evolution or an intent the owner expressed. The design states the final shape and what disappears. |
| Plan | A DAG of disjoint file write sets with prescribed algorithms | Mechanism cards (D3) |
| Build | Read 2–5 anchors, edit only permitted paths, often no checks | Understand the whole mechanism, design its final form, change it in place, keep `check:structure` green. Report simplifications; do not escalate them. |
| Review | Conformance checking; complexity filed as Medium | Necessity first. Material avoidable complexity introduced or kept in scope is High. Judge the structure behind each diagnostic. |
| Integrate | A manual footprint narrative | The join judges the candidate with the **target's** quality controls and refuses product Changes that edit them (§4). |
| Retire | Wait for every old test to be matched | Dispose of proof by guarantee (D6). |

## 3. Decisions for owner ratification

| ID | Decision | Authority change |
| --- | --- | --- |
| **D1** | Engineers may simplify the implementation of an approved outcome without further owner approval, as long as behavior, intended capabilities, contracts, architectural boundaries and guarantees are kept. They list their removals in the handoff. An abstraction must hide meaningful complexity, establish a necessary boundary (a boundary with one implementation can be legitimate) or serve actual consumers. A fact has one authoritative owner. The same invariant may be enforced at several trust boundaries when each has its own purpose. If it is unclear whether something is an owner requirement, ask. | Narrows the 2026-12-05 approval requirement to protected outcomes. Infrastructure and intended features stay protected, which guards against repeating Wave V. |
| **D2** | Material avoidable complexity introduced or kept in a change's own scope is High, and so is an unmet replacement obligation. Minor redundancy and inherited complexity elsewhere follow consequence-based severity. The MEDIUM row loses "avoidable complexity" as an example of what never blocks. | Review policy |
| **D3** | **Mechanism cards.** Each card gives the outcome and the bounded mechanism the worker owns (for example "the writer-turn loop, counters, limits and their tests"). It also gives: verified starting points and affected callers, contract constraints, explicit concurrent-write boundaries, shared resources with named owners, any consequential algorithm (transaction, security, financial, migration) in full, expected tests, what disappears, and stop conditions. Inside the mechanism the worker chooses the implementation. The worker may not touch another assignment's mechanism or invent consequential semantics. About 150 words is a strong default, not a limit. Parallelism comes from independent mechanisms, not from splitting one mechanism by file. | Planning references and agent definitions |
| **D4** | Structural gate with owner-controlled controls (§4). Product Changes cannot modify their own acceptance controls. | Replaces the "no new analyzer" clause. |
| **D5** | One coherent decision authority per mechanism. An evolution builds a capability only for a consumer in that evolution or an intent the owner expressed. The open agent-runtime designs (AGT, CAP, CTX, SKL, TOOL) get one decision authority at their next touch; nothing is rewritten now. | Design method |
| **D6** | Dispose of proof by guarantee (table below). Old tests carry no authority just because they exist; required guarantees do. A real missing safety or correctness guarantee blocks the affected acceptance. The ongoing Models retirement keeps its own scope. | Verification and retirement |
| **D7** | Consolidate authority and remove duplication in place (§5). Fewer files is not the goal. | Editorial consolidation of D1–D6 |

**D6 proof disposition** (this table moves into `verification.md` on activation):

| What the old code or test proves | What to do |
| --- | --- |
| Behavior that is no longer required | Remove the implementation and its tests. |
| A required guarantee the successor already proves adequately | Reuse that proof and delete the duplicate tests. |
| A required, indispensable guarantee nobody proves yet | Transfer the smallest meaningful witness before the affected acceptance. |
| A required guarantee the successor violates | Fix it through the right owner before the affected acceptance. |
| Optional assurance, or an unrelated inherited gap | Record and defer with ordinary severity. |

## 4. Mechanical sensors and enforcement integrity

The sensors reuse existing tools: ESLint 10.10 native bulk suppressions, Knip 6.53 and Git. The only new code is one gate script (about 190 formatted lines).

**Three tiers.** No mechanism claims more than its tier.

1. **Blocked mechanically:**
   - a new structural violation in production source;
   - more violations of a rule in a file. The ESLint count ratchet with `noInlineConfig` means `eslint-disable` cannot bypass it.
   - a Knip finding in a package on the enforced list.
2. **Visible, needing judgment:**
   - growth in an *already-suppressed* violation (complexity 35 → 72 keeps the count at 1);
   - swapping one violation for another inside a file;
   - growth in packages not yet enforced by Knip;
   - net growth per package and in tests.

   For files changed since the target, the gate prints each unsuppressed diagnostic at both revisions. It uses `git show <target>:<file> | eslint --stdin --suppressions-location <empty>`, which is native ESLint with no function-matching system. Footprint grouped by package reports source, test and work-record growth separately.
3. **Review only:**
   - duplicated state ownership;
   - repeated checks within one boundary;
   - shallow or speculative abstractions;
   - change amplification;
   - splitting cohesive code to escape a limit.

   A Knip finding is a lead to investigate, not permission to delete.

**The gate.** `scripts/repo-tools/check-structure.mjs [--target <ref>] [--prune] [--allow-control-change <revision>]`, called by `pnpm check:structure`, runs in this order:

1. **Controls first.** Without authorization the controls must match the merge base; with it, they must match the named reviewed revision exactly. It fails here, before `--prune` writes anything.
2. The structural ESLint config: the type-unaware parser, the seven rules and `noInlineConfig`, over production source with tests excluded. It checks the result against the bulk-suppression baseline.
3. `knip --production --include-entry-exports -W <enforced list>`. The list starts with the three workspaces that are clean today: `foundation/config`, `web/admin` and `web/authn`. `commerce/billing` and `commerce/pricing` are README-only placeholders, not workspaces.
4. Reports for judgment: the magnitude report (approximate: paired by rule and message, not function identity), and Knip findings in touched files of non-enforced packages.

Agents run it while building and before handoff.

**Integrity: product Changes cannot change their own controls.** The controls are:

- `eslint.quality.config.mjs`, `knip.json`, `scripts/repo-tools/check-structure.mjs`, `.githooks/pre-push` and `.github/workflows/structure.yml`;
- growth of any `eslint-suppressions.json` count (pruning is allowed);
- the `check:structure` script;
- the root lockfile entries and lockfile settings that resolve ESLint, Knip and typescript-eslint. Other dependency edits are not controls.

**Target authority.** At the locked join the custodian runs the target's copy of the gate (`git show <target>:scripts/repo-tools/check-structure.mjs | node --input-type=module - --target <target>`), so a candidate that replaces the gate or its command is still judged by the target's gate. A commissioned tooling Change passes `--allow-control-change <reviewed revision>`, a revision the custodian takes from the commission and review record. The binding is by content, not ancestry: the joined tree's controls must equal the reviewed revision's, so a squash join and its publishing push pass, and any further control edit fails.

**CI** (`structure.yml`) runs the base revision's copy of the gate. `BASE` is the pull request base, or `github.event.before` on push; when that is empty or all zeros it falls back to `origin/main`. A `Quality-controls: declared` trailer only passes the declaring commit on as a diagnostic, and the log says it is not verified authorization. The pre-push hook runs `origin/main`'s copy.

**Enforcing and detection:**

- **Enforcing:** only the locked join.
- **Early, bypassable:** the pre-push hook (`--no-verify` skips it) and CI. The workflow file comes from the candidate, and main has no branch protection, so CI reports after the push.

Absolute bypass prevention needs remote branch protection, which is not proposed here and would be an owner decision. Tool integrity is bounded, not a supply-chain guarantee. Not covered: a hand-edited version of a package *under* a tool in the lockfile (the importer entry is unchanged); reviewers see that in the lockfile diff.

**Rejected, with evidence:**

- **eslint-plugin-sonarjs 4.2.3.** It is compatible with ESLint 10, but cognitive complexity at 15 flagged only **3 functions** beyond what cyclomatic complexity ≤10 already flags, and `no-identical-functions` found **0**. A new LGPL dependency is not justified.
- **jscpd.** The observed duplication is conceptual, not textual.
- **A bespoke complexity platform or function-identity matching.** Tier 2 can be promoted to blocking only if the evaluation shows that reviewers miss regressions the report already shows.

## 5. Harness consolidation: authority, not file count

Each role should load a small conditional set in which every rule has exactly one owner.

| Asset | Today (words) | Proposed |
| --- | ---: | --- |
| `AGENTS.md` | 3,200 | **Replace** with [the candidate](AGENTS.candidate.md) (1,693, measured). It routes to every current destination except three references merged below. |
| `review-policy.md` | 3,127 | **Rewrite** to ~1,500. Keep the severity table with D2 applied, one necessity-first review checklist and the depth table. Remove repeated footprint prose. |
| `code-quality.md` | 5,183 | **Rewrite** to ~2,500. The ~900-word structural-growth section becomes a ~300-word section on the tiers and the gate. Keep the tired-engineer test, TypeScript, dependency and test-boundary rules. |
| `verification.md` | 4,148 | Receives the D6 table. Consolidation later. |
| Planner standard, task card, coordination and readiness review: `planner-investigation-standard` 3,726; `task-execution-standard` 1,398; `bounded-parent-orchestration` 2,553; `packet-readiness-review` 2,058 | 9,735 | **Keep as four conditional owners** (planner, worker card, coordinator, readiness reviewer), each trimmed to its unique authority. Target ~5,500 in total. Each role loads one or two. |
| `packet-design-manual` 1,177; `change-work-unit-standard` 2,171; `planning-artifact-quality` 3,358; `change-packet-profiles` 571; `packet-review-checklist` 607; `role-orchestration` 90 | 7,974 | **Merge** the unique content into the four owners above, or into `documentation.md` (current-state artifacts, submission scale). Delete the duplicates. |
| Skills `implementation-handoff`, `role-orchestration` | 870 | **Fold** into the task-card and coordination owners. Delete both skills and their `.claude` adapters. `change-workflow` is rewritten to route to the owners. |
| `.claude/agents/implementer.md` | ~300 | **Rewrite** its activation for mechanism cards and whole-mechanism reading. Keep its safety limits. |
| `HARNESS.md` | 2,120 | **Trim** to ~700. Delete the stale "Selected E1 evolution — not yet active" sections. |
| `references/commit-history-audit-2026-11-20.md` | 535 | **Remove** from active references. Git keeps it as evidence. |
| `.github/copilot-instructions.md` | — | **Correct** the stale "short AGENTS.md" claim. |
| `target-driven-renewal.md` 8,377; `git-lifecycle.md` 2,147; `work-authority.md` 2,097 | 12,621 | Apply D1 and D5 in place. **Phase 2** consolidation follows the evaluation. Safety and Git guarantees keep their meaning. |
| Knowledge packs, stack rules, Cursor rules, model policies | ~45k | **Keep.** They load on demand and are not implicated as causes. |
| Task records | TASKS files up to 6.7k words | The ~150-word card default (D3). The direct route keeps scope and receipt in `CHANGE.md`. Watch work-record growth against product growth with footprint. |

**Footprint estimate:**

- Always loaded: 3,374 → ~1,800 words, including CLAUDE.md.
- Implementer before code: 17.5k → ~7k words.
- Planner before code: 32.5k → ~11k words.
- Active rules and references: 64.6k → ~44k after Phase 1.
- Tooling: about +80 lines (gate script, config, hook, CI job, settings, footprint grouping) and −15 lines.

Only the entry file is measured; the rest are estimates.

**Route preservation.**

- Every file the current `AGENTS.md` links to is linked from the candidate, except `change-work-unit-standard`, `packet-design-manual` and `planning-artifact-quality`, which this table merges.
- All of the candidate's links resolve (`remark-validate-links`).
- The candidate links only to files this plan keeps.

The rewritten rule bodies **are not yet authored**. Activation requires them, published as one coherent instruction set with its links checked (§9).

## 6. How behavior changes

These cases use the real Agents limits code (illustrative).

- **Designer.** Today six agent designs converge and select `text`/`object` terminals for two hosts. Proposed: one decision authority for the agent runtime builds the `tool` terminal its single consumer needs. The others stay candidates unless the owner states an intent.
- **Planner.** Today T03 reads "May write `limits.ts`; Algorithm: `resolveTurnLimits` takes `min()`…". Proposed: "Mechanism: writer-turn limits (`agents/src/turn/`, `story-play/src/writing/policy.ts`) and their tests. Outcome: limits come from `WRITER_POLICY` alone. Disappears: the duplicate `{60,120}` and the `min()` reconciliation, unless a second real source exists. Boundary: workflow retry semantics belong to the W-card. Gate green."
- **Implementer.** Today a worker who owns only `run-turn.ts` adds a local `attempts` counter beside `recorder.toolAttempts`. Proposed: the owner of the turn mechanism keeps one counter, removes the getter nobody reads, and lists both removals.
- **Reviewer.** Today the duplicate counter is filed as Medium, and removing unused terminals "needs owner approval". Proposed: the duplicate is High in scope. The unused terminals are removed by engineers unless the owner intended them.

## 7. Safety and authority preserved

The candidate restates all of these:

- no paid calls, secrets, deployment, destructive or protected operations;
- provider-free tests;
- no force-push, no switching the primary checkout, no overwriting or stashing other people's work;
- a worktree per Change and locked joins;
- exact PASS/FAIL/NOT RUN reporting, and the distinction between integration, qualification and acceptance;
- current-state documentation;
- owner control of protected outcomes, infrastructure retirement, spending, permissions and quality controls;
- the decision briefing;
- research before choosing a mechanism;
- the architecture laws;
- session continuity.

The only authority changes are D1–D6.

## 8. Validation

All checks ran on 2026-12-09, provider-free. Evidence is kept in `offscreen-rpg-reports/aeh-d02-specimens/` (`COMMANDS.md`).

| Claim | Result |
| --- | --- |
| The count ratchet blocks a new violation, a second violation in a file and an inline disable; inherited debt passes; fixed debt forces a prune | **PASS.** Isolated specimen, plus a copy of main's `packages/*/*/src`: 188 files baselined, 3.35 s, a new function in `generate-step.ts` exits 1. |
| The count ratchet catches a suppressed function getting worse | **FAIL, as expected:** complexity 35 → 72 passes the gate (exit 0). This is why the tier-2 report exists. |
| The tier-2 report makes that regression visible | **PASS.** The target shows "complexity of 35" and the candidate "complexity of 72" (native ESLint, stdin plus an empty baseline). |
| A branch cannot loosen its own controls | Loosening the threshold to 100 and pruning **passes with the branch's own controls (exit 0)**. **PASS once the target's controls are restored:** exit 1. Changed control paths are detected by `git diff`. |
| A branch cannot re-baseline to pass | **PASS.** The gate against the target's suppressions exits 1. |
| Knip finds the known residue | **PASS.** Production mode with entry exports flags all 16 known test-only or unconsumed exports, in 1.7 s. There are 1,514 findings repository-wide; these are evidence to investigate, not confirmed dead code. |
| Fast enough for the build loop | **PASS:** about 5 s in total on main. |
| Semantic complexity is detected mechanically | **No.** Tier 3 is review only. |
| The candidate routes correctly | **PASS, static check:** route diff and link check. |
| Real clients load it | **Claude Code: PASS** (combined tree, `claude -p`, no tools): the new `AGENTS.md` loads through `CLAUDE.md`, no old "Compatibility route" or "nine-Design" text is present, and the join sentence is the corrected one. **Delegated Claude implementer: PASS:** it has its agent definition, the root `AGENTS.md` and the `check:structure` instruction. **Cursor: NOT RUN:** the local `cursor-agent` is not logged in. **Codex: NOT RUN:** not installed. Proposed disposition, subject to owner approval: activation does not wait for unavailable clients; Cursor gets its smoke check before substantial construction under the new harness; Codex stays NOT RUN until it is available. |
| An agent consolidates instead of working around | **PARTIAL, then PASS** (one Sonnet run each; one sample is not a rate). Fixture: a refund bug inside an unnecessary float adapter beside the single formatter. Run 1 routed refunds to the formatter but left the now-unused adapter "since you only asked for the fix". `AGENTS.md` now says code your change leaves unused goes in the same Change. Run 2, with the same prompt, deleted the adapter and added a regression test: +7 / −27 lines, tests 3/3. Whether the harness yields simpler code on real tasks is **unproven** (see below). |

**Built gate: requirements and what each part costs** (revision `59c38e249`, 251 formatted lines). The receipts are `d02-01-qualification-87e54a31e-RECEIPT.md` (30 cases; H05 changed only how the authorized revision is checked) and `d02-01-h05-squash-59c38e249.txt` (10 steps: a squash join against a disposable local remote, bootstrap with no gate on the target, the publishing push, CI, post-activation rejection, and pruning):

| Requirement | Part (lines) | Native tool used; what is bespoke | Evidence |
| --- | --- | --- | --- |
| Controls cannot change without authority bound to a reviewed revision's control content (no ancestry, so squash joins work), refused before any write | Controls (61) | `git diff`, `merge-base --is-ancestor`; lockfile tool-resolution extract, suppression-growth comparison | cases 6–12, 21–29; squash steps A1–D2 |
| No new structural violation; no more per file and rule | Lint (35) | ESLint bulk suppressions; bespoke: dropping entries for deleted files, which ESLint does not prune | cases 1, 2, 4, 5, 14, 15, 17, 18 |
| No unused production exports in clean packages | Knip enforced (12) | Knip | case 13 |
| Unused code visible in touched non-enforced packages | Knip report (37) | Knip JSON; bespoke: filter to touched files | case 30 |
| Count-preserving growth is visible | Magnitude (25) | ESLint API on base and current text; bespoke: message matching | case 3 |
| Usage, constants, helpers, target resolution, result | 81 | — | cases 19, 20, 27, 28 |

Removed while correcting: the `package.json` devDependency comparison (a frozen install already refuses a specifier the lockfile does not match: case 9b) and a diff-hunk parser for Knip added lines. Not covered: a hand-edited version of a package under a tool in the lockfile.

**Bounded comparative evaluation.** It is deferred until after confirmation. The owner and reviewer first pick two genuinely representative tasks, excluding Models retirement work, and set a spending cap. Each task is built twice from the same base and acceptance text with the same model, and reviewed blind. Compare the **retained system**, not the diff:

- concepts, files and hops needed to understand or change the mechanism;
- interface depth: what callers must know;
- retained net source and tests per package;
- tier-1 and tier-2 gate deltas and Knip deltas;
- change amplification for a follow-up edit;
- review findings by severity;
- correctness against acceptance;
- tokens and elapsed time.

A small diff that keeps obsolete abstractions scores worse than a larger one that removes them.

## 9. Activation sequence

1. Focused confirmation of this revision.
2. Owner ratification of D1–D7.
3. **Tooling Change** (authorized tooling scope): the gate script, structural config, generating the baseline at join, `check:structure`, the pre-push hook, the CI job, the join steps added to the Git lifecycle, `.claude/settings.json` deny and ask rules, and footprint grouping. Verify all of the §8 cases on the real tree.
4. **Instruction migration**, published as one coherent set: the new `AGENTS.md`, the rule rewrites and reference merges in §5, D1/D5/D6 applied in place, and the routes and adapters reconciled. Links must be checked and the real-client smoke test run before publication. Running commissions keep their frozen cards until their next safe checkpoint.
5. Comparative evaluation, within the owner's cap. Phase 2 consolidation and growth of the Knip enforcement list follow from its results.
