# MONO-D01-04 | Source map

- **Verified at:** `main` `3a23a33037b8d5906a6ca857305ff316bca10c31`. The shared checkout was clean at inspection.
- **Workspaces:** 22 non-root workspace manifests (`pnpm-workspace.yaml`).
- **Pins:** Node 24.19.0, pnpm 11.19.0, Turbo 2.10.13, TypeScript 5.9.3.

## Census command

```bash
for f in $(git ls-files '*package.json'); do
  node -e 'const f=process.argv[1];const p=require("./"+f);for(const[k,v]of Object.entries(p.scripts??{}))if(/^(build|typecheck|test)(:|$)/.test(k))console.log(f,k,v)' "$f"
done
cat <workspace>/tsconfig*.json   # for every workspace with a tsc build or compiled test
```

## In-repo patterns

| Pattern | Exactly what it does |
|---|---|
| `packages/foundation/cache` (dedicated clean test emit) | `tsconfig.json` compiles `src` → `dist`. `tsconfig.test.json` extends it with `rootDir "."`, `outDir build/cache-tests`, `declaration false`, and includes src plus unit and integration tests. `test` runs `rm -rf build/cache-tests && tsc -p tsconfig.test.json && node --test build/cache-tests/test/unit/*.test.js …`. `typecheck` checks both configs. A leading `tsc` builds `dist` for `test/public/exports.test.mjs`. |
| `packages/ai/models` (native TypeScript) | Integration tests are `.ts` files run directly (`node --test test/integration/<x>.test.ts`) through Node 24 type stripping. They import the package's built `../../dist/...`. Per-suite `tsconfig.<x>-test.json` files use `noEmit`, `allowImportingTsExtensions` and, for two suites, `erasableSyntaxOnly`. Unit tests are `.mjs` files against `dist`. |

## Workspace census and technique

The census lists every workspace whose test runs compiled output from a directory that nothing cleans.

- **Family A:** the test glob runs compiled `dist/test`.
- **Family B:** `.mjs` or `.ts` tests import the package's uncleaned `dist`.
- **Not affected:** Web, Authn Web and Design System (Vitest, JIT, no build), and `foundation/config` (no build).

| Workspace | Module, tsconfig today | Family | Technique and reason |
|---|---|---|---|
| `packages/foundation/db` | CJS; one `tsconfig.json`, rootDir `.`, includes src+test → `dist/src`, `dist/test` | A | Clean emit into `build/`. Native is unsuitable: CJS extensionless relative imports (`'../../src/config'`) do not resolve to `.ts`, and `src/migrations/errors.ts` uses parameter properties, which cannot be erased. |
| `packages/commerce/usage` | CJS; same shape | A | Clean emit. Parameter properties in `src/dispatch.ts`, `operations.ts` and `settlement.ts`. |
| `packages/domain/storyteller` | CJS; same shape | A | Clean emit. Parameter properties in `src/profiles/results.ts` and `skills/blob-store.ts`. |
| `packages/domain/stories` | CJS; same shape. Landed with Wave V on main `c7ed34cd2` | A | Clean emit. `.js` specifiers and parameter properties in `src/stories/results.ts`. Depth-sensitive fixture comment uses `build/test/fixtures`. |
| `packages/domain/story-play` | CJS; same shape. Landed with Wave V on main `c7ed34cd2` | A | Clean emit. `.js` specifiers and parameter properties in admission, content, publication, working and writer sources. Depth-sensitive fixture comment uses `build/test/fixtures`. |
| `packages/platform/document-collections` | CJS; same shape, lib ES2024 | A | Clean emit. CJS `.js` specifiers do not map to `.ts` under type stripping. Wave V added unit and integration tests; the same `build/test` globs cover them. |
| `packages/commerce/entitlements` | CJS; same shape | A | Clean emit, for the same reason. |
| `packages/platform/authn` | ESM; includes src+test+scripts | A | Clean emit. Native execution would need every relative `src` specifier rewritten to `.ts`. |
| `tools/db-migrations` | CJS; src+test; `scripts/check-schema.mjs:54` imports `../dist/src/canonical-snapshot.js` | A+B | Clean emit for `test/*.ts`. `rolling-guards.test.mjs` keeps using its own `dist` through the Turbo build edge. |
| `tools/api-integration` | ESM; tests only (`test/**/*.ts`), no src; tests import only workspace packages and builtins | A | **Native TS** (models pattern). There is nothing to compile, no relative imports and no decorators. Its `build` output, `dist`, is retired. |
| `apps/api` | ESM; src → `dist/src`; `experimentalDecorators` + `emitDecoratorMetadata` (Nest) | B | Clean `dist` build only. Its tests stay `.mjs`. Native execution is excluded because decorator metadata needs an emit. |
| `apps/worker`, `domain/content-packages`, `foundation/object-storage`, `foundation/observability`, `foundation/text-versioning` | src → `dist` | B | Clean `dist` build; remove `pnpm run build &&`. Wave V replaced text-versioning: the object-storage dependency and the integration suite are gone, and `test` runs `test/unit/*.test.mjs` only. |
| `foundation/cache` | as above | B | Clean `dist` build; remove the leading `tsc &&` from `test` and `test:integration` (its integration test does not import `dist`). |
| `ai/agents`, `ai/models` | src → `dist`; tests already have no build prefix | B | Clean `dist` build only. |

