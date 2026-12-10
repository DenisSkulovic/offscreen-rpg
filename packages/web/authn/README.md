# @offscreen/authn-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Browser sign-in and account screens, and the session owner scope that fences private browser state to one session.

## Entry points

| Entry | Contents |
| --- | --- |
| `@offscreen/authn-web` | `SignInScreen`, `AccountScreen`, `OwnerScope`, `PageIdentity` |

## Where to start

- `src/owner-scope.tsx`: `OwnerScope` holds one query client per session owner tag and removes the page's private state when the session ends or changes; `PageIdentity` supplies the tag to feature packages.
- `src/auth-client.ts`: the Better Auth browser client.
- `src/sign-in-screen.tsx`, `src/account-screen.tsx`.

## Not owned here

Server code, session issuance and verification (`@offscreen/authn` owns them; this package imports only `@offscreen/authn/schemas`); the database; the server session read (`apps/web`); other capability web packages. Boundary law: [the web family](../../../.agents/rules/architecture-boundaries.md#the-web-family--browser-side-packages).

```bash
pnpm --filter @offscreen/authn-web test
```
