# MONO-D01-02 | Source map

Planning base `main` `6bd3621a11feb8653702ed95ec1c311c22f27ff7` (source snapshot `3f3b228d05951c823bab6bc1f717b13518e069b3`; executable paths unchanged through planning base by GitHub compare). [accepted target](../../../../../designs/open/monorepo-engineering/OWNER-ACCEPTANCE.md) · [review](../../../../../designs/open/monorepo-engineering/AB-REVIEW.md). [Group](../../../../open/monorepo-engineering/README.md). Local dirty paths unobserved. No source authorization yet.

Actual paths: `eslint.config.mjs:42–93` web backend/client patterns; `:95–190` obsolete prefix and existing AST client guard; `:218–225` ignores; `:315–405` overwritten flat-config blocks; `eslint.web-negatives.config.mjs` replaces restrictions; runner `fixtures`, `expects` currently matches substrings across files and points to absent fixtures. `packages/web/authn/src/account-screen.tsx` type imports CurrentUser; app server wrappers use `server-only` and pure schema. `apps/web/next.config.ts` single `/api/:path*` rewrite; no route edits. `stack-web.md:116` labels obsolete rule. `lint:web` already includes grouped packages, actual ESLint plugin scope does not. No dependency or analyzer changes.

## R01-H02 exact production direct restriction parity

Rechecked `eslint.config.mjs` at `4eeb1451475b3e51b62583d065b59272866db76e` (blob `35d4ac4ed34c04760632e230366d5bcf4afb4e4a`), actual existing regex array at lines 124–132 and AST `ImportDeclaration` guard at 193–211. Current native browser patterns at 84–92 omit some of this set. Use the existing regexes unchanged as shared source, not a second hand-maintained deny registry. Native ESLint `patterns` regex entries use each regex's `.source`; preserve current `webBackendPatterns`, path restrictions, case behavior of existing groups and full flat-config composition. Existing regex coverage (JavaScript regex literals):

```js
/^server-only$/
/^@\/src\/server(\/|$)/
/(^|\/)src\/server(\/|$)/
/^(\.\.?\/)+(.*\/)?server(\/|$)/
/^@offscreen\/(db|admin|application|storyteller|workflows|worker|game-authority-protocol|object-storage|story-engine|cache|text-versioning|models|agents)(\/|$)/
/^@offscreen\/authn(\/db)?$/
/^node:/
```

The native browser block applies on existing app browser/feature paths and `packages/web/authn/src/**/*.{ts,tsx}` without requiring `use client`; static imports and reexports share the above deny set. Retain separate app-wide backend patterns outside browser block, the two existing story-interface path restrictions in their intended app production scope (and compose them when a matching browser block replaces options), the app-only AST guard for client directives, and actual app server wrapper allow behavior. Bare builtin names from `node:module` `builtinModules` are deduplicated and names prefixed `node:` excluded from the bare set; use exact native paths and same Set for existing AST guard. AuthN `/schemas` remains allowed; `/db` and root denied. Object storage root currently exists (`packages/foundation/object-storage/package.json`); the subpath negatives are literal import-rule tests, not claims that subpaths are exported. No new dependency on the evolving storage manifest. Do not broaden to transitive graph claims, dynamic imports, require or workflow determinism; C owns these. Diagnostic matrix in PROOF is required before join.
