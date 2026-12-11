# Unified preproduction construction visibility checkpoint on main

**Owner direction (2026-12-07):** bring all relevant current commissioned construction onto main so the emerging codebase and UI can be inspected. For this pass only, unfinished features, compile or test failures, pending review and pending qualification may reach main. Source visibility is not acceptance. All other safety, custody, authorization, financial, data and operational rules stand. This is a one-time, scope-bound exception, not a standing change to lane integration rules.

**Main before:** `e85768086da29bf88dcae40e2841a55bcd75ffd4`. Ordinary `--no-ff` merges; the originating branches and worktrees were not changed.

| Merged source                                | Exact SHA                                  |
| -------------------------------------------- | ------------------------------------------ |
| `change/wvw-r02-retrieval-correction`        | `a6433039930ed7283651691726840506fa6a7501` |
| `implementation/wave-vi-first-playable`      | `fb25d854f73d4f753b244bd7357ea041933ae6cb` |
| `change/w6-03-starter-content`               | `e2438eabf572bee43a539b80dd8c50b2698b5791` |
| `change/w6-08-http-surface`                  | `2ea2782589553b6d1fa7de64ca20c460336bdf89` |
| `change/w6-10b-library`                      | `47d41be72a59fba5d20e3492c9495cd9ec7f094c` |
| `implementation/ui-foundation`               | `892e9937af0f42dba13cc063ce19017e695b2f2c` |
| `change/graf-d01-01-sdk`                     | `45ab1d54df64681cb5f07dec9a4d3fa7b8a29f2a` |
| `change/graf-d01-02-native-assets`           | `4cf66a06a4b76b4d1106a411f990c70477d0263c` |
| `change/graf-d01-03-dev-binding`             | `f97e4cda55578bd283c8a3bbda7b08aa3ba9de09` |
| `change/graf-d01-04-qualification`           | `490f2914b89a4dd3a19f29bb647e09c9fffd6bcb` |
| `change/mono-d01-07-module-graph-retirement` | `abfe7083c008f77398a2ee3857b0ddcbea8d1c89` |

**Conflicts:** `pnpm-lock.yaml` (twice) was merged by `pnpm install --lockfile-only`; no version absent from both parents was introduced. `ENGINEERING.md` kept main's newer affected-selection text plus MONO-D01-07's `no-unresolvable` scope wording.

**Not merged:** `review/wvw-a04-saturation-candidate` (`5171f653a`): WVW-R02 records that A04 is reconciled by a later task and is not integrated on its own. Uncommitted work in any worktree was not copied.

**Observed on the merged code tree (`1a32a38a0`, Node 24.19.0):**

- `turbo run build typecheck --continue`: 44 of 46 tasks pass. `@offscreen/authn-web` typecheck fails (test users lack `ownerTag`); `@offscreen/api-integration` typecheck fails (`auth-email-disabled.test.ts` `Auth` type).
- `pnpm lint:deps`: 1 error, `no-dev-dep-in-production` in `packages/foundation/temporal-payloads/src/testing.ts`; 12 warnings.
- `repo:module-graph` fails with the same errors as main before; `docs-health` reports the same violations as main before.
- Tests, native database, Temporal, browser, Docker and CI qualification: NOT RUN.

**Known defect carried:** WVW-R02 T01 reads ranked search without the final locking effect settlement, so a revocation or attempt end committed after the snapshot opens can go unnoticed. Its packet says T01 is not integrable without that settlement. It is visible here under the owner exception; no app depends on `@offscreen/story-play`. It must not be activated before the settlement lands.

**Standing:** no Change is marked Done or archived by this checkpoint, no dependency gate is released, no migration was run (`0008`–`0010` are now in the main journal), nothing was deployed or activated. Lane owners keep their branches, remaining tasks, proof and acceptance, and merge main by ordinary merges at safe boundaries.
