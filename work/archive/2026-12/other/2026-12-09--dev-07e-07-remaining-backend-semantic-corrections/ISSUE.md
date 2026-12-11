# DEV-07E-07 | Remaining backend semantic corrections

**State: Done at source scope (2026-12-09).** Compact direct Change. ChatGPT independent review **ACCEPT WITH MINOR CORRECTIONS** of published candidate `631607cf1dfe69cc70724211a06f17bd843e4db3` (production accepted unchanged; L01 permit-release witness correction). Implementation commit `a2f25e4a39db651d44972f49b513384d9d7139d7`; L01 closure commit recorded at join. No maintained typed-block, root lint command, or CI expansion (DEV-07E-08).

## Custody

| Item               | Value                                                                                                                                              |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Predecessor        | [DEV-07E-06](../2026-12-09--dev-07e-06-remaining-backend-typed-qualification/ISSUE.md) joined `main` at `ceb4c431dcbfe3c3753a01a927ee676307ecac06` |
| Join refresh base  | `3c1e737a42fe13785e4a47d24f1881331cfb322c`                                                                                                         |
| Branch             | `change/DEV-07E-07-remaining-backend-semantic-corrections`                                                                                         |
| Worktree           | `/home/dskul/projects/offscreen-rpg-dev-07e-07` (retire after join)                                                                                |
| Integration target | `main` (squash join)                                                                                                                               |
| Reviewed candidate | `631607cf1dfe69cc70724211a06f17bd843e4db3` (independent review scope; docs-only tip atop implementation)                                           |
| Implementation     | `a2f25e4a39db651d44972f49b513384d9d7139d7`                                                                                                         |
| L01 closure        | `b87447a63ebdadbd9e6ef0deb4ee40bc12fb4b1c`                                                                                                         |

## Scope

| Site                                                                 | Correction                                                                                                  |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `packages/domain/admin/src/operations.ts` `toAllowanceResult()`      | Explicit `case 'commitUnknown':` sharing `refused('outcome_unknown')` before the defensive default          |
| `packages/foundation/db/src/migrations/cli.ts`                       | Terminal `main().catch` with `formatMigrationFailure`; awaited `applyMigrations` without inner try/catch    |
| `packages/platform/document-collections/src/search/bounded-match.ts` | Event-driven `close().catch(() => undefined)` on stop and worker error paths (memoized lifecycle unchanged) |

Test growth (bounded-match only): strengthen the permit-queue witness — abort on matcher `a` releases its permit for waiting matcher `c` without explicit `a.close()` first; idempotent double `close` on `a` does not over-release while `b` and `c` hold both permits. Removes the incorrect abort-test replacement-worker lines (L01: second permit masked automatic release).

## Source delta (vs `ceb4c431d`, E-06 join on `main`)

| Area          | Files | Insertions | Deletions |                   Net |
| ------------- | ----: | ---------: | --------: | --------------------: |
| Production    |     3 |         16 |        17 |                **-1** |
| Tests         |     1 |         14 |         3 |                   +11 |
| Work evidence |     — |          — |         — | packet + join archive |

`git diff --stat ceb4c431d` on production + tests only: **30** insertions, **20** deletions. Test net **+11** versus predecessor main: witnesses automatic abort-driven `release()` and repeated-safe `close`, not production growth.

## Proof

| Check                                                                                             | Result                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@offscreen/admin` typecheck + `test` (incl. `commitUnknown` mapping)                             | **31** pass _(reused; production unchanged since implementation `a2f25e4a3`)_                                                                                                 |
| `@offscreen/db` typecheck; `migration-diagnostics` + `migration-target` unit                      | **10** pass _(reused)_                                                                                                                                                        |
| Compiled migration CLI without `DATABASE_URL` (child process)                                     | exit **1**; sanitized stderr — [evidence](evidence/migration-cli.meta.txt) _(reused)_                                                                                         |
| `bounded-match` unit file (L01-corrected witness)                                                 | **7** pass                                                                                                                                                                    |
| `@offscreen/document-collections` typecheck + full unit (incl. `grep-provider`)                   | **186** pass                                                                                                                                                                  |
| Prettier + maintained `eslint.config.mjs` on changed paths                                        | PASS                                                                                                                                                                          |
| DEV-07E-01 `eslint.qualify-selected.config.mjs` on fourteen E-06 production globs (**162** files) | exit **0**; **0** errors; **0** warnings; **0** fatals; **0** selected-rule suppressions — [evidence](evidence/typed-selected.meta.txt), [JSON](evidence/typed-selected.json) |
| Standard `eslint.config.mjs` on same fourteen globs                                               | exit **0**; **0**/**0** — [evidence](evidence/standard.meta.txt)                                                                                                              |
| `pnpm lint:typed`                                                                                 | exit **0** — [evidence](evidence/lint-typed.meta.txt)                                                                                                                         |
| `pnpm lint:web`                                                                                   | exit **0** — [evidence](evidence/lint-web.meta.txt)                                                                                                                           |

Prerequisite Turbo build: fourteen qualification packages (same scope as DEV-07E-06).

## Remaining limitations

- Permanent expansion of `offscreen/backend-type-aware` / CI typed scope to the fourteen globs: **DEV-07E-08** only after this Change is accepted (not activated in this assignment).
- Full-repository typed coverage, frontend production scopes, and tests: still open beyond E-08.
- No operational migration or database qualification in this Change.

Joined `main` at `99191afb761568ec829f7eaa85d1e293a52ee0fd`.
