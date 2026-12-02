# HOR-D01 | Human Readability Foundation

**Standing:** owner-selected evolutionary investigation, 2026-12-02. **Entry:** main `eb79e7a30439c932dbbffd7b1926fa7bbafab39f` (published source). **Design owner:** ChatGPT or owner-assigned planner. **Next review:** source-grounded visual specimens, concrete formatter/lint pipeline and migration/renewal boundary for owner ratification. **Not ratified, not implementation-ready, not commissioned.** [Undertaking](../../../undertakings/open/human-ownership-renewal/UNDERTAKING.md) · [overview](../../../undertakings/open/human-ownership-renewal/OVERVIEW.md).

**Proposed E1 decision candidate:** [E1.md](E1.md), including the reported pilot receipt, selected layout rules and explicit remaining proof gates. Awaiting owner ratification; construction not commissioned.

## Programme dependency correction (2026-12-02)

Order: frozen-source consolidation on main, then owner-led [HOR-D02](../legacy-source-retirement/README.md#sequence-update-2026-12-02-source-consolidation-precedes-owner-led-inventory) inventory, then readability. Owner direction: [HOR-D02 Legacy Source Retirement](../legacy-source-retirement/README.md) precedes all D01 source construction and formatting. Retain the prototype and proposed style; rebaseline eligible source after D02 acceptance on main. No style ratification inferred from publication. This supersedes any earlier allowance for construction before retirement.

## E1 target

One durable, humane source standard and mechanically enforceable formatting pipeline for the maintained codebase. A reusable compact module-renewal contract enables owner-selected Composer to improve human scanability without redesigning accepted behavior. Mechanical formatting must land before the broad semantic renewal campaign. Do not turn every module into its own Design.

## Observed baseline

At the entry SHA: `.editorconfig` uses two spaces (Python four); `.prettierrc.json` sets singleQuote and proseWrap, so two-space indentation and default print width remain. Root `package.json` pins Prettier 3.9.7, ESLint 10.10.0 and typescript-eslint 8.70.0. `eslint.config.mjs` protects architectural boundaries; `eslint.quality.config.mjs` adds opt-in quality checks. `scripts/repo-tools/changed-code-quality.mjs` checks changed TypeScript files, not semantic narration. `.githooks/` contains only `commit-msg`; `.vscode/settings.json` was absent at the checked revision. Existing [craftsmanship rules](../../../../.agents/rules/code-quality.md) already require scan-first narration and semantic blank lines and prohibit blanket indentation migration without an explicit decision. `apps/worker/src/bootstrap/main.ts` and `relay-custody.ts` are concrete initial specimens, not a representative whole-tree audit.

## Decisions to settle (compact evolutionary design)

- Propose literal tabs displayed at four columns for eligible JS/TS and a 100-column preferred width; compare actual specimens and ratify before changing policy. Preserve language-specific rules for Python, YAML, Markdown, templates and other sensitive formats. Determine exact include/exclude globs and generated/immutable sources; account for multiline literals, JSX text, directives and special comments.
- Define semantic whitespace, import grouping without unsafe reorder (side-effect imports/circular initialization), top-level spacing, readable branching, phase narration and meaningful names. Comments explain the operation, ordering and nonobvious failure/invariant; no blanket comment count or restatement. Clarify permissible local helper extraction vs architectural changes.
- Inspect actual installed/pinned tooling, workspace/CI/hook integration, formatter exclusions and compatibility. Select minimal deterministic format and autofix rules; evaluate ESLint Stylistic or an equivalent only if it supports the pinned ESLint and does not fight Prettier. Separate layout-only fixes from behavior-affecting fixes. Provide an idempotent pipeline with explicit checks of relevant parser/AST or token equivalence and string/text preservation. Prove a second pass is a no-op, negative fixtures reject violations, and no existing architectural lint rule is weakened.
- Design editor save settings, check-only staged snapshot hook (no broad reformat or restaging partially staged files), changed-file check and CI integration consistent with current branch/quality policy. Editors are convenience, not authority. Decide how to handle existing debt and prevent avoidable expensive hooks or repeated full-tree scans. Verify local hook installation limitations and CI bypass boundaries.
- Provide exact scope inventory and isolated migration sequence: pilot, overlap/convergence gate, source-only formatting commit, blame-ignore reference, affected checks and safety exclusions. Preserve historical proof at its actual SHA; revalidate affected contracts when required. No runtime, migration, schema or generated artifact rewrite merely for aesthetics.
- Define one concise Composer execution template for selected module paths: read current rules and relevant local contracts/callers/tests, preserve stable public surfaces and guarantees, improve scan-first narration and layout, make modest source-local restructuring only within agreed seams, review diff and run focused checks, report changed files/coverage/remaining risks. Stop for uncertain semantics, cross-package changes, authority or transaction boundaries. No new Design or committee for ordinary settled-contract cleanup.

## Required specimen and freeze criteria

Show before/after real worker bootstrap and at least one representative different source type (API, database, frontend or workflow), with explicit mechanical vs narrative changes and untouched semantic boundaries. Inspect current source and existing tool/CI/hook ownership, quantify eligible inventory and excluded categories at reviewed SHA, demonstrate pilot evidence and alternatives, define proposed canonical policy/config changes, measurable acceptance and remaining gates. Owner ratifies the chosen style/automation and migration scope only after the visual briefing. Use proportionate evolutionary review; no material-new-architecture ceremony unless a real architecture decision emerges.

## Construction intent (not packets or commission)

Candidate Changes: formatting foundation/pilot, isolated mechanical migration once overlap settles, then bounded module renewal batches under settled contracts. Normal worktree, join, proof and acceptance policy applies. The permanent rule owner is `.agents/rules/code-quality.md`; keep existing tooling owners instead of creating parallel format or quality systems. Refresh source at dispatch. No code change, installation, paid model call or native verification is authorized by this dossier.