The source-to-test mapping relies on two facts:

- Every Family A source test is under `test/` at depth 1 or 2.
- The `dist/test/fixtures` depth arithmetic is preserved by `outDir build` with `rootDir "."`. The depth-sensitive anchors are:
  - `usage`, `storyteller`, `document-collections`, `stories` and `story-play` `test/fixtures/postgres.ts` (`'../../../../../..'`)
  - `db` `test/integration/db.integration.ts:26-27` and `test/unit/migration-journal.test.ts:342`
  - `usage` `test/unit/permit.test.ts:309`, which reads `src/dispatch.js` next to the test emit

Source test files at base:

| db | authn | entitlements | db-migrations | usage | storyteller | document-collections | api-integration |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 7 | 1 | 3 | 1 + `scripts/rolling-guards.test.mjs` | 6 | 5 | 6 | 4 |

## Target scripts and configs

| Workspace | Target |
|---|---|
| Family A `tsconfig.json` | `include` becomes `["src/**/*.ts"]` and nothing else changes, so the `dist/src/**` export paths stay intact. |
| Family A new `tsconfig.test.json` | `{"extends":"./tsconfig.json","compilerOptions":{"outDir":"build","declaration":false},"include":["src/**/*.ts","test/**/*.ts"]}`. Authn also includes `"scripts/**/*.ts"`. |
| Family A `build` | `rm -rf dist && tsc` |
| Family A `typecheck` | `tsc --noEmit && tsc --noEmit -p tsconfig.test.json` |
| Family A `test` | `rm -rf build && tsc -p tsconfig.test.json && node --test build/test/<same glob as today>`. The glob is `unit/*.test.js` for db, usage, storyteller, document-collections and entitlements, and `*.test.js` for authn. db-migrations appends ` && node --test scripts/rolling-guards.test.mjs`. |
| Family A `test:integration` (db, usage, storyteller, document-collections) | `rm -rf build && tsc -p tsconfig.test.json && node --test --test-concurrency=1 build/test/integration/*.integration.js` |
| `tools/api-integration` | Delete `build`. `typecheck`: `tsc --noEmit`. `test`: `node --test test/*.test.ts`. `test:integration`: `node --test test/auth-options.test.ts test/auth-config.test.ts test/auth-email-disabled.test.ts test/bootstrap.test.ts`. `tsconfig.json` sets `rootDir "."`, `noEmit`, `erasableSyntaxOnly` and `verbatimModuleSyntax`, keeping `include: ["test/**/*.ts"]`. |
| Family B `build` | `rm -rf dist && <current build>`, for example `rm -rf dist && tsc -p tsconfig.json` in the API. |
| Family B `test` | the current command minus its leading `pnpm run build && ` or `tsc && `; the globs are unchanged |

