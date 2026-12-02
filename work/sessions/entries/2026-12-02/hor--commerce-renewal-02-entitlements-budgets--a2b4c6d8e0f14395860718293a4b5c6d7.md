# HOR Commerce Renewal 02 | Entitlements and budgets

**When:** 2026-12-02  
**Baseline:** `8262e7c3ea81c1621859028038f9e5b7c0430df3`  
**Authority:** owner HOR direct-main exception  
**Scope:** mechanical split `packages/commerce/usage-policy` → `packages/commerce/entitlements` (`@offscreen/entitlements`) and budget modules → `packages/commerce/usage/src/budgets/` (`@offscreen/usage/budgets`); consumer manifests, lockfile, current docs and offline tests. No semantic, SQL, or financial behavior changes.

## Integrated

- Renamed workspace `@offscreen/usage-policy` → `@offscreen/entitlements`; modules `policy.ts`, `resolution.ts`, `dispatch-authority.ts` with exports `/policy`, `/resolution`, `/dispatch-authority`.
- Budget modules flat under `usage/src/budgets/`; barrel `index.ts` export `./budgets`.
- Tests: policy + resolution remain in entitlements; `allocation-plan` and `window-semantics` under `usage/test/unit/budgets/`.
- Updated consumers in commerce/usage, apps/api, domain/storyteller, platform/lab-support, tools/api-integration, tools/chamber (where present), eslint module path, module-graph, pnpm-lock importers.
- Current navigation: `packages/README.md`, `packages/commerce/*`, inference/spending technical docs, commerce contracts (ratified body preserved; ownership table rows retargeted).

## Verification

| Gate | Result |
| --- | --- |
| `@offscreen/entitlements` typecheck | PASS (repo-root `tsc`, bypass pnpm install hook) |
| `@offscreen/entitlements` build | PASS |
| `@offscreen/entitlements` unit suite | **12/12** PASS |
| `@offscreen/usage` typecheck | PASS |
| `@offscreen/usage` build | PASS |
| `@offscreen/usage` unit suite (`dist/test/unit/**/*.test.js`, incl. `budgets/`) | **362/362** PASS |
| **Combined offline** | **374/374** PASS |
| Root `pnpm install` | **BLOCKED** (`apps/api` missing `@offscreen/game-authority` workspace) |
| `packages/story-engine` consumer refresh | **NOT IN WORKTREE** (no checkout on disk; imports updated only where paths exist) |

## Residual obligations

- Restore root workspace install before repo-wide `pnpm --filter` qualification.
- Refresh `packages/story-engine` (and any other absent leaves) against new import paths when those workspaces are present in the checkout.

## Publication

Published SHA: `7b899b3de32400da03469b604d03fb1e7a1d01ff` (HOR scope); receipt SHA fix on `0119c32388eb0f8371c468b2c988acc8174d3c3b` (`origin/main` equals local HEAD).  