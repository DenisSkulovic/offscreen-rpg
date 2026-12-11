# DEV-05B | Consolidate web TypeScript compiler preset

Compact direct Change, commissioned by the owner on 2026-12-09. **Done at source scope.** Candidate `4a3fdba22cf2bde239bfa7f32149eb33ba77d64c` independently accepted by ChatGPT on 2026-12-09. Squash-joined to `main` at `82be1dc21` (candidate `4a3fdba22`).

## Outcome

Add shared `@offscreen/config/typescript/web` preset (`lib`, `module`/`moduleResolution`, `noEmit`, `isolatedModules`). Point ten frontend `tsconfig.json` files (`apps/web` and nine `packages/web/*` production configs) that duplicated those five options at `base` to the preset instead. Preserve JSX, Next.js options, path aliases, plugins, include/exclude arrays, Node types in `http`, and Storybook inputs in `design-system`. No change to `base.json`, `node.json`, or Turbo `globalDependencies`.

## Baseline

| Ref                | SHA                                    |
| ------------------ | -------------------------------------- |
| Integration target | `main` `340b10e3a` (post DEV-05A join) |
| Branch             | `change/DEV-05B-typescript-web`        |

## Proof

| Check                                                       | Result                                                                                                 |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `tsc --showConfig` before/after (10 affected configs)       | PASS — sorted `compilerOptions`, `include`, `exclude`, and `files` identical for every affected config |
| `pnpm turbo run typecheck --filter=@offscreen/web`          | PASS — 16/16 tasks (candidate); join tree rerun PASS                                                   |
| `pnpm exec prettier --check` on changed configuration paths | PASS                                                                                                   |

NOT RUN: CI, full workspace typecheck/build.

## Changed paths

- `packages/foundation/config/typescript/web.json` (new)
- `packages/foundation/config/package.json`
- `apps/web/tsconfig.json`
- Nine `packages/web/*/tsconfig.json` files: `admin`, `authn`, `design-system`, `document-viewer`, `http`, `library`, `stories`, `story-play`, `story-workbench`
