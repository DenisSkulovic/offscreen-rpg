# @offscreen/authn-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Browser sign-in and account screens, and the session owner scope that fences private browser state to one session.

## Entry points

| Entry                  | Contents                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `@offscreen/authn-web` | `SignInScreen`, `AccountScreen`, `OwnerScope`, `PageIdentity`, `returnDestination` |

## Where to start

The [file list](REQUIREMENTS.md#files) names every source file and its job.

## Development

`pnpm test:unit --filter=@offscreen/authn-web` runs the specification tests, titled by the `AW` IDs they prove; expected failures mark `(not built)` statements.

## Known gaps

- No settings screen yet (AW-10 to AW-13); it needs the settings storage and route written into [Authn](../../platform/authn/REQUIREMENTS.md) and the API.
- The sign-in and sign-out buttons restyle the design-system Button for the 44 px target, which the design system has no size for (AW-25 waits on it).
- `callbackURL` and `errorCallbackURL` are better-auth's option names and fail the naming lint rule; they cannot be renamed.
- The owner-scope test reaches into the scope's QueryClient through a module variable, which the React Hooks lint rule rejects.
