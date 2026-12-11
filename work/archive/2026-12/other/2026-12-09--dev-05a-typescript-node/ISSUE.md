# DEV-05A | Consolidate Node.js TypeScript compiler preset

Compact direct Change, commissioned by the owner on 2026-12-09. **Done at source scope.** Candidate `54fb5067ed5d2197c6618083415694b133e07e8a` independently accepted by ChatGPT on 2026-12-09. Squash-joined to `main` at `740f5a3e6` (candidate 54fb5067).

## Outcome

Add shared `@offscreen/config/typescript/node` preset (`module`/`moduleResolution` `NodeNext`, `declaration` true). Point twenty production Node package/app `tsconfig.json` files that duplicated those three options at `base` to the preset instead. Broaden Turbo `globalDependencies` to `packages/foundation/config/typescript/*.json`. No web, test-only, or `noEmit` configs migrated.

## Baseline

| Ref                | SHA                                    |
| ------------------ | -------------------------------------- |
| Integration target | `main` `172e64e4e` (post DEV-04B join) |
| Branch             | `change/DEV-05A-typescript-node`       |

## Proof

| Check                                                                                                        | Result                                                                                                 |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `tsc --showConfig` before/after (20 production configs)                                                      | PASS — sorted `compilerOptions`, `include`, `exclude`, and `files` identical for every affected config |
| `pnpm turbo run typecheck --filter=@offscreen/api --filter=@offscreen/worker --filter=@offscreen/story-play` | PASS — 20/20 tasks                                                                                     |
| `pnpm exec prettier --check` on changed configuration paths                                                  | PASS                                                                                                   |

NOT RUN: CI, full workspace typecheck/build.

## Changed paths

- `packages/foundation/config/typescript/node.json` (new)
- `packages/foundation/config/package.json`
- `turbo.json`
- Twenty production `tsconfig.json` files listed in the implementation commission (apps `api`/`worker`; domain, foundation, platform, commerce, ai packages; `tools/db-migrations`)
