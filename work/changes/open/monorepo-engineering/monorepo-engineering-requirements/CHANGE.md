# Monorepo engineering requirements | documentation Change

**State: candidate for independent review.** This is a compact, documentation-only Change. The owner authorized preparing this candidate for review by ChatGPT's Monorepo Engineering and Quality conversation, not joining it. Baseline `main` `19de59dea94e7cfa9ff44dc8225451f96a23abbe`. Branch `change/monorepo-engineering-requirements`, worktree `/home/dskul/projects/offscreen-rpg-mono-req`. The global queue is unchanged.

## Outcome

The engineering and code-quality system has one canonical technical requirement set, [monorepo-engineering.md](../../../../../docs/technical/platform/monorepo-engineering.md). It covers workspace and dependency management, tasks and cache, typing, lint, architecture enforcement, structural debt, dead code, admission, commands and coverage. Detailed rules stay with their existing owners. Stale statements found in those owners are corrected in place.

No technical owner existed before this Change. The `docs/technical/` index had no engineering-system entry. ENGINEERING.md holds the selected direction as a tour, and code-quality.md holds rules and the gate's control list.

## Planned and actual impact | planned-impact.v1

| Plane     | Disposition                                                                                                                                                                                                                                                                                                                                                      | Related                                                                                      | Evidence                         |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------- |
| Product   | unchanged because no player or operator promise is involved                                                                                                                                                                                                                                                                                                      | none: the requirements cover how the repository is built                                     | review                           |
| Technical | changed: CREATE `docs/technical/platform/monorepo-engineering.md`; `docs/technical/README.md` Foundations row                                                                                                                                                                                                                                                    | ENGINEERING.md direction, code-quality, architecture-boundaries, verification, git-lifecycle | source inspection at `19de59dea` |
| Code      | unchanged because no executable modification is authorized; negative: `git diff --stat 19de59dea -- '*.mjs' '*.cjs' '*.json' '*.yml' .githooks` is empty                                                                                                                                                                                                         | none                                                                                         | inspected diff                   |
| Related   | changed: `ENGINEERING.md#selected-monorepo-engineering-direction` (two stale sentences, one link); `.agents/rules/code-quality.md` intro link; `scripts/repo-tools/README.md` (no-tests wording, gate row); `packages/foundation/config/README.md` (three configurations, broken link label); `work/changes/open/monorepo-engineering/README.md` MONO-D01-07 row | MONO design §10 (reported, not edited)                                                       | links and review                 |

## Document shape | shape-ops.v1

| Operation | Path                                            | Heading migration          | Conservation                                                                                                                           |
| --------- | ----------------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| CREATE    | docs/technical/platform/monorepo-engineering.md | new page; no heading moved | It consolidates existing accepted obligations. Detailed rules stay in the linked owners, and no threshold, rule or control is changed. |

## Investigation leads

**A. Protected control set.** The structure gate's `CONTROL_FILES` covers:

- `eslint.quality.config.mjs`;
- `eslint.code-suppressions.json`;
- `knip.json`;
- `check-structure.mjs`;
- `.githooks/pre-push`;
- `structure.yml`.

It also covers the `check:structure`, `lint`, `lint:typed` and `lint:web` scripts, the lockfile resolution of ESLint, Knip and typescript-eslint, and growth of `eslint-suppressions.json` (`scripts/repo-tools/check-structure.mjs` L25-L32 and L94-L125).

This matches the owner-ratified AEH-D02 D4 scope: "product Changes cannot modify their own acceptance controls", meaning the gate's own tools (archived dossier §4 at `ab00555d5^`). DEV-07F added the empty suppression file and the lint scripts (H01, `4a70dc816`). The gate has never covered `eslint.config.mjs`, `.dependency-cruiser.cjs`, the `lint:deps` script, `code.yml`, `turbo.json` or the shared tsconfig.

AGENTS.md's wording "never change the quality configuration" is broader than that set. The requirement set states the policy as broad and the mechanical refusal as narrow, and lists the difference as gap 5. Nothing is fixed.

**B. New-workspace coverage.** All 19 current backend production `src` workspaces are covered by `lint:typed` and `offscreen/backend-type-aware`. `config` has no `src`; tools were deliberately excluded by DEV-07E-08.

The structure gate (`apps/*`, `packages/*/*`), `lint:deps` (apps and packages), `lint:web` (web family) and Turbo (workspace globs) pick up a new workspace automatically. `lint:typed` and `lint:deps` `tools/*` roots are lists of names. Knip blocks only on its 3-package list.

The only coverage check was the MONO design §4.2 assertion in `dependency-rules.test.mjs`, deleted in `7516bab4a`. Nothing currently checks coverage.

**C. Undeclared-import and cycle checks.** MONO-D01-07 (Branch B, owner-expanded residual) kept `module-graph.mjs` after dependency-cruiser in `lint:deps`. The owner-directed tooling cut `7516bab4a` (2026-12-08) deleted it, along with `lint:deps:test`, `lint:web:negatives`, `root-command-surface.test.mjs`, `ci-change-scope` and the CI "Require selected jobs" step.