## Graph, CI and callers

| Anchor | Fact at base | Change |
|---|---|---|
| `turbo.json` | `build` `^build` with outputs `dist/**` and `.next/**`; `typecheck` `^build`; `test` own `build`; `test:fast` `^build`; `dev` uncached | Add `globalDependencies: [".node-version"]`. Add `@offscreen/web#test`, `@offscreen/authn-web#test`, `@offscreen/design-system#test` and `@offscreen/api-integration#test` with `dependsOn ["^build"]` and `outputs []`. Add `@offscreen/web#typecheck` with `dependsOn ["^build", "build"]` and `cache: false` (the own-package `build` edge serializes the two `.next` writers; see §Cache). Add `@offscreen/web#build` with `dependsOn ["^build"]`, the existing `.next` outputs and `cache: false`; it does not depend on `typecheck`. Delete `test:fast`. |
| root `package.json:23-25` | `test:fast`; `test:db` builds `dist` first; `test:auth` uses `turbo run build --filter=@offscreen/api-integration` | Delete `test:fast`. `test:db` becomes `pnpm --filter @offscreen/db test:integration` (self-contained, no workspace build dependencies). `test:auth` becomes `turbo run build --filter=@offscreen/api-integration^... && pnpm --filter @offscreen/api-integration test:integration`. |
| `apps/web`, `packages/web/authn`, `packages/web/design-system` `package.json` | `test:fast: vitest run` duplicates `test` | Delete it. |
| `.github/workflows/code.yml:74-79` | `pnpm test:fast` and `turbo run test --filter=!@offscreen/web` | Replace with one `Unit tests` step running `pnpm test`, with the same `if:`. |
| `scripts/repo-tools/root-command-surface.test.mjs:26` | requires `test:fast` | Move `test:fast` to `FORBIDDEN_ROOT_KEYS`. |
| `scripts/repo-tools/affected-check.mjs:11,177-205,430-434` | `ALLOWED_TASKS` includes `test:fast`; `parseTurboDryRunJson` treats a missing `tasks` as `[]` | See T06. |
| Direct callers | Listed below | Change each to `pnpm exec turbo run test --filter=<pkg>`. |
| Documentation of compiled paths and fast aliases | Listed below | Update to the current commands and paths (T07). |
| Unchanged | `packages/foundation/db/README.md:43` and `packages/platform/authn/README.md:15` | Both stay correct because Family A tests are self-contained. |

Direct callers:

- `apps/api/README.md:42`
- `apps/worker/README.md:9`
- `docs/runbooks/content-package-authoring.md:10`
- `packages/foundation/cache/README.md:55`
- `packages/foundation/object-storage/README.md:92`
- `docs/technical/platform/verification-programmes.md:28`

Documentation of compiled paths and fast aliases:

- `packages/commerce/README.md:32`
- `packages/commerce/entitlements/README.md:29,45`
- `packages/commerce/usage/README.md:21-22`
- `docs/technical/platform/verification-programmes.md:99`
- `ENGINEERING.md:102`
- `docs/runbooks/local-development.md:70`
- `docs/runbooks/local-integration-tests.md:11,17`
- `.agents/rules/verification.md:86`
- `tools/api-integration/README.md:16`
- `tools/api-integration/test/README.md:21`
- the source comments in the three Family A `test/fixtures/postgres.ts` files that say `dist/test/fixtures`

## Cache

