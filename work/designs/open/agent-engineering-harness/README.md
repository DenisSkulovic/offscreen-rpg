# AEH-D02 | Sustainable evolutionary development

**Status: CANDIDATE. Not active; awaiting independent review and owner ratification.** This is the E2 evolution of the [accepted E1 harness](../../archive/README.md), which is now archived. It is part of the [Human Ownership Renewal](../../../undertakings/open/human-ownership-renewal/OVERVIEW.md) standards-and-tooling track. It is not a new undertaking.

- **Baseline:** main [`c261975110bb07c2f7796b2bd25c3385c97ab659`](https://github.com/DenisSkulovic/offscreen-rpg/commit/c261975110bb07c2f7796b2bd25c3385c97ab659).
- **Worktree:** `investigate/harness-sustainable-evolution`.
- **Scope:** read-only investigation and candidate preparation. No product source was changed, and no shared rule is changed until ratification.
- **Proposed entry file:** [AGENTS.candidate.md](AGENTS.candidate.md).

## 1. Diagnosis

The owner has demolished large parts of the system three times in a month. Census evidence: production source fell from 119,609 lines to 16,306, then grew back to 78,665 lines in four days. Story Play alone went from 0 to 24,885 lines in about two days. Tests passed and reviews passed throughout. The harness already contained the right ideas: replacement first, the tired-engineer test and growth control. They did not change the outcome because of these causes:

| # | Cause in the harness | Evidence |
| --- | --- | --- |
| C1 | **Removing code needs approval; adding code does not.** Every simplification of an approved design, plan or contract needs explicit owner approval (`AGENTS.md`, simplification authority, 2026-12-05). Adding machinery inside an approved plan needs none. So any generality a design speculates becomes protected authority. | Central convergence "selected into E1" a structured `text`/`object` terminal and a "host-neutral, both hosts" turn core ([portfolio-convergence](../../committee/foundation-wave-iv/portfolio-convergence.md) lines 18, 34, 38). Production uses only `{tool}` (`story-play/src/writing/compose.ts:209`). 10 Agents exports have no production consumer.* |
| C2 | **The severity table rates avoidable complexity as Medium: "record and defer", never blocking.** A later paragraph calls unjustified growth High, but the table is the part reviewers apply. | [review-policy.md](../../../../.agents/rules/review-policy.md) MEDIUM row. Results: a duplicated attempts counter (`run-turn.ts:110` and `outcome.ts:100`), context caps checked in three layers, and size caps checked in both `run-turn` and the workflow.* |
| C3 | **Tasks are split by fixed file lists so they can run in parallel.** The card gives "May write: exact paths", "Read: 2–5 anchors", "Algorithm: settled recipe", "Do not redesign", and "A construction task may have none [checks]". A worker cannot see or change the whole mechanism, so each file grows its own guard for a shared invariant. | [task-execution-standard.md](../../../../.agents/references/task-execution-standard.md), [packet-design-manual.md](../../../../.agents/references/packet-design-manual.md) §3, [implementer agent](../../../../.claude/agents/implementer.md) (`maxTurns: 20`). 39 packets use `May write`; for example [DOM-E3-03 TASKS](../../../changes/open/story-play-reconstruction/dom-e3-03-erasure-and-paid-steps/TASKS.md). |
| C4 | **The agents that design cannot measure, and the agents that measure cannot redesign.** Designs and plans are often written in read-only ChatGPT sessions with no lint, Knip or tests. Adjacent parts of one subsystem are designed in parallel (AGT, CAP, CTX, SKL, TOOL and LLM for the agent runtime), then merged by committee, and merging keeps the union of their capabilities. | [CHATGPT.md](../../../../CHATGPT.md) "read-only setup"; [designs catalog](../../README.md): 34 open designs. |
| C5 | **Quality is a written self-measurement duty, and the sensors are switched off.** The ~900-word structural-growth section asks the author to measure and justify their own growth by hand, and it explicitly forbids "a new analyzer". `lint:quality` (complexity 10 / depth 3 / 300 / 60 / params 4) exists but nothing runs it, and CI runs neither it nor Knip. | [code-quality.md](../../../../.agents/rules/code-quality.md) structural-growth section; `.github/workflows/code.yml`. Running the audit on main finds **1,940 violations in 387 files**: Story Play 840, Usage 237, Models 171. |
| C6 | **Retiring code costs more than keeping it.** Retirement waits until "proofs transfer": the dead mechanism's own tests must first be shown equivalent on the production path. | `executeGeneration` (538 lines, test-only) is kept because 2,956 test lines "must not be deleted until proof equivalence" (WAVE-VII-REPOSITORY-HEALTH:72,102). Production also fills five dummy policy fields with `1` for it (`generate-step.ts:414-418`).* |
| C7 | **The harness grows the way the code does.** It went from 57k to 126k words in 3.5 weeks, adding a dated paragraph for each owner correction (41 markers in the rules). It contradicts itself: C2's table against its later paragraph, C3's card against the replacement-first rule, C5's "no analyzer" against having an analyzer. | `AGENTS.md` is 3,200 words and always loaded. Words read before touching code: implementer 17.5k, reviewer 17.6k, designer 27.7k, planner 32.5k. |
| C8 | **Process records outgrow the product.** | Work records: 215k lines, **2.7×** production source. They grew by 80k lines in two days. Single TASKS files run to 6,763 words. |

\* Code facts come from the local Models/Agents evidence report `offscreen-rpg-reports/models-agents-complexity-evidence.md`, which is not tracked in this repository and was taken at `aa8ce1c12`. Census figures come from `offscreen-census-2026-12-09/SUMMARY.md`, pinned at `e7ab506e1`. That each harness cause produced a particular code defect is **inference**: the mechanism fits and appears repeatedly, but individual task histories were not traced.

**Root cause.** Every stage was locally correct and none of them owned the resulting system. Designs kept the union of options. Plans split mechanisms by file. Workers optimized their own card. Reviews checked conformance and deferred complexity. Deletion needed approval while addition did not. Nothing mechanical measured the result. Owner corrections added more prose, which agents cannot hold. The cure is to change those incentives and checks, not to write more rules.

## 2. Target operating model

**Objective:** the simplest resulting system that delivers the required behavior and guarantees. Safety, correctness, financial integrity, authorization, privacy, durability, concurrency, recovery and credible production capacity are fixed constraints. The methods are established ones, adapted rather than imported:

- deep modules and the deletion test, and the rule that a seam needs two real adapters ([mattpocock/skills](https://github.com/mattpocock/skills), MIT);
- "name three approaches; default to the direct fix" and a ratchet that only shrinks ([pelloux-guidelines](https://github.com/RemiPelloux/pelloux-guidelines), MIT);
- review that flags *Extra* and "a stated rationale never downgrades a finding" ([obra/superpowers](https://github.com/obra/superpowers), MIT);
- a short entry file that is "a map, not a manual", plus mechanical invariants ([OpenAI, harness engineering](https://openai.com/index/harness-engineering/));
- computational sensors in the agent loop, and a warning that agents raise thresholds unless forbidden ([Böckeler, sensors for coding agents](https://martinfowler.com/articles/sensors-for-coding-agents.html));
- balanced coupling, used for reviewing coupling: concepts only, because [vladikk/modularity](https://github.com/vladikk/modularity) is CC BY-NC-SA and its text is not copied.

| Stage | Today | Proposed |
| --- | --- | --- |
| Entry | 3,200 always-loaded words with 41 dated layers | [~1,300-word map](AGENTS.candidate.md): goal, seven construction rules, review stance, who decides, safety, routes |
| Design | Parallel adjacent designs, merged by committee; capabilities "selected into E1" without consumers | One design owner per subsystem. A capability enters an evolution only with a consumer in that evolution. The design states the final shape and what disappears. |
| Plan | DAG of disjoint file write sets with prescribed algorithms | Outcome cards: outcome, **owned mechanism** (package or directory), fixed constraints, what disappears, and the sensors that must be green. Algorithms are prescribed only for consequential transaction, security, financial or migration logic. Parallelism is by mechanism, not by file. |
| Build | Read 2–5 anchors, edit permitted paths, maybe no checks | Read the whole mechanism, design its final shape, edit in place, and run `pnpm check:structure` while building and before handoff. Simplifying inside the outcome is the worker's job; it is reported, not escalated. |
| Review | Conformance; complexity is Medium; simplification needs the owner | Necessity first. Introduced or retained unjustified complexity in scope is High. Prefer removing a mechanism over guarding it. Never re-flag what the sensors enforce. |
| Integrate | Manual footprint narrative | The join runs the structural gate against the **target's** baseline. Footprint is reported per package. |
| Retire | Wait for proof transfer of the dead mechanism's tests | Delete tests that only exercise the retired mechanism along with it. A guarantee missing on the production path is recorded as a production gap with an owner, not as a reason to keep dead code. |

## 3. Decisions for owner ratification

| ID | Decision | Changes existing authority? |
| --- | --- | --- |
| **D1** | Inside an approved outcome, engineers may delete generality, branches, exports and duplicate checks that have no consumer and no owner-expressed requirement, and they report it. The owner keeps product behavior, intended capabilities, contracts, infrastructure retirement and safety. If it is unclear whether something is an owner requirement, ask; do not keep it by default. | **Yes.** It narrows the 2026-12-05 simplification-authority approval requirement to behavior, contract and capability. Guard against repeating Wave V: features and infrastructure stay protected. |
| **D2** | Unjustified complexity introduced or kept by a change in its own scope is High. It is removed from the MEDIUM examples. Inherited complexity elsewhere stays Medium, recorded with its owner. | **Yes**, review policy |
| **D3** | Outcome cards and mechanism ownership replace file write sets and settled algorithms, apart from the consequential exception. The worker reads the whole mechanism. Plans name what disappears. | **Yes**, planning references and agent definitions |
| **D4** | A mechanical structural ratchet (§4). Thresholds, the suppression baseline, the Knip enforcement list and inline suppressions are owner-controlled. Agents ask; they never adjust these to pass. | **Yes.** It replaces the "no new analyzer" clause. |
| **D5** | One design owner per subsystem. No capability without a consumer in the evolution. The open agent-runtime designs (AGT, CAP, CTX, SKL, TOOL) are re-scoped under one owner at their next touch; nothing is rewritten now. | **Yes**, design method |
| **D6** | Retirement does not wait for proof transfer of the retired mechanism's own tests. It does not interfere with the ongoing Models retirement: that investigation keeps its own scope. | **Yes**, verification and retirement |
| **D7** | Consolidate the harness in place (§5). Delete superseded text rather than layering over it. | Editorial consolidation of D1–D6. No other meaning changes. |

## 4. Mechanical sensors (reuse first)

**What is proposed, all of it native or already installed:**

1. **Structural ratchet: ESLint 10.10 bulk suppressions.** No custom code. `eslint.quality.config.mjs` stops spreading the base config. It holds only the type-unaware parser, the existing six structural rules and `linterOptions.noInlineConfig: true`, so `eslint-disable` comments cannot bypass it. It covers handwritten production source (`apps/*/{src,app}`, `packages/*/*/src`), excluding tests. Inherited debt goes into a committed `eslint-suppressions.json`, which holds a count per file per rule.
2. **Unused production surface: Knip** with `--production --include-entry-exports`. Internal packages have no external consumers. Zero findings are enforced on a `-W` list of clean packages (today: `commerce/billing`, `commerce/pricing`, `foundation/config`, `web/admin`, `web/authn`). The list grows as packages are cleaned. For other packages it is diagnostic: a change must not raise the count for the package it touches.
3. **One command:** `pnpm check:structure` runs (1) and (2), taking about 5 s on main.
4. **Where it runs:**
   - in the agent loop, by instruction;
   - in a `pre-push` hook added to the existing `.githooks/`;
   - at the locked join;
   - in CI `code.yml`.

   At the join and in CI it lints against the **target's** baseline: `git show <target>:eslint-suppressions.json > $T && eslint -c eslint.quality.config.mjs --suppressions-location $T --pass-on-unpruned-suppressions`. A branch therefore cannot raise its own allowance. The join prunes with `--prune-suppressions`, so the baseline only shrinks.
5. **Change to a protected file:** project `.claude/settings.json` sets `permissions.ask` for Edit/Write on the quality config, the suppressions file and `knip.json`, and `deny` for `git push --no-verify` and `git commit --no-verify`.
6. **Subsystem totals:** `repo:footprint` gains a per-package grouping, about 10 lines, as a diagnostic for net growth and change amplification. Package coupling stays with dependency-cruiser, which CI already runs.

**Rejected, with evidence:**

- **eslint-plugin-sonarjs 4.2.3.** Tested: it is compatible with ESLint 10. At threshold 15, cognitive complexity flagged only **3 functions** beyond what cyclomatic complexity ≤10 already flags, and `no-identical-functions` found **0**. A new LGPL dependency is not justified. Revisit only if the evaluation shows a gap.
- **jscpd.** The observed duplication is conceptual (the same limit in three shapes), not textual.
- **A bespoke quality platform** of the Pelloux-script kind. ESLint and Knip cover it natively.

**Limitations:**

- No tool detects duplicated state ownership, triple-checked invariants or speculative modes. Those stay with design and review (D2, D5). Knip catches their visible residue, the surface nobody consumes.
- An agent can swap violations within one file (fix one, add one), or split a file to escape `max-lines`. Footprint per package and review cover that.
- Cursor and ChatGPT have no equivalent of the edit prompt in step 5. For them a threshold edit is caught only by review and the visible diff. Ratchet bypass by re-baselining is caught everywhere.
- Main has no branch protection, so CI on main reports after the push. The pre-push hook and the join gate are the preventive layer.
- Test code (183k lines, 2.3× production) is outside the first ratchet scope.

## 5. Harness consolidation

| Asset | Today (words) | Proposed |
| --- | ---: | --- |
| `AGENTS.md` | 3,200 | **Replace** with [the candidate](AGENTS.candidate.md) (~1,300, measured) |
| `review-policy.md` | 3,127 | **Rewrite** to ~1,300: severity table (D2), one review checklist built on necessity, depth table. Remove repeated footprint prose. |
| `code-quality.md` | 5,183 | **Rewrite** to ~2,500: the ~900-word structural-growth section becomes a ~250-word "Sensors" section (D4). Keep the tired-engineer test, TypeScript, dependency and test-boundary rules. |
| Planning references: planner-investigation (3,726), packet-design-manual (1,177), change-work-unit (2,171), planning-artifact-quality (3,358), task-execution (1,398), packet-readiness-review (2,058), packet-review-checklist (607), change-packet-profiles (571), bounded-parent-orchestration (2,553), role-orchestration (90) | 17,709 | **Merge** into one `planning.md`, ~3,000 words: outcome card (D3), mechanism ownership, parallel dispatch, readiness. Delete the other nine. |
| Skills `implementation-handoff`, `role-orchestration`, `change-workflow` | 1,783 | **Fold** into the planning route, one skill (`change-workflow`, rewritten); delete the other two and their `.claude` adapters |
| `.claude/agents/implementer.md` | ~300 | **Rewrite** the activation for outcome cards and whole-mechanism reading; keep its safety limits |
| `HARNESS.md` | 2,120 | **Trim** to ~700; delete the stale "Selected E1 evolution — not yet active" sections |
| `references/commit-history-audit-2026-11-20.md` | 535 | **Remove** from active references; Git keeps it as evidence |
| `.github/copilot-instructions.md` | — | **Correct** the stale "short AGENTS.md" claim |
| `target-driven-renewal.md` (8,377), `verification.md` (4,148), `git-lifecycle.md` (2,147), `work-authority.md` (2,097) | 16,769 | **Phase 2**, after the evaluation: apply D5 and D6 in place now (single owner, consumer rule, retirement); consolidate later, to roughly half. Safety and Git guarantees are kept word for word in meaning. |
| Knowledge packs, stack rules, Cursor rules, model policies | ~45k | **Keep.** They load on demand and are not implicated as causes. |
| Task records | TASKS up to 6.7k words | Cards ≤150 words. The direct route keeps scope and receipt in `CHANGE.md`, with no separate PROOF or SOURCE-MAP files. Watch work-record growth against production growth with `repo:footprint`. |

**Footprint estimate:**

- Always-loaded context: 3,374 → ~1,500 words (CLAUDE.md included).
- Before touching code: implementer 17.5k → ~6k; planner 32.5k → ~9k.
- Active rules and references: 64.6k → ~42k after Phase 1, and ~30k after Phase 2.
- Tooling: about +60 lines (config, hook, CI step, settings, footprint grouping) and −15 lines (the old quality config).

The figures are estimates, except that the entry file is measured.

## 6. How behavior changes

These cases use the real Agents limits code (illustrative).

- **Designer.** Today: six agent designs converge and "select" structured `text`/`object` terminals into E1 for two hosts. Proposed: the agent-runtime owner's E1 has one terminal, `tool`, because its only consumer is the Story Play writer. The others are listed as later candidates and not built.
- **Planner.** Today: T03 "May write `limits.ts`; Algorithm: `resolveTurnLimits` takes `min()` of manifest ceiling and admitted limit." Proposed: "Outcome: writer turn limits come from `WRITER_POLICY` alone. Mechanism: `agents/src/turn/` and `story-play/src/writing/policy.ts`. Disappears: the duplicate `{60,120}` and the `min()` reconciliation unless a second real source exists. `check:structure` green."
- **Implementer.** Today: a worker whose card owns `run-turn.ts` adds a local `attempts` counter beside `recorder.toolAttempts`, because `outcome.ts` is someone else's file. Proposed: the worker reads both, keeps one counter, deletes the getter that has no reader, and Knip confirms that no unused export remains.
- **Reviewer.** Today: "duplicate counter" is filed as Medium and deferred. Removing the unused terminals "needs owner approval". Proposed: both are High within the change's scope. Removing them is the engineers' call (D1), and the removals are listed in the receipt.

## 7. Safety and authority preserved

The proposal does not weaken or change any of these, all restated in the candidate entry file:

- the paid-call, secrets, deploy, destructive and protected-operation prohibitions;
- provider-free tests;
- no force-push, no switch of the primary checkout, no overwriting or stashing other work;
- a worktree per Change and locked joins;
- exact PASS/FAIL/NOT RUN reporting;
- current-state documentation;
- owner control of product intent, contracts, architecture, infrastructure retirement, spending and permissions;
- the informed-decision briefing;
- research before choosing a mechanism;
- the architecture laws.

The only authority changes are D1 to D6, each stated above for ratification.

## 8. Validation

| Claim | Result |
| --- | --- |
| The ratchet blocks a new violation, a worsened file and an inline disable; inherited debt passes; fixed debt forces a prune | **PASS.** Tested in an isolated specimen and on a copy of all `packages/*/src` from main (188 files baselined, 30 KB). An added function in `generate-step.ts` fails with exit 1. |
| The agent cannot re-baseline its way to a pass | **PASS.** After the branch re-ran `--suppress-all`, the gate against the target baseline exits 1. |
| The sensor catches the known conceptual residue | **PASS.** Knip production plus entry exports flags **all 16** test-only or unconsumed exports that the evidence report found by hand (including `executeGeneration`, `openProposalLane`, `fixtureTurnLimits` and `resolveBindings`). It finds 1,514 repository-wide; the design system's 256 need an owner ruling on whether they are library API. |
| Cheap enough for the build loop | **PASS.** Structural lint takes 3.4 s on production packages; Knip takes 1.7 s. |
| Duplicate state, triple checks and speculative modes are detected mechanically | **No.** This is the limitation in §4; review (D2) and design (D5) own it. |
| The candidate loads and routes in Claude Code, Cursor, Codex and ChatGPT | **NOT RUN.** Loading is unchanged (`CLAUDE.md` `@AGENTS.md`; Cursor and Codex read `AGENTS.md`), but a smoke test of the real client on the candidate is pending: start a fresh session in each client and ask "which file must you load to write a migration, and which command must be green before handoff?" |
| The evolved harness yields simpler code | **Unproven.** See the evaluation below. |

**Bounded comparative evaluation (needs an owner budget).** Take the next two comparable queued product Changes, excluding Models retirement work. Implement each twice from the same base and acceptance text, in separate worktrees with the same model: once under the current harness and once under the candidate. One reviewer in fresh context, blind to which arm is which, scores both. Compare:

- retained net lines per package and structural-ratchet and Knip deltas;
- new exported concepts and types;
- files touched (change amplification);
- review findings by severity;
- correctness against acceptance;
- tokens and elapsed time.

That is four implementation runs and two reviews. The owner sets the spend cap from recent usage receipts; nothing runs until it is set.

## 9. Activation sequence

1. **Independent review** of this candidate: one pass in fresh context, then one correction.
2. **Owner ratification** of D1–D7, individually if preferred.
3. **Tooling Change** (small, direct route): the quality config, suppressions baseline generated at join, `check:structure`, pre-push hook, CI step, `.claude/settings.json` and footprint grouping. Verify the gate on main and run the Claude client prompt case.
4. **Instruction migration**, published as one coherent set under the [Git lifecycle](../../../../.agents/rules/git-lifecycle.md) migration rule: replace `AGENTS.md`, rewrite review-policy and code-quality, merge the planning references, update the implementer and skills, trim `HARNESS.md`, and apply D5 and D6 in place. Running commissions keep their frozen cards until their next safe checkpoint.
5. **Comparative evaluation** within the owner's budget. Phase 2 consolidation and growth of the Knip enforcement list follow from its results.