The same commit rewrote architecture-boundaries law 2: dependency-cruiser `no-unresolvable` refuses undeclared workspace imports, Turborepo refuses workspace cycles, and a workspace devDependency used by production source goes undetected (also its "Remaining" line).

ENGINEERING.md still said "retained narrowly", and the MONO register's -07 row still described the script. Both are corrected here. The retirement was owner-directed; the devDependency guarantee was knowingly narrowed to review.

**D. Enforcement standing.**

- `eslint.config.mjs` configures every rule at `error` and runs with `--max-warnings 0`. The only warnings are ESLint's unused-disable reports, 5 at `73457cbe2`.
- `lint:web` and `lint:typed` are blocking steps in CI. `pnpm lint` is not in CI and fails (84 errors at `73457cbe2`, DEV-07C-5).
- dependency-cruiser: everything is `error` except non-workspace `no-unresolvable`, `no-cross-package-relative`, `no-cycle` and both `schemas-pure` entries, which are `warn`.
- Structure: 7 rules at `error`, with an inherited baseline of 195 files and 605 suppressed violations.
- Knip blocks for `foundation/config`, `web/admin` and `web/authn`; it reports on touched files in other packages; `pnpm knip` is manual.

**E. Stale "no tests".** `scripts/repo-tools/README.md` now names the gate's witness as the one exception, and the gate is listed in its table.

**F. Guarantees never promoted.** Four guarantees had no durable owner:

- the dependency-rule positive and negative fixtures (design §4.6);
- the workspace-coverage assertion (§4.2);
- the root command-surface test (§6.5);
- the output and cache policy (§3, §5).

The tooling cut retired the first three without a requirement-level record. Their underlying requirements (rule correctness, coverage, a stable command interface) are now stated in the requirement set without naming a mechanism. The output and cache policy was promoted only as one sentence in ENGINEERING.md and is now stated in full in the requirement set. DEV-07 decisions were already promoted to code-quality.md (suppression domains) and `eslint.config.mjs`; nothing further was found.

**G. Construction status.** In the register, the MONO-D01-07 row is corrected. MONO design §10 still lists `pnpm lint:deps:test` for joint acceptance, but that command no longer exists. This needs the MONO custodian; the design is not edited here.

## Owner decisions

These are not settled by this candidate's text.

1. **Coverage of listed checks (gap 2).** The choice is between a mechanical assertion and review only. Recommendation: neither. Replace the `lint:typed` list with family globs (`packages/{ai,commerce,domain,foundation,platform}/*/src/**/*.ts`, `apps/{api,worker}/src/**/*.ts`), which match exactly today's 19 scopes and pick up new ones with no new tooling. This needs a commissioned tooling Change, because `lint:typed` is a control.
2. **Rule fixtures (gap 4).** Either rules keep negative fixtures, or they count as internal tooling tests under the 2026-12-08 direction. Recommendation: accept the retirement and require a one-off planted negative in the Change that adds or changes a rule, recorded as evidence, not as a maintained suite.
3. **Mechanical protection scope (gap 5).** Either keep the gate's set or add `eslint.config.mjs`, `.dependency-cruiser.cjs` and `lint:deps`. Recommendation: add them after the DEV-07 lint campaign stops editing `eslint.config.mjs` routinely. Until then, commissioned DEV-07 Changes would each need control authorization.

## Reconciliation ledger

| Claim                                                  | Authority        | Delta                                                                         | Inspected                | Evidence        | Negative                                                           | Map              |
| ------------------------------------------------------ | ---------------- | ----------------------------------------------------------------------------- | ------------------------ | --------------- | ------------------------------------------------------------------ | ---------------- |
| monorepo-engineering.md (all headings)                 | technical        | changed: new canonical set                                                    | `19de59dea`              | source-observed | "graph rules prove browser isolation" is listed under Not required | technical index  |
| ENGINEERING.md#selected-monorepo-engineering-direction | technical (tour) | changed: module-graph retirement, fixture sentence, link                      | `7516bab4a`, `19de59dea` | source-observed | `git show 19de59dea:package.json` lint:deps has no module-graph    | link to new page |
| code-quality.md#structure-gate                         | rule             | unchanged: the control list matches `CONTROL_FILES` exactly; intro link added | `19de59dea`              | source-observed | none differ                                                        | n/a              |
| architecture-boundaries.md law 2                       | rule             | unchanged: already current after `7516bab4a`                                  | `19de59dea`              | source-observed | n/a                                                                | n/a              |
| scripts/repo-tools/README.md                           | map              | changed: no-tests exception, gate row                                         | `19de59dea`              | source-observed | `check-structure.test.mjs` exists                                  | n/a              |
| packages/foundation/config/README.md                   | map              | changed: three configurations                                                 | `19de59dea`              | source-observed | package `exports` lists base, node, web                            | link             |
| MONO register -07 row                                  | work record      | changed: retirement recorded                                                  | `7516bab4a`              | source-observed | module-graph.mjs absent at `19de59dea`                             | n/a              |
| MONO design §10                                        | design           | unchanged: custodian-owned; reported                                          | `19de59dea`              | reviewed        | lint:deps:test absent                                              | n/a              |

Checks are recorded in the commit message and the receipt to ChatGPT.
