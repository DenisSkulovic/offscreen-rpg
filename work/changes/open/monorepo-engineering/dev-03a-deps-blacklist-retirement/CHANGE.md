# DEV-03A | Retire dependency-cruiser historical package blacklist

Compact direct Change, commissioned by the owner on 2026-12-08. **Implemented — acceptance pending** (branch pushed for ChatGPT review; not merged to `main`).

## Outcome

Remove the redundant `retired-identity` rule and its `RETIRED_WORKSPACES` / `RETIRED_DB_SUBPATHS` lists from `.dependency-cruiser.cjs`. Denial of unknown workspace packages and non-exported `@offscreen/db` subpaths remains covered by the existing `no-unresolvable` (`@offscreen/*`, severity `error`) and `db-subpaths` rules. All other forbidden rules, severities and active boundaries unchanged.

## Pre-edit reconciliation

| Check | Result |
| --- | --- |
| Nine retired workspace names absent from `pnpm -r list` | PASS |
| Retired package directories absent under `packages/**` (only unrelated `story-play/src/workflows` subtree) | PASS |
| `@offscreen/db` `exports` keys exactly `.` and `./migrate` | PASS |
| Listed retired DB subpaths not present in `exports` | PASS |

## Baseline

| Ref | SHA |
| --- | --- |
| Integration target | `main` `3998f34e4` (post DEV-02C join) |
| Branch | `change/DEV-03A-deps-blacklist-retirement` |

## Scope

- `.dependency-cruiser.cjs` only, plus this packet.

## Proof

| Check | Result |
| --- | --- |
| `node -e "require('./.dependency-cruiser.cjs')"` | PASS |
| `no-unresolvable` for `^@offscreen/` still `error`; `retired-identity` absent | PASS |
| Temporary fixture: `import '@offscreen/application'` | PASS — `no-unresolvable`, exit 1 |
| Temporary fixture: `import '@offscreen/db/schema'` | PASS — `no-unresolvable`, exit 1 |
| `pnpm lint:deps` after `pnpm build` | PASS — 0 errors, 32 warnings (inherited `no-cross-package-relative` / `no-cycle` / `schemas-pure`; unchanged baseline, not repaired here) |

NOT RUN: CI, rule-severity changes, application source edits, unrelated graph repairs.

## Changed paths

- `.dependency-cruiser.cjs`