# DEV-07F / DEV-07E backend quality batch 1

**Status:** Done at source scope. Built on `change/eng-quality-continuation` (`5c498bf87`, based on main `aa8ce1c12`); independent diff review ACCEPT at `5c498bf87` with closure obligations only (complete lint JSON, size record, locked join). Squash join SHA recorded in the registers. **Scope:** the existing nineteen backend production scopes (409 files). `lint:typed` command, scope globs and CI workflow are unchanged.

## What changed

1. **26 native rules permanently enforced** in `eslint.config.mjs` (`offscreen/backend-type-aware`, +30 lines): the 24 rules measured clean plus `dot-notation` and `no-unnecessary-type-assertion`, with the presets' own options (only `return-await` carries one: `error-handling-correctness-only`; `dot-notation` uses the preset defaults). The original five rules are untouched. The rule list is the preset's effective configuration from `--print-config` of the measured overlay, so each rule was confirmed active, not merely absent from the report.
2. **Structural audit rules** added to `eslint.quality.config.mjs` (+10 lines): `complexity` 10, `max-depth` 3, `max-lines` 300, `max-lines-per-function` 60 (skip blank and comment lines), `max-params` 4, beside the existing `no-nested-ternary` and `no-non-null-assertion`. Audit only: run `pnpm lint:quality`. Not a blocking gate; the 300/60 and 500/100 review budgets in [code quality](../../../../../.agents/rules/code-quality.md) stay authoritative. `max-lines` equals the physical-line module budget; `max-lines-per-function` still counts signature and closing-brace lines, so it slightly over-reports against the substantive-line function budget.
3. **Mechanical cleanup** with native autofix limited to `dot-notation` and `no-unnecessary-type-assertion` (not the full preset): 27 production files, +74 / -83, net -9. No new casts, suppressions or runtime changes. Follow-ups the autofix exposed: five now-unused type imports and one unused alias removed; one interface declaration changed (`Telemetry.shutdown` method signature to a function-typed property) so `unbound-method` holds for `startApi` passing `telemetry.shutdown`. An unrelated prettier import reflow in `decision.ts` was kept out.
4. `--fix` removed three needed `eslint-disable` directives (the scratch config lacked those rules); they were restored. Final diff adds no suppressions.

Footprint: configuration +40 / -0 (`eslint.config.mjs` now 518 lines, `eslint.quality.config.mjs` 23); production source +74 / -83, net -9.

## Evidence

- `pnpm lint:typed`: exit 0, 409 files, 0 errors, 0 warnings, 6 suppressed messages (unchanged). `pnpm lint:web`: exit 0. Complete native ESLint JSON (all 409 file results, from the integrated tree): `evidence/final-lint-typed-backend.json.gz`.
- `tsc --noEmit` (production and, where present, test tsconfig) PASS on observability, document-collections, agents, models, usage, storyteller, story-play, api, worker. Package unit tests PASS: observability 39, document-collections 186, agents 135, models 145, usage 106, storyteller 33, story-play 418, api 124.
- `pnpm lint:quality` structural counts on the backend scopes equal the measurement (non-null assertions 64 after the batch, was 65).
- Not run: database/integration suites, CI, browser.

## Sizes of the 27 touched production files (physical lines, before on `aa8ce1c12` → after)

Only four files changed size: `message-window.ts` 666→662, `operations.ts` 1373→1372, `launch.ts` 555→554, `grep-mounts.ts` 124→121 (net −9 across all 27). For every touched file the counts of functions over 60 and 100 lines and of functions over complexity 10 are identical before and after (see the structural inventory), so no budget exceedance was introduced or worsened. Inherited exceedances in the touched set, unchanged by this batch: over 500 lines: `operations.ts` 1372, `search.ts` 899, `settlement.ts` 996, `grep.ts` 629, `message-window.ts` 662, `launch.ts` 554, `workspace-tools.ts` 536, `openrouter-generation.ts` 516; over 300: `local-tool.ts` 472, `quotes.ts` 419, `step-invoker.ts` 377. Functions over 100 lines: `workspace-tools.ts` 2, `operations.ts`, `settlement.ts`, `launch.ts`, `grep.ts`, `search.ts`, `compose.ts`, `openrouter-generation.ts`, `transport.ts` 1 each. Configuration: `eslint.config.mjs` 488→518, `eslint.quality.config.mjs` 13→23 (permanent mechanical enforcement; not a source-size concern).

## Measurement correction (reconciliation)

- The earlier reported "unsafe family 463" was an arithmetic slip: its five categories sum to **424**.
- More importantly, that first strict/stylistic run used a main worktree where workspace `dist` outputs were not fully built, so type-aware rules saw unresolved types. Re-measured with prerequisites built (after this batch): **504** findings, with the unsafe family at **31** instead of 424 (`apps/api` and `apps/worker` were the artifact). Use `evidence/strict-preset-remeasure-built-after-batch.json.gz` for planning. The first run, `evidence/strict-preset-measurement-unbuilt-212a0632b.json.gz`, is kept as raw evidence only; its non-type-dependent counts and `evidence/structural-inventory-212a0632b.json.gz` (structural rules need no types) remain valid. `unbound-method` was reported clean in the unbuilt run but had one real finding; it is fixed here.
- Remaining built-types counts: `no-non-null-assertion` 64, `restrict-template-expressions` 64, `no-unnecessary-condition` 63, `consistent-type-definitions` 54, `prefer-optional-chain` 49, `no-confusing-void-expression` 44, `require-await` 30, `non-nullable-type-assertion-style` 23, `no-unnecessary-type-conversion` 22, the rest 13 or fewer.

## Open items

- **Overlap with active work.** Three fixed lines sit on files that other worktrees have uncommitted edits to; the owners will see a small textual conflict when they rebase: `commands/decision.ts` (`spendingPermission!`, primary checkout) , `document-collections/src/search/search.ts` (`payload['s']`, `offscreen-rpg-domain-craft-01`) and `ai/agents/src/tools/workspace-tools.ts` (two `actual['…']` accesses, `offscreen-rpg-r02-checkpoint`). Four more files with others' uncommitted edits apply cleanly (`story-runtime.ts`, `usage/operations.ts`, `launch.ts`, `run-command.ts`). The fixes stay because dropping them would leave the permanent rules failing on main.
- **Pre-existing on main, not caused here:** forced `pnpm turbo run build --filter=@offscreen/story-play` fails with TS2742 at `story-play/src/reads/archive.ts(161)` on pristine origin/main in a fresh worktree (hidden by turbo cache hits); `decision.ts` fails `prettier --check`.
- Remaining mechanical candidates for the next batch (built counts above): `consistent-type-definitions`, `prefer-optional-chain`, `non-nullable-type-assertion-style`, `array-type`, `no-unnecessary-type-conversion`. Structural hotspots need design-level simplification, not splitting.
