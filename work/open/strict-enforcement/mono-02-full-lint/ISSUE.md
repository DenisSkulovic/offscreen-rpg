# MONO-02 | One `pnpm lint` lints every file, with type information for all TypeScript, in CI

**Type:** Improvement (tooling; changes quality controls)
**State:** Done
**Blocked:** no
**Parent:** [Strict enforcement](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11

## Outcome

`pnpm lint` runs ESLint in every workspace and over the repository root, with type information for every TypeScript file, and CI runs it as one step. It reports every existing violation: red until the fix issues land.

## Requirements

- **Kind of change:** maintenance (corrective) against the baseline set by MONO-REQ-02.
- **Requirements built to:** [engineering environment](../../../../docs/system/engineering-environment.md): Strict checking (type information for all TypeScript), Every file is checked, No hidden debt, Quality admission by the target (CI runs every check over the whole repository), Tasks run correctly (lint after the builds it reads), Discoverable commands.
- **Open questions:** none.

## Scope

- **In scope:** root `lint` and `lint:root` scripts; a `lint` script in every workspace that has lintable files; Turbo `lint` and `//#lint:root` tasks; the type-aware ESLint block applied to all TypeScript; global ignores for prototypes and closed work records; every workspace `tsconfig.json` covering all its TypeScript, with emit moved to `tsconfig.build.json`; an `infra/development/tsconfig.json` for the `.d.mts` declarations beside its scripts; CI; the gate's protected script names; references in rules and docs.
- **Out of scope:** new rules and presets (MONO-03, MONO-04), fixing findings (MONO-FIX), uniform manifests and their check (MONO-06).
- **Removed or replaced:** `lint:typed`, `lint:web`, the CI "Build typed lint prerequisites" step (Turbo's `^build` dependency replaces it), `packages/ai/models/tsconfig.test.json` (folded into `tsconfig.json`), the per-block prototype ignore.

## Design

- **Per-workspace processes.** Type-aware ESLint over the whole repository in one process needs 7.6 GB. Per workspace the largest process needs 1.8 GB; at Turbo's default concurrency the whole run still added about 8 GB, so `lint` runs at `--concurrency=4`: about 3.7 GB above baseline and 55 s from clean output. `lint` and `typecheck` depend on `^build` and on the workspace's own `build`, because typed checks read dependencies' declarations and some tests read their own package's `dist` or Next's generated `.next/types`; no task reads an output while it is written. `--continue=dependencies-successful` reports every independent workspace but no result computed against a failed build. Lint is not cached: its result also depends on the root configuration and root-installed plugins, which Turbo does not hash per package.
- **Coverage.** typescript-eslint's project service reads only `tsconfig.json`, so each workspace's `tsconfig.json` now includes its tests and configuration files (`declaration: false`, check only), and `build` compiles `tsconfig.build.json` (sources, declarations). The clean build emits the same 1283 files as before.
- **node:test calls.** `no-floating-promises` allows `test`, `it`, `describe` and `suite` from `node:test`, whose runner awaits them; the reason is beside the option.
- **Exclusions.** Only `work/**/prototypes/**` (throwaway prototypes), besides generated output.
- **CI scope.** Code checks no longer skip changes under `work/` and `.cursor/`, which hold code; only documentation is skipped.

## Verification

| Check                                                            | Result                                                                                                                                                                               |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm lint`                                                      | FAIL as intended: 652 findings in 29 workspaces and the root, no crash                                                                                                               |
| `pnpm build:clean`                                               | PASS; emitted file list identical to main                                                                                                                                            |
| `pnpm typecheck`                                                 | FAIL: one finding newly visible, `packages/foundation/temporal-payloads/test/unit/converter.test.ts:299` (TS2412), a test that was never type-checked; identical with `dist` deleted |
| `pnpm test`                                                      | FAIL only in `@offscreen/db-migrations` (2 journal-digest tests), identical on unchanged main                                                                                        |
| `node --test scripts/repo-tools/check-structure.test.mjs`        | PASS, 13 tests                                                                                                                                                                       |
| Structure gate (main's copy, `--allow-control-change 91ea4e6d0`) | PASS at the merge                                                                                                                                                                    |

**Gap (recorded for MONO-06):** a workspace's `lint` script decides admission but, like its `test` script, is held by review, not by the gate; MONO-06's manifest check makes it uniform and mechanically refused.

## Review

Independent review: REVISE at `6975383d0` (H1 build race, H2 archive exclusion, M1–M4), then ACCEPT WITH FINDINGS at `91ea4e6d0`. Non-blocking findings moved to the epic.
