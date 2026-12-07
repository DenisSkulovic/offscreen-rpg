# MONO-D01-07 | Source map

Verified at `main` `586d07efc8428a6e0b58a1b0799eb0fd2e11bc00` (clean). `module-graph.mjs` is unchanged since `5bf9111b7` (1,593 lines), as are `module-graph-core.mjs` (194), `module-graph.test.mjs` (1,247) and `host-domain-imports.mjs` (113, test 61). The §6.3 line numbers below still match.

## Parity ledger

Each row needs a fixture pair (positive, negative) against the production config unless marked `drop`. Line = the `code:` or `pushMismatch` line in `module-graph.mjs`, all re-verified.

| Code (line) | Native rule | Obligation |
|---|---|---|
| `undeclared-production-import` (1059) | `no-unresolvable` via pnpm isolation, or retained check | G-ISO cases P, N1, N3 (dev and optional), N4 (peer) |
| `undeclared-test-import` (1064, warning) | same | G-ISO case N2 |
| `unknown-workspace-package` (960) | `no-unresolvable` | `@offscreen/<missing>` |
| `unknown-export-subpath` (1015) | `no-unresolvable` | non-exported subpath |
| `unresolved-relative` (1084, warning) | `no-unresolvable` | missing relative target |
| `parse-failed` (264) | syntax owned by tsc/ESLint; analyzer execution fail-closed | D01-05 P5 accepted that neither analyzer rejects recoverable syntax; preserve actual failure handling |
| `package-dependency-cycle` (325), `package-source-cycle` (339), `domain-runtime-cycle` (362) | Branch B SCC residual for the package cycles; native `no-cycle` for file cycles | manifest cycle and cross-package cycle through distinct files; retain incumbent runtime-edge semantics |
| `package-type-only-cycle` (368), `domain-type-only-cycle` (374) | drop | `tsPreCompilationDeps false`; verify fixture: a type-only cycle is not reported |
| `forbidden-db-workspace-dependency` (736), `forbidden-db-domain-source-import` (987) | `db-package-leaf` and existing-suite DB manifest assertion | manifest-only declaration (all four fields; config only dev) and source edge from `packages/foundation/db/src` |
| `forbidden-db-export-subpath` (761), `forbidden-retired-db-import` (969) | manifest export-key assertion + `db-subpaths` and existing workspace-specific `no-unresolvable` error | extra export alias even without source imports; each retired DB subpath refused; root/migrate positive |
| `forbidden-migration-tool-runtime-closure` (892) | `no-import-tool` | runtime to `tools/db-migrations` |
| `forbidden-sql-free-closure` (874) | `sql-free`, `browser-no-server`, `schemas-pure` | `@offscreen/entitlements` and web closure; the authn root false positive absent |
| `forbidden-persistence-leaf-dependency` (785), `forbidden-persistence-leaf-source-import` (824) | drop (packages gone) | verify `identity-persistence`, `story-persistence` absent; names in `retired-identity` |
| `forbidden-production-application-import` (940), `forbidden-retired-contracts-dependency` (244), `forbidden-retired-contracts-import` (952), `forbidden-private-authority-protocol` (1027), `forbidden-pure-to-application` (1038) | `retired-identity` | one fixture per retired name set |
| `forbidden-engine-to-lab` (1052), `forbidden-authority-writer-import` (1132), `authority-writer-debt` (1128) | drop | `story-engine` named in `retired-identity` |
| `baseline-unavailable`, `parser-unavailable`, `manifest-unreadable`, `source-list-unavailable` (133, 153, 163, 171, 179, 199, 206) | depcruise run fails | not in the design's 27; D01-05 T06 nonzero cases for a missing tree and malformed manifest |

Also compare the constants that feed these codes (`FORBIDDEN_SQL_CLOSURE_PACKAGES`, `INTERFACE_LEAF_PACKAGES`, `SQL_FREE_CLOSURE_ROOTS`, `ALLOWED_DB_EXPORT_SUBPATHS`, `RETIRED_DB_EXPORT_SUBPATHS`, `FORBIDDEN_LEAF_TO_APPLICATION`): each name is either carried by a rule, or its workspace is verified absent and its denial is by `retired-identity`, or it is recorded as dropped with the evidence. Names that are incoming rather than retired (for example `@offscreen/admin`) are not added to `retired-identity`.

## Callers and instructions (verified lines)

| Path | Line | Fact | Disposition |
|---|---|---|---|
| `package.json` | 35-38 | four `repo:module-graph*`/`repo:host-domain-imports*` scripts | remove; add to `FORBIDDEN_ROOT_KEYS` (`root-command-surface.test.mjs`, now line 38) |
| `scripts/repo-tools/module-graph.mjs` | 20, 587 | imports `stripComments` from `host-domain-imports.mjs`, used by `collectRequireSpecifiers` | Branch B moves the helper (10 lines) into the reduced script |
| `.agents/rules/architecture-boundaries.md` | 12 | direction "enforced by lint and `pnpm repo:module-graph`" | rewrite to the laws `lint:deps` enforces |
| same | 111 | "activation work (not yet done, because no `web/*` package exists)" | stale; replace with the current web-family state |
| same | 136 | mechanical backstops list | `pnpm lint:deps` replaces `pnpm repo:module-graph` |
| `REPOSITORY-STRUCTURE.md` | 116, 123 | command list; sentence describing exit semantics | rewrite to `lint:deps` semantics |
| `.agents/rules/code-quality.md` | 152 | architecture-health review uses `pnpm repo:module-graph` | `pnpm lint:deps` |
| `docs/technical/platform/verification-programmes.md` | 100 | inherited module-graph `web -> authn -> drizzle-orm` failure with about 87 unresolved-relative warnings | remove the obsolete clause, keep the audit and lint items |
| `scripts/repo-tools/README.md` | 3, 29, 31 | `module-graph.mjs` description; AC08 and AC-M01 receipts | rewrite L3; delete the two obsolete receipts (history is in Git) |
| `ENGINEERING.md` | 92 | "dependency-cruiser becomes ... current commands below remain source-present" | rewrite to the landed state |

Current consumer evidence, main `7c896c717` includes Wave VI target `fb25d854f73d4f753b244bd7357ea041933ae6cb`: W6-01, W6-02, W6-04, W6-05 and W6-07b joined; previously identified remaining G01 consumers W6-03, W6-06, W6-07 and W6-08. Administration A is uncommissioned. T05 refreshes actual refs and open-packet census; the Wave VI owner acknowledged migration but has not released retirement. Other owners edit their own packets. Historical records stay as they are.

CI `.github/workflows/code.yml` `Dependency rule error gate`: the old `pnpm -s lint:deps --output-type json` forwards to a single native command only. T06 replaces it with a direct `pnpm exec depcruise` invocation matching the existing native globs and config, with the same `jq` guard; the compound ordinary command and fixtures still run in their existing steps.

## Restricted subpaths

Main `7c896c717` includes W6-04 and W6-07b source. The actual `module-graph.mjs` has `RESTRICTED_SUBPATH_IMPORTERS`. `packages/commerce/usage/package.json` exports `./composition` as `./dist/src/composition/index.js`; the permitted importer workspace paths are `packages/domain/story-play/` and `packages/commerce/usage/`. `packages/foundation/temporal-payloads/package.json` exports `./testing` as `./dist/testing.js`. The native config has not carried these yet. Carry both in T03 using actual resolved-path fixture evidence. Wave VI owns complementary ESLint composition (both allowed packages), `observeAttempt`, server-only Temporal classification and its domain/workflow rules.
