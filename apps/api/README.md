# API (`@offscreen/api`)

Minimal NestJS HTTP host for Better Auth (GitHub OAuth), guarded web session aliases, terminal token introspection/revocation, database health, and structured logging.

## Entry and build

| Command | Purpose |
| --- | --- |
| `pnpm run build` | Compile TypeScript to `dist/` |
| `pnpm run typecheck` | Typecheck without emit |
| `pnpm start` | Run `dist/src/main.js` (optional `../../.env`) |
| `pnpm run dev` | Compile watch via dev-environment tooling |
| `pnpm run schema:generate` | Regenerate Better Auth Drizzle schema |

Process entry: [`src/main.ts`](src/main.ts) → [`createApp`](src/app.ts) with providers from [`src/bootstrap/api-providers.ts`](src/bootstrap/api-providers.ts).

## Registered routes (Nest + middleware)

| Route | Notes |
| --- | --- |
| `GET /api/health/live` | Liveness |
| `GET /api/health/ready` | Database connectivity |
| `GET /api/me` | Authenticated owner (canonical, not web v1 alias) |
| `GET /api/web/v1/me` | Guarded browser bootstrap alias |
| `POST /api/web/v1/session/refresh` | Session refresh alias |
| `POST /api/web/v1/session/sign-out` | Sign-out alias |
| `GET /api/terminal-auth/tokens/current` | Bearer terminal token introspection |
| `DELETE /api/terminal-auth/tokens/current` | Revoke current terminal token |
| `/api/auth/*` | Better Auth native handler |

Removed gameplay, admin, chamber, draft, storyteller, pairing and private foundation HTTP surfaces are not registered. Retired `/api/web/v1/*` paths are refused by the protocol matcher (they do not fall through as legacy).

## Dependencies and verification

Runtime: NestJS, Express, Better Auth, `@offscreen/db`, `@offscreen/cache` (adapter initialized at startup; simplification is a separate change), `@offscreen/identity-*`, `@offscreen/runtime-logging`.

Package tests: `pnpm test` under `apps/api` (provider-free unit/route tests). Broader HTTP checks live in `tools/api-integration` and require a disposable auth database; they are not run as part of this package script.

## Exports

`package.json` exports `./app`, `./auth`, `./auth-config`, `./config`, and `./lab-host-contract` for composition and integration harnesses.