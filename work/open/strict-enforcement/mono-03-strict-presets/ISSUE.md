# MONO-03 | The strictest published presets replace the hand-picked lint rules

**Type:** Improvement (tooling; changes quality controls)
**State:** Done
**Blocked:** no
**Parent:** [Strict enforcement](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11

## Outcome

All TypeScript is linted under typescript-eslint's `strictTypeChecked` and `stylisticTypeChecked`, JavaScript under their syntax-only forms, browser code under the strictest React, accessibility and TanStack Query presets plus React's own hooks preset, and all Node code (including server loaders, end-to-end tests and tool configuration under the web paths) under `eslint-plugin-n`'s recommended preset. The hand-picked rule list is gone. Every finding is reported.

## Requirements

- **Kind of change:** maintenance (corrective) against the MONO-REQ-02 baseline.
- **Requirements built to:** [engineering environment](../../../../docs/system/engineering-environment.md): Strict checking (strictest presets; framework rule sets; a relaxed preset rule has its reason beside it), One owner per fact.
- **Open questions:** none.

## Scope

- **In scope:** `eslint.config.mjs` presets; three new exact-pinned dev dependencies; `typescript-eslint` 8.70.0 → 8.75.0, `eslint-plugin-react-hooks` 7.0.1 → 7.1.1 and `@tanstack/eslint-plugin-query` 5.91.2 → 5.108.7 (one typescript-eslint version in the toolchain, and every plugin declares ESLint 10); the gate's tool list.
- **Out of scope:** project conventions as new rules (MONO-04), architecture rules (MONO-05), fixing findings (MONO-FIX).
- **Removed or replaced:** the 33 hand-picked typed rules (every one is in the presets with the same options), `ts.configs.recommended`, the two hand-picked React hooks rules.

## Design

- **Plugin choice (ESLint 10).** `eslint-plugin-react` and `eslint-plugin-jsx-a11y` do not support ESLint 10 (their peer ranges end at 9; jsx-a11y's ESLint 10 support is an open request). The mainstream ESLint 10 choices are `@eslint-react/eslint-plugin` (`strict-type-checked`) and the eslint-community fork `eslint-plugin-jsx-a11y-x` (`strict`). `eslint-plugin-n` covers Node.
- **One owner per rule.** React's `eslint-plugin-react-hooks` (`recommended-latest`) owns hooks and compiler checks; the `@eslint-react` rules that check the same things are listed and off, including `no-nested-component-definitions` (owned by `static-components`). For TypeScript, `@typescript-eslint/no-deprecated` owns deprecation, so `n/no-deprecated-api` is off there.
- **Node and browser by path.** Server loaders (`src/server/`), `apps/web/e2e/` and root configuration files of web workspaces run in Node: they get Node rules, not React rules.
- **Kept beyond the presets:** `switch-exhaustiveness-check` and `consistent-type-imports` (code-quality conventions), `curly`, `no-nested-ternary`, and the `no-floating-promises` options (no `void` escape, thenables, node:test runner calls).
- **Configuration facts, not relaxations.** `eslint-plugin-n` reads the supported Node range from the root `engines` (workspace manifests declare none, so it assumed Node 16 and reported 939 false findings). `n/no-missing-import` is off for TypeScript because the TypeScript compiler owns import resolution there.

## Verification

| Check                                                            | Result                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm lint`                                                      | FAIL as intended: 4174 findings, no crash; about 45 s, about 3.7 GB above baseline                                                                                                                                                                                                                           |
| Presets active (`--print-config`)                                | browser component: 65 `@eslint-react` (no hooks duplicates), 31 accessibility, 17 hooks, 8 TanStack, 95 typescript-eslint; web server loader: 12 `n`, no React rules                                                                                                                                         |
| `pnpm-lock.yaml`                                                 | superseded tool versions replaced (typescript-eslint 8.70.0 and its internals, react-hooks 7.0.1, TanStack 5.91.2), nothing else removed; one `@typescript-eslint/*` version (8.75.0); peer variants re-resolved (`debug` now sees `supports-color` 9.4.0)                                                   |
| `node --test scripts/repo-tools/check-structure.test.mjs`        | PASS, 13 tests                                                                                                                                                                                                                                                                                               |
| Structure gate (main's copy, `--allow-control-change d8190374a`) | PASS at the merge                                                                                                                                                                                                                                                                                            |
| Merge of moved main (`d8190374a`)                                | Review ACCEPT: controls equal MONO-03 as reviewed plus main's design-system CI job and removed `qualify.mjs` globals; lockfile re-resolution also moved `axe-core` 4.10.3 → 4.14.1 under `eslint-plugin-jsx-a11y-x` and `enhanced-resolve` 5.25.1 → 5.27.0 in the web build path (compatible minor versions) |

## Review

Independent review ACCEPT WITH FINDINGS at `3645fc7c0`: M1 duplicate owners, M2 two typescript-eslint versions, M3 Node code under web paths, M4 hooks plugin outside ESLint 10, M5 wrong relaxation reason, L1, L2, L5 fixed in the next revision; L3 recorded above; L4 (gate protects umbrella packages only) and L6 (Next `rootDir` when linting inside `apps/web`) carried to the epic. Re-review ACCEPT WITH FINDINGS at `e21bec2fd`: TanStack's `no-rest-destructuring` keeps the strict preset's `warn` (lint fails on any warning); a nested component that is never rendered is no longer reported, the consequence of one owner for that check; remaining Node-run files outside the path convention are carried to the epic.
