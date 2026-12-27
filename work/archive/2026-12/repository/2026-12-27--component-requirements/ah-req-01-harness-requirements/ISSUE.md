# AH-REQ-01 | The coding-agent harness has a target requirement set and specification tests

**Type:** Documentation
**State:** Done

**Standing:** Set accepted; first conformance batch done (every machine-checked statement passes). Inspection conformance and the linter selection remain.
**Parent:** [Component requirements](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, in conversation

## Outcome

The coding-agent harness (root `AGENTS.md`, `.agents/` and the client adapters) has one requirement set, [.agents/REQUIREMENTS.md](../../../../../../.agents/REQUIREMENTS.md) (prefix `AH`), and [specification tests](../../../../../../.agents/test/harness.check.ts) for every statement a machine can check, run by `pnpm docs:check` in the documentation CI workflow.

## Requirements

- **Kind of change:** requirements change (specification only). No rule, skill, guide or adapter changes here; a statement the harness does not meet is `(not built)` and its test is a `todo`.
- **Sources:** [AGENTS.md](../../../../../../AGENTS.md), [agent rule layers](../../../../../../REPOSITORY-STRUCTURE.md#agent-rules-live-in-layers), [HARNESS.md](../../../../../../.agents/HARNESS.md), [process model](../../../../../../WORKFLOW.md), the owner's direction in conversation that recorded standards follow mainstream industry convention (AH-27).
- **Industry basis:** the [AGENTS.md format](https://agents.md/), the [Agent Skills specification](https://agentskills.io/specification) (name and description rules, 500-line body), the Claude Code and Cursor documentation on memory, skills, subagents and rules, docs-as-code.

## Owner decisions (in conversation)

| #   | Decision                                                                                                                                                                                   | Statements   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| D1  | Scope is everything coding-agent related: `AGENTS.md`, `.agents/`, `CLAUDE.md` and the other client adapters.                                                                              | Opening line |
| D2  | Always-loaded instructions are limited to 200 lines. Sizes are also measured and warned about, preferably by a conventional, maintained tool rather than a script of our own.              | AH-33, AH-35 |
| D3  | Product content leaves the harness. Whatever must bind an agent stays binding: it lives in its owning specification, which binds through the requirements law, and the routing reaches it. | AH-28        |
| D4  | The harness's own standards are aligned with convention in this issue.                                                                                                                     | AH-9, AH-10  |
| D5  | Delete the always-on Cursor rule `reply-tldr.mdc`.                                                                                                                                         | AH-21        |

## Conformance done

- Deleted `.cursor/rules/reply-tldr.mdc`. Renamed `.cursor/agents/researcher.md` and `reviewer.md` to their agent names. Pinned the Cursor `design-reviewer` and `test-strategist` to Composer 2.5 Standard, which the Cursor policy permits, and listed them in its roster. Fixed both `design-reviewer` agents' link to the `design-review` skill.
- Quoted the five frontmatter descriptions that were not valid YAML; synced the `component-requirements` adapter description.
- Replaced "Offscreen RPG" with Storyhand across the harness; `CLAUDE.md` no longer says "in-game".
- Every rule and reference opens with **Owns:** and **Does not own:**; every knowledge guide with **For:**.
- Product content: `rules/storyteller.md` became the [storyteller-tuning](../../../../../../.agents/skills/storyteller-tuning/SKILL.md) skill (a procedure, with a Claude adapter); its creative-neutrality section and the dead pinned link are replaced by links to the product. `rules/domain-design.md` lost its "Shared domain invariants" section, which restated the product and contradicted it ("its core is D&D checks" against the vision's optional rules family); it now links the product and system owners. `rules/spending.md` lost the deposit date and the implementation requirements that [financial integrity](../../../../../../docs/system/financial-integrity.md) already states. Product rules in `story-experience-design` and `transactional-correctness-review` became links to their owners.
- `.github/copilot-instructions.md` is a pointer to `AGENTS.md`, without restated policy.
- **One owner (AH-26), first pass:** the structure gate is stated once, in [code quality](../../../../../../.agents/rules/code-quality.md#structure-gate); `AGENTS.md` keeps a summary with the binding prohibitions, `git-lifecycle.md` keeps only the merge procedure, and the copies in `HARNESS.md`, `verification.md` and `coordination.md` are gone. The construction principles (simplification authority, abstractions, one owner per fact) are stated once, in `AGENTS.md`; `decision-rights.md`, `code-quality.md` and `review-policy.md` link them. The review section of `AGENTS.md` is a summary of [review policy](../../../../../../.agents/rules/review-policy.md). The layer table in `REPOSITORY-STRUCTURE.md`, which listed a nonexistent `.agents/roles/`, is replaced by a link to this set. `AGENTS.md` went from 158 to 146 lines.
- **One vocabulary (AH-13), first pass:** severities are Critical, High, Medium and Low everywhere; session records are "session minutes" everywhere, and the rule no longer contradicts itself (index versus listing) or the coordination procedure (write as you go); `CHANGE.md`, `TASKS.md` and `work/changes/` are replaced by `ISSUE.md`, `SUBTASKS.md` and the current `work/` layout; "planner role", "test author" and "design owner" are replaced by tech lead, test lead and designer; design review records are `reviews/design-review-NN.md`, as they exist; the gate before planning names component specifications too.

- **Second pass.** Developer duties are owned by the [implementation skill](../../../../../../.agents/skills/implementation/SKILL.md): `planning.md` links it and both developer agents are thin pointers with only their client's model rules (the Cursor developer had dropped tests-first). The order of work is defined in `WORKFLOW.md`; `verification.md` keeps only its test rules. Retirement and coexistence each have one owner. One verdict set for every review, owned by [review policy](../../../../../../.agents/rules/review-policy.md#verdicts) after GitHub's review states: Approved (optionally with conditions), Changes requested, Needs owner decision, Not reviewed; it replaces PASS/REVISE/EVIDENCE-GATED/CONSULTATION and READY/READY WITH LIMITS/BLOCKED BY PLANNING/UNVERIFIED/NOT AUTHORIZED; subtasks use Ready, Blocked and Done, and Blocked is a flag everywhere. Every skill description now opens with its trigger ("Use when …") and names the adjacent skill it is not for (AH-16, AH-17); agnix AS-020 is clear. The `component-requirements` industry basis moved to a supporting `references/` file (AS-021 clear). agnix excludes `content/`, the product Storyteller's runtime skills.

- **Third pass.** Source-owned versions removed from the stack rules (they point at the workspace catalog), with the stale claim that Usage keeps its own `Db`/`Tx` aliases. `HARNESS.md` describes what Codex and Copilot actually read, lists Cursor's agents and hook, and names every client in the loading check.

- **Fourth pass (owner: follow the recommendations).** Cursor's `careful-engineer` implements only and follows the implementation skill; independent review is `boundary-reviewer`'s. The recruiter and new-engineer orientation moved from `CLAUDE.md` into `AGENTS.md`, so every client receives it. The convention departures (AH-27) are recorded below with a recommendation each and are not yet changed.

## Handoff

- **AH-35 linter:** agnix 0.62.0 selected after a local trial (0.3 s over the repository; catches invalid frontmatter as an error; its size rules CC-MEM-014 and CC-MEM-015 come from the Claude Code memory documentation). Root dev dependency pinned exactly, its checksum-verified binary download allowed in `pnpm-workspace.yaml` `allowBuilds`, configured in `.agnix.toml`, run by `pnpm agents:lint` inside `pnpm docs:check`. It replaces this set's own AH-14 test. Remaining warning: the `component-requirements` skill body is about 5125 tokens (AS-021); 40 info messages say skill descriptions lack a when-to-use trigger (AS-020, the same finding as AH-16). Disabled: XP-008 (Cursor reads `AGENTS.md` natively).
- **Inspection conformance remaining** (not machine-checked):
  - AH-26 one owner: no known material duplicate remains; requirements-integrity blocking is stated by its owner (`AGENTS.md`) and classified by review policy, which is not duplication.
  - AH-13 one vocabulary, still open: the `change/` branch prefix for issue branches (convention departure for the owner).
  - AH-12 roles: developer, utility worker, evidence runner and failure localizer are not yet named in `roles.md`.
  - AH-19 adapters: `.cursor/rules/execution-depth.mdc` (the VERIFY/PATCH/INVESTIGATE depths) and `local-infra-unblock.mdc` still hold Cursor-only policy; `CHATGPT.md` holds only read-only delivery mechanics, which is adapter content.
  - AH-27 departures for the owner to keep or retire, one by one: extra commit types and trailers, long-lived epic branches with a file-lock merge, B/D/A tiers instead of RFC 2119 words, local verdict vocabularies, in-repository issue tracking.
  - AH-25: no fresh-session loading check has been recorded for any client since these changes; it is owed before this issue closes.
- **Verification:** `node --test docs/test/*.test.mjs .agents/test/*.test.mjs`: 53 PASS, 5 todo (the docs set's own), 0 FAIL; the harness suite alone 19/19 PASS. `pnpm agents:lint`: 0 errors, 0 warnings. Link check of the harness: PASS. `pnpm check:structure`: PASS. `pnpm docs:check` as a whole: FAIL at its first step from broken links outside the harness that predate this issue (see DOC-REQ-01).

## Convention departures (AH-27), recommendations

- Extra commit types and trailers: keep only Conventional Commits types and standard Git trailers.
- Long-lived epic branches with a file-lock merge: prefer short-lived issue branches merged to `main`.
- B/D/A rule tiers: map to RFC 2119 MUST / SHOULD / MAY.
- `change/` issue-branch prefix: use the issue type (`feat/`, `fix/`, `docs/`).
- In-repo issue tracking: keep (no external tracker is available to every client), stating the reason in `WORKFLOW.md`.

## Scope

- **In scope:** the requirement set and its specification tests, as the Outcome states.
- **Out of scope:** changes to production or harness source; each unmet statement is `(not built)` and owned by its own conformance issue.

## Specification impact

| Specification | Disposition | Evidence or decision                                 |
| ------------- | ----------- | ---------------------------------------------------- |
| Product       | Unchanged   | No product behavior                                  |
| System        | Unchanged   | Rules cited as sources keep their statements         |
| Component     | Changed     | The unit's requirement set, written by this issue    |
| Related pages | Changed     | The component requirements epic lists the unit's set |

## Plan

Write the set unit by unit, then its specification tests, then record the conformance findings in this record.

## Verification plan

- **Acceptance criteria:** every machine-checkable statement has a passing specification test; every other statement is marked inspection or `(not built)`.
- **Checks:** the unit's specification tests and `pnpm docs:check`.

## Footprint

Documentation and specification tests only; counts are in `git log` for the branch.

## Progress

See Conformance done and Handoff above; the remaining work is the inspection conformance and the linter selection.
