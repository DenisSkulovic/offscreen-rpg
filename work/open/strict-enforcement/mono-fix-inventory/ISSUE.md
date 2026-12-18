# MONO-FIX-INV | Clear the strict-enforcement findings from the recorded list

**Type:** Improvement
**State:** In progress
**Blocked:** no.
**Parent:** [Strict enforcement](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (careful slices)

## Outcome

The findings recorded at `cdcbae981` are the shared working list. Each workspace slice is cleared from that list until `pnpm lint`, `pnpm lint:deps`, `pnpm typecheck`, `pnpm knip` and `pnpm format:check` pass on `main`.

## Requirements

- **Kind of change:** maintenance (corrective) against the MONO-REQ-02 baseline.
- **Requirements built to:** [engineering environment](../../../../docs/system/engineering-environment.md#engineering-system): Strict checking, Conventions are enforced by tools, Architecture laws are enforced, No hidden debt. [Code quality](../../../../.agents/rules/code-quality.md) naming, exports and inline exceptions.
- **Open questions:** destructured and imported names are already exempted in the linter; the epic still asks the owner to confirm that reading. Import cycles stay with dependency-cruiser.

## Scope

- **In scope:** the snapshot in [INVENTORY.md](INVENTORY.md) and `evidence/`; clearing one workspace, or one group inside a large workspace, per slice. A slice that needs its own record is opened from this list and does not rerun the repository lint to rediscover the rows.
- **Out of scope:** MONO-06 (manifest shape and `@offscreen/config`) and MONO-07 (retiring `eslint-suppressions.json` and `knip-inherited.json`). Lint ignores `work/archive/`. Whether those records get a check-only `tsconfig.json` stays with MONO-06. Knip unused exports are leads; deleting one requires a consumer check.
- **Investigated source:** repository at `cdcbae981` (clean `main`, 2026-12-11). Per-workspace ESLint with type information and an empty suppressions file, dependency-cruiser after the packages had been built, `pnpm typecheck --continue`, `pnpm knip`, `pnpm format:check`, `pnpm check:structure`.
- **Removed or replaced:** nothing yet.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                                                                      |
| ------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product       | unchanged   | No participant-facing behavior is in this list.                                                                                                                           |
| System        | unchanged   | The engineering-environment statements are already the baseline. A wire-key exception would be an owner change to code quality, decided on the epic before any mass edit. |
| Component     | unchanged   | Fixes satisfy the current rules. A slice that must change a package contract stops and names that contract.                                                               |
| Related pages | unchanged   | The epic links this record.                                                                                                                                               |

## Plan

The working list is [INVENTORY.md](INVENTORY.md). Raw rows are in `evidence/`. Line numbers are from the re-lint after the 2026-12-11 rule change; the slice command is the judge.

1. Take one workspace, or one group inside `packages/domain/story-play`, `packages/platform/document-collections` or `root`.
2. Fix the slice in place. Prove it with that workspace's own `eslint . --max-warnings 0`, plus the matching command when the slice is a dependency, type, Knip or Prettier row.
3. Delete the cleared rows from `evidence/lint.tsv` (or the matching evidence file) and set the workspace status in the inventory. Do not rerun the whole repository to refresh the list.

The inventory marks each slice `cheap`, `careful`, or `split`. Cheap slices are local edits that must not change behavior. Careful slices are type narrowing, `async`, deprecated calls, architecture imports, and unused exports. Suggested first slices, when the owner selects one: the single `exactOptionalPropertyTypes` error in `packages/foundation/temporal-payloads` (careful, one row), then the 13 dependency-cruiser errors (careful), then a cheap workspace from the inventory. `packages/domain/story-play` (1,920 rows, careful) is its own slice.

## Verification plan

- **Acceptance criteria:** a slice is clear when its command exits 0 and its rows are gone from the evidence file. The issue is done when all five commands pass and the evidence files have no remaining rows.
- **Checks and verification points:** the slice command locally; `pnpm check:structure` on every code slice. The five repository commands at closure, on `main`.
- **Not assigned here:** MONO-06's manifest linter and MONO-07's debt-file retirement.

## Footprint

| Lines         | Expected added               | Expected removed            | Actual added | Actual removed |
| ------------- | ---------------------------- | --------------------------- | ------------ | -------------- |
| Product code  | per slice                    | per slice                   |              |                |
| Tests         | per slice                    |                             |              |                |
| Documentation | this record and the snapshot | the snapshot, as rows clear |              |                |

## Progress

Strict lint is clear in every workspace except one row under `infra/environments/release/` that needs the owner's go-ahead for that path. `pnpm typecheck` and `pnpm lint:deps` pass. `pnpm knip` ([findings](INVENTORY.md#knip--evidenceknip-txt)) and `pnpm format:check` (three story-play files owned by SPG-01, [why](INVENTORY.md#prettier--3-files--evidenceprettier-unformattedtxt)) still fail. Experimental Node 24 builtins are allowed on the Node plugin configs (`allowExperimental: true`); `module.register` stays because `registerHooks` cannot load OTel's ESM hook specifier. Nest `@Module` classes pass `no-extraneous-class` through `allowWithDecorator`.

Three regressions from the earlier mechanical passes were repaired: `@offscreen/story-play` had stopped compiling (256 type errors), a `document-collections` test used a mangled variable name, and the Prettier pass had rewritten data that tooling reads byte for byte (the kind profile, Helm templates, pinned manifests, `pins.yaml`). The lesson for the next slices: run the workspace typecheck and its unit tests, not only eslint, and never run Prettier on a directory. Data that tooling parses must be a format Prettier understands (`pins.yaml` held JSON and is now `pins.json`).

Next: the release-path row when the owner asks for it, the Knip leads with their requirement owners, and the three files SPG-01 replaces.

## Verification record

Snapshot at `cdcbae981`, Node 24.19.0, pnpm 11.19.0, Linux, clean `main`, 2026-12-11.

| Command                                                                                                  | Result                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ESLint per workspace, type-aware, `--max-warnings 0`, root via the empty `eslint.code-suppressions.json` | 5,606 errors, 10 warnings, 699 files. Rows in `evidence/lint.tsv`.                                                                                                                                                                                                                                                                                                                                                  |
| One ESLint process over the whole repository                                                             | NOT RUN to completion. The process aborted at the default heap. The per-workspace run is the recorded list.                                                                                                                                                                                                                                                                                                         |
| `pnpm lint:deps` after the packages had been built                                                       | 13 errors. `evidence/lint-deps.txt`. An earlier run before those builds also reported 7 missing `dist` imports; they are not in the recorded list.                                                                                                                                                                                                                                                                  |
| `pnpm exec turbo run typecheck --continue --output-logs=errors-only`                                     | 53 of 54 tasks passed. One `TS2412` in `packages/foundation/temporal-payloads/test/unit/converter.test.ts:299`.                                                                                                                                                                                                                                                                                                     |
| `pnpm knip`                                                                                              | Failed. `evidence/knip.txt`.                                                                                                                                                                                                                                                                                                                                                                                        |
| `pnpm format:check`                                                                                      | 707 files, then Prettier aborted on one session note, so session files from 2026-12-10 onward were not reached. `evidence/prettier-unformatted.txt`.                                                                                                                                                                                                                                                                |
| `pnpm check:structure`                                                                                   | Passed against `origin/main` (`cdcbae981`) before the naming-rule edit.                                                                                                                                                                                                                                                                                                                                             |
| Per-workspace ESLint again, after the 2026-12-11 rule change, same heap and concurrency                  | 3,971 rows in `evidence/lint.tsv`. `packages/foundation/object-storage` now exits 0. `packages/web/admin` and `packages/web/library` exit 0 after their stale naming disables were removed.                                                                                                                                                                                                                         |
| Scratch checks on the new rules                                                                          | `const document_id` and a local `const ROUTES` are still naming errors. A shorthand `story_id`, an unused `{ tools: _omitted }`, `baseURL` / `Body` / `FileNotFoundError` keys, `EsmFileNotFoundError`, and `APIError` are not. `process.exit` in a library file is still `n/no-process-exit`. `scripts/repo-tools/stack.mjs` and `apps/api` process lifecycle report neither a shebang nor a process-exit finding. |
| `pnpm check:structure`                                                                                   | Failed. `eslint.config.mjs` changed without an authorized tooling issue.                                                                                                                                                                                                                                                                                                                                            |

## Closure

- **Specifications reconciled:**
- **Removed:**
- **Remaining:**
