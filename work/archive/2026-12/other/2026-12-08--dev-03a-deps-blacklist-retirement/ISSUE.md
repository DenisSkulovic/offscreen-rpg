# DEV-03A | Retire dependency-cruiser historical package blacklist

Compact direct Change, commissioned by the owner on 2026-12-08. **Done at source scope.** Candidate `d6764df99f` independently accepted by ChatGPT on 2026-12-08. Squash-joined to `main` at `6168acd4f` (candidate d6764df99).

## Outcome

Remove the redundant `retired-identity` rule and its `RETIRED_WORKSPACES` / `RETIRED_DB_SUBPATHS` lists from `.dependency-cruiser.cjs`. Denial of unknown workspace packages and non-exported `@offscreen/db` subpaths remains covered by the existing `no-unresolvable` (`@offscreen/*`, severity `error`) and `db-subpaths` rules. All other forbidden rules, severities and active boundaries unchanged.

## Baseline

| Ref                | SHA                                        |
| ------------------ | ------------------------------------------ |
| Integration target | `main` `3998f34e4` (post DEV-02C join)     |
| Branch             | `change/DEV-03A-deps-blacklist-retirement` |

## Proof

| Check                                                                         | Result                                                |
| ----------------------------------------------------------------------------- | ----------------------------------------------------- |
| `node -e "require('./.dependency-cruiser.cjs')"`                              | PASS                                                  |
| `no-unresolvable` for `^@offscreen/` still `error`; `retired-identity` absent | PASS                                                  |
| Temporary fixture: `import '@offscreen/application'`                          | PASS — `no-unresolvable`, exit 1 (recorded on branch) |
| Temporary fixture: `import '@offscreen/db/schema'`                            | PASS — `no-unresolvable`, exit 1 (recorded on branch) |
| `pnpm lint:deps` after `pnpm build`                                           | PASS — 0 errors, 32 warnings (recorded on branch)     |

NOT RUN: CI, rule-severity changes, application source edits, unrelated graph repairs.

## Changed paths

- `.dependency-cruiser.cjs`
