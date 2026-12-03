# Offscreen Web

Minimal Next.js application shell for Offscreen RPG.

## Boundary laws (binding)

A conventional Next.js App Router foundation, nothing more. It owns routes, layouts, rendering/caching policy, metadata, the access boundary (`proxy.ts`), root providers, the navigation shell, health endpoints and configuration. A page only **mounts** a screen; screens, feature state, hooks, forms and API clients live in workspace packages. Never here: business rules, SQL/Drizzle, provider or AI calls, billing logic, workflow code, a component library, a custom server, homemade auth/data-fetching/caching, or `lib/`/`utils/` dumping grounds. Binding laws: [architecture boundaries](../../.agents/rules/architecture-boundaries.md).

## Layout

- `app/` — public and authenticated routes (App Router)
- `src/lib/auth-client.ts` — Better Auth browser client (`better-auth/react`)
- `src/server/session.ts` — server-only session helper (`requireUser`)
- `next.config.ts` — native `headers()` sets nosniff, referrer policy, frame denial and a minimal CSP on every non-`/api` path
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