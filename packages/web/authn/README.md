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

## Development

`pnpm test:unit --filter=@offscreen/authn-web` runs the specification tests, titled by the `AW` IDs they prove; expected failures mark `(not built)` statements.

## Known gaps

- No settings screen yet (AW-10 to AW-13); it needs the settings storage and route written into [Authn](../../platform/authn/REQUIREMENTS.md) and the API.
- The sign-in and sign-out buttons restyle the design-system Button for the 44 px target, which the design system has no size for (AW-25 waits on it).
- `callbackURL` and `errorCallbackURL` are better-auth's option names and fail the naming lint rule; they cannot be renamed.
- The owner-scope test reaches into the scope's QueryClient through a module variable, which the React Hooks lint rule rejects.
