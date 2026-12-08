# DEV-04B | Configure Knip nonstandard entrypoints

Compact direct Change, commissioned by the owner on 2026-12-09. **Implemented — acceptance pending** (branch pushed for ChatGPT review; not merged to `main`).

## Outcome

Add root `knip.json` (Knip `6.53.0` schema) declaring confirmed nonstandard entrypoints, excluding `work/designs/committee/**` from unused-file detection, and ignoring five known external CLI binaries. Preserve default entry/plugin discovery via documented default entry globs per touched workspace.

## Baseline

| Ref | SHA |
| --- | --- |
| Integration target | `main` `c33034dd6` (post DEV-04A join) |
| Branch | `change/DEV-04B-knip-entrypoints` |

## Proof

| Check | Result |
| --- | --- |
| `pnpm knip` with `knip.json` | PASS — exit 1 with findings only; three entrypoints not listed as unused files |
| `pnpm install --frozen-lockfile` | NOT RUN |

NOT RUN: CI, dependency cleanup, application source edits, broad tests.

## Changed paths

- `knip.json`