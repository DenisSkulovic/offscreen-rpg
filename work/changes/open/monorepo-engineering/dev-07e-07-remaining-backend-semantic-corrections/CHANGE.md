# DEV-07E-07 | Remaining backend semantic corrections

**State: IMPLEMENTED — REVIEW PENDING (2026-12-09).** Compact direct Change. Four DEV-07E-06 selected-rule findings cleared across three production files. No maintained typed-block, root lint command, or CI expansion (DEV-07E-08).

## Custody

| Item | Value |
| --- | --- |
| Predecessor | [DEV-07E-06](../../../archive/2026-12/other/2026-12-09--dev-07e-06-remaining-backend-typed-qualification/CHANGE.md) joined `main` at `42294bd1b` |
| Review-time `main` | `400ccefe8ff0d69314adf2682ccc45d2c7ad2a4a` |
| Branch | `change/DEV-07E-07-remaining-backend-semantic-corrections` |
| Worktree | `/home/dskul/projects/offscreen-rpg-dev-07e-07` |
| Integration target | `main` (squash join after focused independent review) |
| Published candidate | `e0d59cc57ebdadbd9e6ef0deb4ee40bc12fb4b1c` (implementation `a2f25e4a39db651d44972f49b513384d9d7139d7`; `git ls-remote` matches HEAD) |

## Scope

| Site | Correction |
| --- | --- |
| `packages/domain/admin/src/operations.ts` `toAllowanceResult()` | Explicit `case 'commitUnknown':` sharing `refused('outcome_unknown')` before the defensive default |
| `packages/foundation/db/src/migrations/cli.ts` | Terminal `main().catch` with `formatMigrationFailure`; awaited `applyMigrations` without inner try/catch |
| `packages/platform/document-collections/src/search/bounded-match.ts` | Event-driven `close().catch(() => undefined)` on stop and worker error paths (memoized lifecycle unchanged) |

Test growth: extend existing abort witness in `bounded-match.test.ts` only — automatic cleanup releases permit before explicit `close`; repeated `close` remains safe.

## Source delta (vs `42294bd1b`)

| Area | Files | Insertions | Deletions | Net |
| --- | ---: | ---: | ---: | ---: |
| Production | 3 | 16 | 17 | **-1** |
| Tests | 1 | 9 | 0 | +9 |
| Work evidence | — | — | — | packet only |

`pnpm repo:footprint --base 42294bd1b`: code/config **-1** net; tests **+9**; work records **+12** (this packet).

## Proof

| Check | Result |
| --- | --- |
| `@offscreen/admin` typecheck + `test` (incl. `commitUnknown` mapping) | **31** pass |
| `@offscreen/db` typecheck; `migration-diagnostics` + `migration-target` unit | **10** pass |
| Compiled migration CLI without `DATABASE_URL` (child process) | exit **1**; sanitized stderr; no success line; no unhandled-rejection diagnostic — [evidence](./evidence/migration-cli.meta.txt) |
| `@offscreen/document-collections` typecheck + unit (incl. `bounded-match`, `grep-provider`) | **186** pass |
| Prettier + maintained `eslint.config.mjs` on changed paths | PASS |
| DEV-07E-01 `eslint.qualify-selected.config.mjs` on fourteen E-06 production globs (**162** files) | exit **0**; **0** errors; **0** warnings; **0** fatals; **0** selected-rule suppressions — [evidence](./evidence/typed-selected.meta.txt), [JSON](./evidence/typed-selected.json) |
| Standard `eslint.config.mjs` on same fourteen globs | exit **0**; **0**/**0** — [evidence](./evidence/standard.meta.txt) |
| `pnpm lint:typed` | exit **0** — [evidence](./evidence/lint-typed.meta.txt) |
| `pnpm lint:web` | exit **0** — [evidence](./evidence/lint-web.meta.txt) |

Prerequisite Turbo build: fourteen qualification packages (same scope as DEV-07E-06).

## Remaining limitations

- Permanent expansion of `offscreen/backend-type-aware` / CI typed scope to the fourteen globs: **DEV-07E-08** only after this Change is accepted.
- Full-repository typed coverage, frontend production scopes, and tests: still open beyond E-08.
- No operational migration or database qualification in this Change.

Stop before integration to `main`.