# MONO-D01-04 | Source map

Planning base `main` `6bd3621a11feb8653702ed95ec1c311c22f27ff7` (source snapshot `3f3b228d05951c823bab6bc1f717b13518e069b3`; executable paths unchanged through planning base by GitHub compare). [accepted target](../../../../designs/open/monorepo-engineering/OWNER-ACCEPTANCE.md) · [review](../../../../designs/open/monorepo-engineering/AB-REVIEW.md). [Group](../README.md). Local dirty paths unobserved. No source authorization yet.

`turbo.json` build ^build, typecheck ^build, test own build, test:fast ^build, dev persistent/uncached env. `apps/web` and `packages/web/authn` both vitest run for test/test:fast. Web typecheck next typegen then tsc --noEmit, tsconfig includes generated types/incremental. Cache dedicated build/cache-tests script separate. Baseline duplicate main compile exact manifest/script pairs:

- `apps/api/package.json`: `pnpm run build && node --test test/*.test.mjs`
- `apps/worker/package.json`: `pnpm run build && node --test test/*.test.mjs`
- `packages/commerce/entitlements/package.json`: `pnpm run build && node --test dist/test/unit/*.test.js`
- `packages/domain/content-packages/package.json`: `pnpm run build && node --test test/*.test.mjs`
- `packages/foundation/cache/package.json`: `tsc && rm -rf build/cache-tests && tsc -p tsconfig.test.json && node --test build/cache-tests/test/unit/**/*.test.js`
- `packages/foundation/db/package.json`: `tsc && node --test dist/test/unit/*.test.js`
- `packages/foundation/document-versioning/package.json`: `pnpm run build && node --test test/unit/*.test.mjs test/integration/*.test.mjs`
- `packages/foundation/object-storage/package.json`: `pnpm run build && node --test test/unit/*.test.mjs`
- `packages/foundation/observability/package.json`: `pnpm run build && node --test test/unit/*.test.mjs`
- `packages/platform/authn/package.json`: `tsc && node --test dist/test/*.test.js`

Direct supported route candidates in `docs/runbooks/local-integration-tests.md` (DB package test); existing `ENGINEERING.md` --tasks and `docs/runbooks/local-development.md` fast aliases; root/CI `test:fast`, app/library manifest aliases and root fixture; `affected-check.mjs:11,181–201,303–331,430–434`; wiki-core self-test strings are historical synthetic fixture inputs, no edit. Native receipt showed baseline propagates buildless and shared config, but not .node-version; tested candidate included transit, trimmed graph not run. Actual generated output and complete current direct compiled-call migration remains a planner release gate. No broad task to investigate delegated.
