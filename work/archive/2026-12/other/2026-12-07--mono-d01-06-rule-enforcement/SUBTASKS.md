# MONO-D01-06 | Task queue

- **Base:** `586d07efc8428a6e0b58a1b0799eb0fd2e11bc00`; recheck the target and D01-05's recorded G-ISO result before T01.
- **State:** Done at source scope, 2026-12-07 (commissioned 2026-12-07; dispatched after MONO-D01-05 joined at `263cfa047`).
- **Contract:** [CHANGE](ISSUE.md); design §4.4, §4.6, §6.2.
- **Order:** T01 → T02 → T03 → T04 → T05 → T06, serial, one coordinator.

**Common rules:** linked Change worktree; no dependency or lock change; never add `exclude`, known-violations files or path ignores; proof IDs refer to [PROOF](VERIFICATION.md); stop when an anchor differs.

## T01 | Baseline census | DONE
DEPTH=PATCH (no writes)

**Requires:** D01-05 joined.

**Steps:**
1. `pnpm install --frozen-lockfile` and `pnpm build`. Run `pnpm exec depcruise` with the exact tree list and `--config` of the root `lint:deps` script and `--output-type json`, writing to a temp file outside the tree (the script itself stays unchanged).
2. Produce the census: per rule, count, files and resolved targets; map each file to its owner (package, INFRA, DEV, DB, other).
3. Classify each class: **fix** (ordinary import correction inside the owning path), **owner-retire** (d08-native scripts and similar), **unresolved**. The 28 diagnostics were the census at `5bf9111b7`. Include every class found on the dispatch tip, including `stories` and `story-play`.
4. Give the table to the coordinator; T02 proceeds only on the classes marked fix.

**Stop:** a class needs a new dependency, export, exception or an unapproved simplification (report, do not fix).

**Receipt:** census table (rule, count, owner, class).

## T02 | Mechanical baseline fixes | DONE
DEPTH=PATCH

**Requires:** T01 and the coordinator's fix list.

**May write:** only the exact files and lines in the fix list.

**Steps:** per file, replace the offending import with the public package specifier the package already declares and exports; keep behavior. Re-run the package's own tests for each touched package through filtered Turbo.

**Test:** `pnpm exec turbo run build typecheck test --filter=<pkg>` per touched package; rerun the census: fixed classes at zero, no new class.

**Negative:** none beyond the census.

**Stop:** the fix changes test inventory, needs a manifest edit, or a test fails.

**Receipt:** diff, per-package proof, census after.

## T03 | Dead ESLint blocks | DONE
DEPTH=PATCH

**Requires:** T01.

**May write:** `eslint.config.mjs`.

**Steps:**
1. Verify with `git ls-files` that each of `packages/game`, `packages/domain/story-interface`, `packages/domain/campaign-contracts`, `packages/domain/admin-interface`, `packages/lab-interface`, `packages/workflows` has no tracked file; if any exists, stop.
2. Delete the six `files:` blocks (the `packages/game` block, the story-interface/campaign-contracts block, the admin-interface block, the lab-interface block, the `packages/workflows` block). Keep `packages/commerce/entitlements/src` and everything else. Delete a helper constant only if nothing else references it (`interfaceLeafBackendPatterns` is still used by entitlements).
3. Do not edit retired names inside live patterns.

**Test:** `pnpm lint:web` and `pnpm lint:web:negatives` exit 0 with unchanged case count; `pnpm exec eslint .` finding count equals the pre-change count (record both; no new finding).

**Stop:** a finding appears or disappears outside the removed globs.

**Receipt:** diff; before/after counts.

## T04 | Computed-import refusal | DONE
DEPTH=PATCH

**Requires:** T03.

**May write:** `eslint.config.mjs`, `scripts/repo-tools/web-lint-negatives.mjs`, root `package.json` (`lint:web` script only).

**Steps:**
1. One flat-config block (the repository has no other `no-restricted-syntax`, so nothing is overridden) with `no-restricted-syntax` at `error` and two selectors: `ImportExpression[source.type!='Literal']` and `CallExpression[callee.name='require'][arguments.0.type!='Literal']`, each with a message pointing to design §4.4. `files`: `packages/web/*/src/**/*.{ts,tsx}`, `apps/web/app/**/*.{ts,tsx}`, `apps/web/src/**/*.{ts,tsx}`, `packages/*/*/src/schemas.ts`, `packages/*/*/src/schemas/**/*.ts`, `packages/*/*/src/workflows/**/*.ts`, `packages/*/*/src/**/*.workflow.ts`; `ignores`: `apps/web/src/server/**`, tests, stories (`webProductionIgnores`).
2. CI reach: today `lint:web` covers only `apps/web/**` and `packages/web/**`, so schema and workflow roots would be refused only in editors. Extend the `lint:web` file list with the schema glob `packages/*/*/src/schemas{.ts,/**/*.ts}` (one root script edit; no new script, no new CI step; no `--no-error-on-unmatched-pattern`, so a dead glob still fails). Workflow roots (`src/workflows/**`, `*.workflow.ts`) have no tracked file today and ESLint errors on a pattern that matches nothing: they are enforced by the config block (`pnpm lint`, editors) and the negatives suite, and the first workflow file adds its glob to `lint:web` (recorded residual). Coordinator decision 2026-12-07.
3. Add cases to `web-lint-negatives.mjs` through stdin with synthetic filenames: `import(x)`, `require(x)` and a template literal with an expression refused (exact rule ID `no-restricted-syntax`) in `packages/web/authn/src`, `apps/web/app`, `apps/web/src/features`, `packages/domain/story-play/src/schemas/x.ts`, `packages/domain/story-play/src/workflows/x.ts`; literal `import('./a')` and `require('./a')` clean; `apps/web/src/server/x.ts` with `import(x)` clean. Expectations are exact rule-ID sets as in the existing validator.

**Test:** `pnpm lint:web`, `pnpm lint:web:negatives`.

**Negative:** the new refusal cases above; control: removing the block makes the negatives fail.

**Stop:** the extended `lint:web` globs surface any pre-existing finding in schema or workflow files that is not a computed import (report; fall back to editor-only enforcement only with coordinator approval, recorded as a residual).

**Receipt:** diff; counts; control run.

## T05 | Severity flips | DONE
DEPTH=PATCH

**Requires:** T02, T03, T04, D01-05 fixtures green.

**May write:** `.dependency-cruiser.cjs`.

**Steps:** per rule, in the census order: if the rule has zero findings after T02, change `warn` to `error`; otherwise leave `warn` and add the owner/trigger comment. Run `pnpm lint:deps` and `pnpm lint:deps:test` after each group of flips.

**Test:** `pnpm lint:deps` exit 0 on the real tree with at least one `error` rule; the fixture suite (which asserts rule names, not severities) still passes.

**Negative:** P3 in PROOF.

**Stop:** a flip needs an exception; a rule flipped to `error` has any finding; zero rules can flip (report instead).

**Receipt:** rule by severity table with residual owners.

## T06 | CI refusal and instructions | DONE
DEPTH=PATCH

**Requires:** T05.

**May write:** `ENGINEERING.md` (the Local commands paragraph, in place), `REPOSITORY-STRUCTURE.md` (the `lint:deps` command line only).

**Steps:** state the final severity (which rules are `error`, which `warn` with owner), that `lint:web` now also covers schema and workflow roots, and that computed imports are refused by ESLint. Run P3.

**Test:** P3, then the join gate P4.

**Stop:** instructions would need a second description of current behavior (rewrite the owning sentence instead).

**Receipt:** diff; P3/P4.
