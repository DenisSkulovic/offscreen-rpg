# Strict enforcement | the monorepo forces one standard on every contributor

**State:** In progress

**Standing:** MONO-REQ-02 Done (baseline approved 2026-12-11). **Owner decision (2026-12-11):** strict rules land at full strength; existing violations are reported, never baselined or suppressed, and fixed afterwards.

## Outcome

Every convention a maintained tool can decide is enforced, blocking, over every file in the repository, with the strictest mainstream presets, one way to build, test and lint each workspace, and no record of tolerated violations ([engineering environment](../../../docs/system/engineering-environment.md#engineering-system)). Until the fix issues finish, the ordinary commands and CI are red by design; merges stay admissible because a candidate may not add a violation.

## Issues

| Issue                                                               | Outcome                                                                                                                                                                                                                                                                                                              | Depends on |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| [MONO-REQ-02](mono-req-02-strict-enforcement-requirements/ISSUE.md) | The strict target is the approved baseline                                                                                                                                                                                                                                                                           | —          |
| [MONO-02](mono-02-full-lint/ISSUE.md)                               | One `pnpm lint` with type information covers all TypeScript and JavaScript in the repository and runs in CI; every workspace `tsconfig.json` covers all its TypeScript; `lint:typed` and `lint:web` retire                                                                                                           | REQ-02     |
| [MONO-03](mono-03-strict-presets/ISSUE.md)                          | typescript-eslint `strictTypeChecked` and `stylisticTypeChecked` replace the hand-picked rule list everywhere; React, `jsx-a11y`, Next.js, TanStack Query and Node recommended sets apply by path convention                                                                                                         | 02         |
| [MONO-04](mono-04-convention-rules/ISSUE.md)                        | Project-default conventions become rules: identifier naming, kebab-case file names, named exports only (framework files excepted), no `enum` or `namespace`, no `export *` from entry points, duplicate and undeclared imports (workspace devDependencies included), described and unused-reported inline exceptions | 03         |
| [MONO-04A](mono-04a-restricted-disables/ISSUE.md)                   | Done. Disabling a correctness-boundary rule is itself an error; D-tier described disables stay. Owner directed join; independent review NOT RUN.                                                                                                                                                                     | 04         |
| [MONO-05](mono-05-architecture-laws/ISSUE.md)                       | Architecture laws: one enforcing tool per law, written per family or path convention; per-package ESLint exception lists retire; dependency-cruiser warnings become errors, `no-cycle` included                                                                                                                      | 02         |
| MONO-06                                                             | Workspace shape: every manifest is ESM with `exports` and the same `build`, `typecheck`, `test`, `lint` tasks; a manifest linter refuses departures; shared lint and test configuration move to `@offscreen/config` with its requirement set written                                                                 | 02         |
| MONO-07                                                             | No debt records: `eslint-suppressions.json` and `knip-inherited.json` retire; the merge gate refuses a candidate that adds a violation by comparing it with its target, not with a stored allowance                                                                                                                  | 03, 04     |
| [MONO-09](mono-09-no-double-assertions/ISSUE.md)                    | A double assertion (`as unknown as T`) is a lint error; every existing site gets a real type                                                                                                                                                                                                                         |
| [MONO-15](mono-15-no-unsafe-assertion/ISSUE.md)                     | `no-unsafe-type-assertion` is a lint error; every site is validated, narrowed or fixed at its declaration                                                                                                                                                                                                            |
| [MONO-16](mono-16-surface-and-coverage-conformance/ISSUE.md)        | Every package's declared surface is specified and tested; unexercised code is classified                                                                                                                                                                                                                             |
| [MONO-17](mono-17-coverage-run/ISSUE.md)                            | A unit's coverage report is one command (c8 and the Vitest v8 provider), no threshold                                                                                                                                                                                                                                |
| [MONO-FIX-INV](mono-fix-inventory/ISSUE.md)                         | The 2026-12-11 snapshot is the working list. Workspace slices clear it until lint, dependency rules, typecheck, Knip and the format check pass                                                                                                                                                                       | 03–05      |
| MONO-08                                                             | Vitest is the only test runner; `node:test` suites migrate                                                                                                                                                                                                                                                           | 06         |

Each tooling issue changes quality controls, so its join needs `--allow-control-change` bound to its reviewed revision ([structure gate](../../../.agents/rules/code-quality.md#structure-gate)), and it shows a passing and a refused case per rule. The structure gate section of code quality is rewritten by MONO-07, when its behavior changes.

## Starting point (main `9b7a81b77`)

`pnpm lint` fails with 132 errors and is not run in CI; typed rules cover only server production source; 31 workspaces inherit unused code; 148 files carry 396 tolerated structural violations; tests run four ways (`node --test` on `.mjs`, on compiled output, on `.ts`, and Vitest); 9 workspaces have no `"type"`.

## Carried findings

- From MONO-02 review: archived `.ts` evidence under `work/archive/` is in no `tsconfig.json`, so lint reports a parsing error instead of checking it; decide in MONO-06 whether work records get a check-only `tsconfig.json` or keep TypeScript only under `prototypes/`.
- From MONO-02 review: `@offscreen/web#lint` runs an uncached `next build`, so CI builds Next twice; `next typegen` is the cheaper prerequisite if CI time matters (MONO-06).
- Workspace `lint` scripts decide admission but are held by review, not the gate, until MONO-06's manifest check.
- From MONO-03 review: the gate protects plugin umbrella packages (`@eslint-react/eslint-plugin`, `typescript-eslint`) but not the packages that hold their rules; review owns that closure today.

## Owner decisions (2026-12-11)

- **Copied field spellings (decided 2026-12-11).** A database column, a JSON field or an external provider field keeps its own spelling, including this repository's own published JSON: `snake_case`, `baseURL`, `Body`, `FileNotFoundError`. The linter allows those spellings on object and type keys because it cannot tell a copied key from an invented one. A key this repository invents stays `camelCase`, and review holds that. A variable, function or member this repository names stays `camelCase`.
- **Unused bindings (decided 2026-12-11).** An unused parameter, variable, caught error or destructured array name may be `_` or `_name`. A name with that prefix that is used is still an error.
- **Class and story names (decided 2026-12-11).** A variable may hold a class or a component (`EsmFileNotFoundError`, a Storybook `Default` export). A one-letter name and a local `UPPER_CASE` name stay illegal.
- **Program entries (decided 2026-12-11).** A file executed as a program may start with a Node shebang and may call `process.exit`. A library does not. The process hosts (`apps/api` lifecycle, `apps/worker` main, `apps/web` instrumentation) are programs for this rule.
- **Archived work (decided 2026-12-11).** Lint does not check `work/archive/`. Those records are not code the product still runs. MONO-06 still decides whether work records get a check-only project.

### Still open

- **Destructured and imported names.** MONO-04 exempts names read from their source (`const { story_id } = row`); code quality does not say so. Confirm or drop the exemption.
- **Import cycles.** MONO-04 left cycles to dependency-cruiser `no-cycle`, which MONO-05 made an error. Acknowledge the move.

## Next

The working list is [MONO-FIX-INV](mono-fix-inventory/ISSUE.md); its [inventory](mono-fix-inventory/INVENTORY.md) records the position on 2026-12-18: typecheck, dependency rules and strict lint pass apart from one row in a protected path; Knip leads and three unformatted story-play files remain until SPG-01. MONO-06 remains the next remaining tooling issue: draft the `@offscreen/config` requirement set, then the manifest linter.
