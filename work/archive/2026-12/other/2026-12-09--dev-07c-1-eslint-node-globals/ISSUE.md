# DEV-07C-1 | ESLint Node runtime globals (correction)

Compact direct Change, commissioned as a correction on `change/DEV-07C-1-eslint-node-globals`. **Done at source scope.** Candidate `cda559be15219f21a1e422c107325b1335742065` independently accepted by ChatGPT on 2026-12-09. Joined `main` at `6b557648d180bdb3af25fdd7152f5494863a1319`. Prior candidate `54beed53a` retained `globals` and Node ESM/CommonJS `languageOptions`; this correction removes the rejected `no-redeclare` `builtinGlobals: false` overrides, drops redundant legacy `/* global */` comments, and fixes `qualify.mjs` environment (Node runner plus browser-only globals for in-page helpers).

## Outcome

1. Declare `globals.nodeBuiltin` for `**/*.mjs` and `globals.node` for `**/*.cjs` without weakening `no-redeclare`.
2. Remove legacy `/* global */` lines that only duplicate those runtime globals.
3. Lint `packages/web/design-system/test/browser/qualify.mjs` as Node ESM with an exact-file addition of `document` and `getComputedStyle` from `globals.browser`.

## Scope

`eslint.config.mjs`, eight mechanical comment edits, this packet. No executable logic, CI, suppression comments, or further dependency edits.

## Proof

| Check                                | Result                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| Root `eslint . -f json` total errors | **189 → 124**                                                                   |
| `no-undef`                           | **65 → 0**                                                                      |
| `no-redeclare`                       | **0 → 0** (recommended behavior; stdin `/* global process */` → `no-redeclare`) |
| `pnpm lint:web`                      | PASS                                                                            |
| Prettier on changed paths            | PASS                                                                            |
| `qualify.mjs` ESLint                 | PASS (0 errors)                                                                 |

**Focused stdin fixtures (production `eslint.config.mjs`):**

| Case                                                    | Expected                     | Observed                       |
| ------------------------------------------------------- | ---------------------------- | ------------------------------ |
| `inventedIdentifier()` in `infra/fixture/invented.mjs`  | `no-undef`                   | `no-undef`                     |
| `require("node:fs")` in `infra/fixture/require-esm.mjs` | `require` not defined in ESM | `no-undef` on `require`        |
| `document.body` in `scripts/fixture/node-only.mjs`      | `document` not defined       | `no-undef` on `document`       |
| `/* global process */` in `infra/fixture/redeclare.mjs` | `no-redeclare`               | `no-redeclare` built-in global |

**Joined-tree proof (main at `6b557648d`):** root `eslint . -f json` **127** errors, **0** `no-undef`; `pnpm lint:web` PASS.

NOT RUN: full root `pnpm lint` clean baseline (pre-existing TypeScript and quality findings remain).

## Changed paths

- `eslint.config.mjs`
- `apps/api/test/request-logging.test.mjs`
- `apps/api/test/request-metrics.test.mjs`
- `infra/platform/observability/tests/d1-qualification.test.mjs`
- `scripts/repo-tools/footprint.mjs`
- `work/designs/open/grafana-observability/specimens/d2-http/fixture/app.mjs`
- `work/designs/open/grafana-observability/specimens/d2-http/fixture/run.mjs`
- `work/designs/open/grafana-observability/specimens/d2-http/fixture/scan.mjs`
- `work/designs/open/grafana-observability/specimens/d2-http/fixture/summ.mjs`
