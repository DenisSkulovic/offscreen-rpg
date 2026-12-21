# CI and work-record state (2026-12-19, main e6c836bb8)

Read-only observations by the coordinator. The commands are named so each figure can be reproduced.

## CI on `main`

- `gh run list --workflow code.yml --branch main --limit 200` returned 164 failures, 36 cancellations and no success, back to 2026-12-08T23:55Z. Across all branches (limit 400), no run succeeded either. `docs.yml` had no success in the same window. `structure.yml` passes.
- Code checks run 50477301672 (merge e6c836bb8) failed in these jobs:
  - **code:** Check formatting (7 files); Lint (`library-web`, `stories-web`, `story-play`, `story-workbench-web`, `worker`); Unit tests (`@offscreen/api-integration#test`; two Worker tests need a built Story Play `dist`); Dependency rules (`no-cycle` in `story-play/test/spec/durable-harness.ts`; `usage-administration-importers` from `story-play/test/spec/{harness,usage-evidence}.ts`).
  - **infrastructure:** the Compose, host launcher and image source contracts (assertions on `kind-image-loader.mjs`, Redis config, OTLP and Temporal render).
  - **identity:** Identity checks (provider-free).
- Documentation checks run 50477301677: `pnpm docs:check` fails on 35 `remark-validate-links` findings. Most point into the deleted `docs/product/admin/`, or to source files the Story Play renewal removed.
- `packages/domain/story-play` and `tools/verification` define no `test` script. `turbo run test` and `pnpm coverage` therefore skip them, including all 247 Story Play cases.
- `pnpm check:structure` passes on `main`. It judges only the diff against `origin/main`, so on `main` it judges nothing.

## Work records

- `work/archive/2026-12/` holds 156 item folders, closed 2026-12-08 to 2026-12-11. All are past the two-day deletion rule. The only pruning commit is `b67e3a50a` (2026-12-10).
- Tracked lines, from `git grep -I -c -e '^' HEAD -- work`: archive 183,491; backlog 74,469; open 17,079; sessions 4,648; ledger 994.
- `pnpm repo:footprint --base de8a94f08` (2026-12-09 08:00 to e6c836bb8) gives:
  - work records +112,151 net;
  - code and config +55,040;
  - tests −35,019.
- The +47,764 counted for `packages/foundation/db` is seven generated Drizzle `migrations/meta/*_snapshot.json` files. The footprint tool classifies them as code.
- The Open table in [work/README.md](../../../README.md) lists 5 of the 9 folders under `work/open/`.
- In [Story Play renewal](../../story-play-renewal/implementation/EPIC.md), every SPR issue record says `planned` after the merge e6c836bb8. The worktrees `offscreen-rpg-spr-integration` and `offscreen-rpg-story-play-renewal` and their branches remain.
- [SPG-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/ec3f474089452d50f87eb65d5253837ffdcf5c98/work/archive/2026-12/story-play/2026-12-19--story-play-generation-step/implementation/spg-01-generation-step-replacement/ISSUE.md) is Cancelled and [GRAF-D01-04](../../grafana-observability/implementation/graf-d01-04-qualification/ISSUE.md) is Superseded, but both are still under `open/`.
- `work/open/domain-capabilities/` holds only an ignored `.log`. The item itself was archived on 2026-12-10.
- [STATUS.md](../../../../STATUS.md) still presents the 2026-11-27 baseline. The last session minutes are dated 2026-12-11.

## Tooling

- There is no `pre-commit` hook, and `package.json` has no `prepare` script, so a fresh clone installs no hooks. `pre-push` runs only the structure gate.
- In `turbo.json`, `lint` and `//#lint:root` are `cache: false`. No script and no workflow uses `--affected`.
- The structure rules (`eslint.quality.config.mjs`) are cyclomatic `complexity` 10, `max-lines` 300, `max-lines-per-function` 60, `max-params` 4 and `max-depth` 3. They cover `apps/*/{src,app}` and `packages/*/*/src` only, not `tools/`, `scripts/` or `infra/`. No cognitive-complexity or duplication rule exists.
- `eslint-suppressions.json` holds 112 violations in 56 files. `knip-inherited.json` lists 30 workspaces. Both retire under MONO-07.
- Coverage has no threshold by design ([MONO-17](../../strict-enforcement/mono-17-coverage-run/ISSUE.md)).
