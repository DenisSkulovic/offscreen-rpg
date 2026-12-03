# Offscreen Web

Minimal Next.js application shell for Offscreen RPG.

## Layout

- `app/` — public and authenticated routes (App Router)
- `src/lib/auth-client.ts` — Better Auth browser client (`better-auth/react`)
- `src/server/session.ts` — server-only session helper (`requireUser`)
- `src/server/web-profile.ts` — deployment profile and API binding resolver
- `proxy.ts` — local/dev `/api` admission before config rewrites
- `app/healthz/` — liveness and readiness probes

## Profiles

Set `OFFSCREEN_WEB_PROFILE`:

- `local-compat` — loopback API rewrites for `/api/auth`, `/api/me`, `/api/health`
- `dev-slot` — namespace-derived in-cluster API origin (development server only)
- `release-edge` — standalone artifact with zero browser API rewrites

## Commands

```bash
pnpm --filter @offscreen/web dev
pnpm --filter @offscreen/web build
pnpm --filter @offscreen/web typecheck
pnpm --filter @offscreen/web test
```

Authenticated routes call `requireUser()` on each page. The authenticated layout adds navigation only; it is not the sole authorization boundary.