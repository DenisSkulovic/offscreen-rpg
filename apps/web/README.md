# Offscreen Web

Minimal Next.js application shell for Offscreen RPG.

## Requirements

The requirement set of this application, in the [requirement-set shape](../../.agents/rules/documentation.md#requirement-sets). That the Web holds no database, authentication or storage credentials, that each process receives only its own role's secrets, and that development forwarding to an unverified API listener never happens are system requirements in [security boundaries](../../docs/system/security-boundaries.md#secrets-and-credentials).

### Purpose

Render the product's pages for the browser and read the current session on the server. The browser talks only to the API's routes; Web is not a second backend. Consumers: the browser.

### Required behavior

- In development only, Web forwards `/api` requests to the checkout's own API over HTTPS. It trusts exclusively that checkout's self-signed API certificate, with no global certificate authority or trust bypass, and verifies the peer before sending cookies or a body; a foreign listener on the API's address, including after the API is replaced, receives no cookie. In a deployment Web has no `/api` rewrite.
- Host development reads configuration only from the application's role configuration. Application-local dotenv files are refused before a supported host launch.

### Not required

- The release gateway's `/api` routing and direct deployed API traffic.

## Boundary laws (binding)

A conventional Next.js App Router foundation, nothing more. It owns routes, layouts, rendering/caching policy, metadata, the server session read, health endpoints and configuration. A page only **mounts** a screen; screens, feature state, hooks, forms and API clients live in workspace packages (`@offscreen/authn-web` under `packages/web/authn`). Never here: business rules, SQL/Drizzle, provider or AI calls, billing logic, workflow code, a component library, a custom server, homemade auth/data-fetching/caching, or `lib/`/`utils/` dumping grounds. Binding laws: [architecture boundaries](../../.agents/rules/architecture-boundaries.md).

## Layout

- `app/` — `/` (neutral), `/sign-in` and `/account` (screens from `@offscreen/authn-web`), health probes under `app/healthz/`
- `src/server/session.ts` — server-only session read: `GET {API_INTERNAL_URL}/api/me` with the cookie only, no cache, no redirects, 10 s deadline; 401 redirects to `/sign-in`, every other failure is an unavailable error, never a logout
- `app/globals.css`, `postcss.config.mjs` — the single Tailwind entry: imports `@offscreen/design-system/theme.css` and registers each activated app directory and workspace package with an explicit `@source`. `next.config.ts` `transpilePackages` and the `apps/web` dependencies name those same packages. JIT workspace source, no build step, no second compiler
- `src/config/api-internal-url.ts` — the API origin: `https://127.0.0.1:<port>` (explicit port 1024..65535) for `next dev`, `http://game-api:3001` in a deployment
- `next.config.ts` — security headers on every non-`/api` path; in `next dev` only, one native `/api/:path*` rewrite to the validated loopback HTTPS API (verified against the checkout's own certificate); no rewrites in any other phase (the Gateway owns `/api` in a deployment)

## Commands

```bash
pnpm --filter @offscreen/web dev        # via scripts/dev.sh web: role from .env.web, waits for the API over TLS
pnpm --filter @offscreen/web build
pnpm --filter @offscreen/web typecheck
pnpm --filter @offscreen/web test
```

Developer inspection panels are off unless the root `.env.web` has `OFFSCREEN_DEV_WORKBENCH=1`, which only `next dev` reads; the API must also list you ([local opt-in](../../docs/guides/development.md#developer-inspection-panels)).

**Known tooling limitation (E3 review M01):** the two story pages use the intentional `@story-host` alias. The E3 receipt recorded dependency-cruiser resolution warnings for it; the final join reported zero dependency-rule errors, not explicit closure of the warnings. The Web/dependency tooling owner should make the checker resolve the ordinary TypeScript alias and inspect the development adapter through its normal source scan, without globally suppressing unresolved imports. This is nonblocking and does not change the phase-specific Next.js release boundary.

Host development refuses app-local `.env*` files in `apps/web`; configuration is the root `.env.web`. A deployment supplies `API_INTERNAL_URL=http://game-api:3001`; with no valid binding `/healthz/ready` is 503 and private pages show the unavailable error. Private pages call `requireUser()` themselves; there is no layout- or proxy-level gate.
