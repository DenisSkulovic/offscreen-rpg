# MONO-D01-05 | Source map

Verified at `main` `5bf9111b79002357d1065300a83e5a0db499ac20` (clean). Pins: Node 24.19.0, pnpm 11.19.0, Turbo 2.10.13, dependency-cruiser 18.9.0 (exact, from the owner receipts; not installed at planning).

## Anchors

| Anchor | Fact at base | Use |
|---|---|---|
| `package.json` | 76 scripts, no `lint:deps`; `devDependencies` has no `dependency-cruiser`; no `type` field | T02 adds the devDependency, T03 the scripts; config must be `.cjs` |
| `.npmrc` | `save-exact=true`, `engine-strict=true` | `pnpm add` writes the exact pin |
| `pnpm-workspace.yaml` | 9 workspace globs, `allowBuilds` of 7 names, one patch | No edit; new build script stops the Change |
| `.github/workflows/code.yml:80-82` | `Build` step has no `id`, runs `pnpm build`, `if` on `steps.dependencies.outcome` | After D01-04 the lines shift; locate by name |
| `.github/workflows/code.yml:168` | `ci_gate` needs `code` | No edit |
| `scripts/repo-tools/root-command-surface.test.mjs:16,41` | `REQUIRED_ROOT_KEYS`, `FORBIDDEN_ROOT_KEYS` | T03 adds `lint:deps` to required |
| `apps/web/tsconfig.json:13-14` | `baseUrl "."`, `paths {"@/*": ["./*"]}` | `tsConfig` stays unset; fixture proves `@/` unresolvable. No tracked file imports `@/` (`git grep` finds only the tsconfig line) |
| `packages/web/*/package.json` | `exports "." : "./src/index.ts"` (source export, no dist) | Web packages resolve into `src`; browser roots see them directly |
| `packages/platform/authn/package.json` | `./schemas` -> `dist/src/schemas.js` (a file); `./db` -> `dist/src/db/tables.js` | `schemas-pure` path `(dist/)?src/schemas` must match both a file and a directory form |
| `packages/foundation/object-storage/package.json` | `./testing` -> `dist/testing.js` (no `src` segment) | `testing-subpath-test-only` target path |
| `packages/foundation/db/package.json` | exports `.` and `./migrate` only | `db-subpaths` |
| `apps/api/package.json` | exports `./app`, `./config` | Sole `no-import-app` exception |
| `apps/web`: `app/`, `src/{config,server,test,app}` | `src/app` holds one test file; `'use client'` files: `apps/web/app/error.tsx`, `packages/web/authn/src/components/sign-{in,out}-button.tsx`, `packages/web/design-system/src/components/button.tsx` | Browser-root fixtures; the app `'use client'` shape is asserted against ESLint |
| `scripts/repo-tools/web-lint-negatives.mjs:53-168` | cases linted through the real ESLint config via stdin with synthetic filenames; client cases use `apps/web/src/features/lint-fixture` | T07 adds an `apps/web/app/` client case |
| `scripts/repo-tools/module-graph.mjs` | 27 result codes at the design lines (all re-verified); four more fail-closed codes at `:133,153,163,171,179,199,206` | Parity ledger in D01-07 |

## Source trees

The ratified command `depcruise "apps/*/{app,src,test}" "packages/*/*/{src,test}" "tools/*/{src,test,scripts}"` does not match the repository:

- `tools/verification` is a workspace with layout `runner/`, `resources/`, `suites/` and no `src|test|scripts`, yet the design's baseline expects 10 diagnostics there ([design §6.2](../../../designs/open/monorepo-engineering/WAVE-VII-CANDIDATE.md#62-known-baseline-violations)). The glob selects none of it.
- `tools/dev-environments` has no `package.json` (not a workspace) but has `src/` and `test/` (119 tracked files, recovery-only legacy), which the glob would select against no manifest.

Corrected command used by this packet (a superset for the named workspaces, workspace-only):

```bash
depcruise "apps/*/{app,src,test}" "packages/*/*/{src,test}" "tools/{api-integration,db-migrations}/{src,test,scripts}" "tools/verification/{runner,resources,suites}" --config .dependency-cruiser.cjs --output-type err-long
```

`packages/*/*/{src,test}` also matches `packages/web/*`; any workspace added later whose tree is not named is caught by the PROOF P0 coverage census, not silently skipped. This deviates from the ratified glob text only by covering a workspace the design intended to cover and excluding a non-workspace; the coordinator confirms it at commission (CHANGE T01 stop).

## Parity gaps found at verification

1. **Dev/optional workspace in production.** `module-graph.mjs:1055-1060` flags a production workspace import whose manifest field is not `dependencies`/`peerDependencies`. pnpm links `devDependencies` and `optionalDependencies` too, so isolation will not refuse it. Fixture N3 in T05.
2. **Package-level cycles.** `no-cycle` is file-level. `package-source-cycle` (`:339`) is a package SCC over source edges; because workspace edges resolve into each dependency's `dist`, two packages that import each other through different files form no file cycle. T06 must prove a cross-package cycle through distinct files is refused, trying `scope: "folder"` if the file rule misses it.
3. **Fail-closed operational codes.** `baseline-unavailable`, `parser-unavailable`, `manifest-unreadable`, `source-list-unavailable` are not in the 27. Their native equivalent is the depcruise run failing on missing config, bad glob or unreadable manifest; T06 proves a nonzero exit for a missing tree and a malformed manifest.
4. **Restricted subpaths.** `RESTRICTED_SUBPATH_IMPORTERS` does not exist on main (W6-04 T06 adds it). The config reserves one commented section; entries arrive from the owning Change or D01-07.
5. **No "tooling test group".** `module-graph.test.mjs` runs only through its root alias; CI runs only `ci-change-scope.test.mjs`. This packet adds `lint:deps:test` and a CI step, so fixtures gate.