These rules apply [design §5](../../../../../designs/open/monorepo-engineering/WAVE-VII-CANDIDATE.md#5-output-and-cache-policy).

| Concern | Disposition |
|---|---|
| Test tasks writing `dist` | Today 13 `test` scripts recompile into `dist`, through `tsc &&` or `pnpm run build &&`, while declaring `outputs: []`. That makes them undeclared concurrent writers. After T01–T04, no `test*` script writes `dist`. |
| Compiled tests restored as build outputs | Removed. Family A compiles its tests in the `test` task into `build/`, which is not a Turbo output. API integration runs source. |
| `tsc` package `build` | Cache stays on. All 16 (API integration loses its build) meet the eligibility conditions: a clean compile, no wildcard or directory export (verified at base), and no code that scans `dist`. Family B tests and `db-migrations/scripts/check-schema.mjs` import explicit `dist` paths; they do not scan it. The measured residual is an orphan file in local `dist` after a Turbo restore ([discriminator §B](../../../../../designs/open/monorepo-engineering/WAVE-VII-DISCRIMINATOR-PROOF.md#b-output-correctness-same-cure-in-both)). `.dockerignore` excludes `**/dist`, and CI keeps no cache. |
| Web `typecheck` and `build` | `cache: false` for both, because restoring `.next` is not proven. **Output ownership (Next 16.3.5, read from `node_modules/next/dist`):** `next build` starts by recursively deleting `distDir` (`.next`) except `cache`, `dev`, `lock` and `trace` (`build/index.js`, `cleanDistDir`), then writes `.next/types`, `standalone`, `static` and the server output. `next typegen` writes `.next/types/{routes.d.ts,validator.ts,cache-life.d.ts,root-params.d.ts}` (`cli/next-typegen.js`), and `apps/web/tsconfig.json` `include` makes `tsc --noEmit` read `.next/types/**`. The two tasks therefore share `.next/types`, and `next build` deletes it. Two Turbo tasks in one invocation (`turbo run build typecheck`) run concurrently by default, so `cache: false` is not protection. **Resolution:** native ordering `@offscreen/web#typecheck` `dependsOn ["^build", "build"]`. Typecheck then always runs after the Web build and never overlaps it; `next typegen` regenerates an existing `.next/types` idempotently. The reverse edge (build after typecheck) is not used because `infra/images/Dockerfile.web` runs `turbo run build --filter=@offscreen/web`, which would pull typecheck into the INFRA-owned release image build; with the chosen edge the Docker release contract is unchanged. Cost: `turbo run typecheck --filter=@offscreen/web` now runs the Web production build first. `next dev` writes `.next/dev` (persistent, uncached) and is not scheduled with these tasks. |

## Refresh against main `c7ed34cd2`

Wave V is on main. This Change was refreshed onto that revision before the join. The census rows above include the landed task-script changes:

- `packages/domain/stories` and `packages/domain/story-play` use the Family A cure. Both compiled `dist/test` at landing and have parameter properties, so native TypeScript execution does not apply.
- `text-versioning` keeps the Family B clean build. Its test command is the Wave V unit glob with the leading `pnpm run build &&` removed. The object-storage dependency stays removed.
- `document-collections` keeps the Family A cure and the new `@offscreen/text-versioning` dependency. New unit tests run from `build/test/unit`. Integration files compile with `tsconfig.test.json` and are not executed here.
- `db-migrations` keeps the Family A cure and the new `@offscreen/stories` and `@offscreen/story-play` dependencies.

`packages/foundation/temporal-payloads` is not on this main. Wave VI still owns it. This Change does not add that workspace.

## Gaps

- **d08 scripts.** `tools/api-integration/scripts/d08-native*.mjs` reference `dist/test/helpers/d08-native-fixture.js`, whose source was deleted at `0e068a1ab`, and a package `build`. No script runs them. Their disposition belongs to the D08/legacy retirement owner, and this Change does not edit them. The local checkout still holds orphan `tools/api-integration/dist/test/helpers/*.js` files, which shows the defect. Generated output in other checkouts is not touched.
- **Concurrency.** Concurrent writers outside one Turbo run, such as two terminals or `tsc --watch`, are unmeasured. None exists in `scripts/dev.sh`.
