# HOR Commerce Renewal 01 | Establish Usage workspace

**When:** 2026-12-02  
**Baseline:** `df898cdce51bd5baa5379e57a79e29ce786a1cad`  
**Authority:** owner HOR direct-main exception  
**Scope:** mechanical relocation `packages/commerce/usage-custody` → `packages/commerce/usage`, workspace `@offscreen/usage-custody` → `@offscreen/usage`; consumer manifests, compiled-artifact paths, lockfile importers and current README/contract/technical doc links. No SQL, transaction, financial semantic, factory export or persisted identifier changes.

## Integrated

- Git rename of full custody tree to `packages/commerce/usage/`; package name `@offscreen/usage`.
- Executable consumers updated: `packages/ai/inference`, `tools/db-migrations`, `tools/inference-custody`, `tools/verification` (+ qualification harness relative dist paths).
- Current docs: `packages/README.md`, `packages/commerce/README.md`, commerce/inference contracts and READMEs, `docs/technical/platform/inference.md`, `spending-and-entitlements.md`, `storyteller/provider-boundary.md`.
- `pnpm-lock.yaml` importer entries retargeted (`packages/commerce/usage`, `@offscreen/usage` links).
- Preserved: historical session receipts, archived change evidence, dispatch-permit/reserve-handle prefixes, factory names, internal layout, usage-policy workspace.

## Verification

| Gate | Result |
| --- | --- |
| `@offscreen/usage` typecheck | PASS (repo-root `tsc`, bypass pnpm install hook) |
| `@offscreen/usage` build | PASS |
| `@offscreen/usage` unit suite (`dist/test/unit/**/*.test.js`, 15 files) | **337/337** PASS |
| Root `pnpm install` | **BLOCKED** (`apps/api` missing `@offscreen/game-authority` workspace) |
| `tools/db-migrations` typecheck | **NOT RUN** (tsconfig extends `@offscreen/config` unavailable without workspace install) |
| `tools/verification/.../qualify.test.mjs` | **NOT RUN** (workspace install blocked; paths updated in source) |

## Residual obligations

- Restore root workspace install before offline inference qualification harness and db-migrations package typecheck.

## Publication

Published SHA: `13570e4696ed18e0a97050dbd6e0e8cc212b0d07` (`origin/main` equals local HEAD at push).