# DEV-05B | Consolidate web TypeScript compiler preset

Compact direct Change, commissioned by the owner on 2026-12-09. **Implemented — acceptance pending** (branch pushed for review; not merged to `main`).

## Outcome

Add shared `@offscreen/config/typescript/web` preset (`lib`, `module`/`moduleResolution`, `noEmit`, `isolatedModules`). Point ten frontend `tsconfig.json` files (`apps/web` and nine `packages/web/*` production configs) that duplicated those five options at `base` to the preset instead. Preserve JSX, Next.js options, path aliases, plugins, include/exclude arrays, Node types in `http`, and Storybook inputs in `design-system`. No change to `base.json`, `node.json`, or Turbo `globalDependencies`.

## Baseline

| Ref | SHA |
| --- | --- |
| Integration target | `main` `340b10e3a` (post DEV-05A join) |
| Branch | `change/DEV-05B-typescript-web` |

## Proof

| Check | Result |
| --- | --- |
| `tsc --showConfig` before/after (10 affected configs) | PASS — sorted `compilerOptions`, `include`, `exclude`, and `files` identical for every affected config |
| `pnpm turbo run typecheck --filter=@offscreen/web` | PASS — 16/16 tasks |
| `pnpm exec prettier --check` on changed configuration paths | PASS |

NOT RUN: CI, full workspace typecheck/build, merge to `main`.

## Changed paths

- `packages/foundation/config/typescript/web.json` (new)
- `packages/foundation/config/package.json`
- `apps/web/tsconfig.json`
- Nine `packages/web/*/tsconfig.json` files: `admin`, `authn`, `design-system`, `document-viewer`, `http`, `library`, `stories`, `story-play`, `story-workbench`