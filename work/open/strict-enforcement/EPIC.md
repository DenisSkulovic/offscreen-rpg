# Strict enforcement | the monorepo forces one standard on every contributor

**State:** In progress; MONO-REQ-02 Done (baseline approved 2026-12-11). **Owner decision (2026-12-11):** strict rules land at full strength; existing violations are reported, never baselined or suppressed, and fixed afterwards.

## Outcome

Every convention a maintained tool can decide is enforced, blocking, over every file in the repository, with the strictest mainstream presets, one way to build, test and lint each workspace, and no record of tolerated violations ([engineering environment](../../../docs/system/engineering-environment.md#engineering-system)). Until the fix issues finish, the ordinary commands and CI are red by design; merges stay admissible because a candidate may not add a violation.

## Issues

| Issue                                                               | Outcome                                                                                                                                                                                                                                                                                                              | Depends on |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| [MONO-REQ-02](mono-req-02-strict-enforcement-requirements/ISSUE.md) | The strict target is the approved baseline                                                                                                                                                                                                                                                                           | —          |
| [MONO-02](mono-02-full-lint/ISSUE.md)                               | One `pnpm lint` with type information covers all TypeScript and JavaScript in the repository and runs in CI; every workspace `tsconfig.json` covers all its TypeScript; `lint:typed` and `lint:web` retire                                                                                                           | REQ-02     |
| [MONO-03](mono-03-strict-presets/ISSUE.md)                          | typescript-eslint `strictTypeChecked` and `stylisticTypeChecked` replace the hand-picked rule list everywhere; React, `jsx-a11y`, Next.js, TanStack Query and Node recommended sets apply by path convention                                                                                                         | 02         |
| MONO-04                                                             | Project-default conventions become rules: identifier naming, kebab-case file names, named exports only (framework files excepted), no `enum` or `namespace`, no `export *` from entry points, duplicate and undeclared imports (workspace devDependencies included), described and unused-reported inline exceptions | 03         |
| MONO-05                                                             | Architecture laws: one enforcing tool per law, written per family or path convention; per-package ESLint exception lists retire; dependency-cruiser warnings become errors, `no-cycle` included                                                                                                                      | 02         |
| MONO-06                                                             | Workspace shape: every manifest is ESM with `exports` and the same `build`, `typecheck`, `test`, `lint` tasks; a manifest linter refuses departures; shared lint and test configuration move to `@offscreen/config` with its requirement set written                                                                 | 02         |
| MONO-07                                                             | No debt records: `eslint-suppressions.json` and `knip-inherited.json` retire; the merge gate refuses a candidate that adds a violation by comparing it with its target, not with a stored allowance                                                                                                                  | 03, 04     |
| MONO-FIX-*                                                          | One issue per package family fixes every reported violation                                                                                                                                                                                                                                                          | 03–07      |
| MONO-08                                                             | Vitest is the only test runner; `node:test` suites migrate                                                                                                                                                                                                                                                           | 06         |

Each tooling issue changes quality controls, so its join needs `--allow-control-change` bound to its reviewed revision ([structure gate](../../../.agents/rules/code-quality.md#structure-gate)), and it shows a passing and a refused case per rule. The structure gate section of code quality is rewritten by MONO-07, when its behavior changes.

## Starting point (main `9b7a81b77`)

`pnpm lint` fails with 132 errors and is not run in CI; typed rules cover only server production source; 31 workspaces inherit unused code; 148 files carry 396 tolerated structural violations; tests run four ways (`node --test` on `.mjs`, on compiled output, on `.ts`, and Vitest); 9 workspaces have no `"type"`.

## Carried findings

- From MONO-02 review: archived `.ts` evidence under `work/archive/` is in no `tsconfig.json`, so lint reports a parsing error instead of checking it; decide in MONO-06 whether work records get a check-only `tsconfig.json` or keep TypeScript only under `prototypes/`.
- From MONO-02 review: `@offscreen/web#lint` runs an uncached `next build`, so CI builds Next twice; `next typegen` is the cheaper prerequisite if CI time matters (MONO-06).
- Workspace `lint` scripts decide admission but are held by review, not the gate, until MONO-06's manifest check.
- From MONO-03 review: the gate protects plugin umbrella packages (`@eslint-react/eslint-plugin`, `typescript-eslint`) but not the packages that hold their rules; review owns that closure today.

## Owner decisions open (2026-12-11)

- **External wire keys.** `@typescript-eslint/naming-convention` reports about 940 object keys named by external contracts (SQL rows such as `document_id`, provider JSON such as `finish_reason`, SDK fields such as S3 `Body` or OpenAI `baseURL`). As written, code quality allows them only as inline exceptions with a reason. Decide: keep that, or write an exception for keys that mirror an external contract.
- **Destructured and imported names.** MONO-04 exempts names read from their source (`const { story_id } = row`); code quality does not say so. Confirm or drop the exemption.
- **Import cycles.** MONO-04 left cycles to dependency-cruiser `no-cycle`, which MONO-05 made an error. Acknowledge the move.

## Next

MONO-06 starts by drafting the `@offscreen/config` requirement set for owner approval, then the manifest linter. The red findings on main (`pnpm lint` about 5,800, `pnpm lint:deps` 13 including 4 `web-peer-isolation` from AW-CONF-01 `a18c1a486`) are fixed by MONO-FIX issues per family.
