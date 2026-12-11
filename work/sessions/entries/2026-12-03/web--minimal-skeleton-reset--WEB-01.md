# WEB-01 | Minimal authenticated Next.js skeleton

**Date:** 2026-12-03  
**Integration:** `main`  
**Baseline:** `fed0d8a575cc68fd6e9052ef4bb4f4a7c500e31e`

## Retirement

- Removed the legacy `apps/web` feature packages (`src/features/`, `src/shared/`), demo/rules routes, Storybook, MSW worker, D08 fixture server code, and custom Web V1 browser transport.
- Removed API Web V1 modules (`web-v1-*`, `native-player-proof`, `web-owner-tag`) and the `lab-host-contract` export (no tracked workspace consumer).
- `GET /api/me` now uses ordinary Better Auth session resolution only, with `AuthGuard` on the controller.

## Surviving scaffold

Public `/`, `/sign-in`; authenticated `/stories`, `/stories/new`, `/stories/[storyId]`, `/play/[storyId]`, `/library`, `/storytellers`, `/account`; health probes; local-compat API rewrites for `/api/auth`, `/api/me`, `/api/health` only.
