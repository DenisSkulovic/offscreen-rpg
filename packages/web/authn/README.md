# @offscreen/authn-web

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Browser sign-in and account screens, and the session owner scope that fences private browser state to one session.

## Entry points

| Entry                          | Contents                                                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `@offscreen/authn-web`         | `SignInScreen`, `AccountScreen`, `OwnerScope`, `PageIdentity`, `readSignInAddress`, `returnDestination` |
| `@offscreen/authn-web/testing` | `scopedQueryClient`, for the tests of feature packages                                                  |

## Where to start

The [file list](REQUIREMENTS.md#files) names every source file and its job.

## Development

`pnpm test:unit --filter=@offscreen/authn-web` runs the specification tests, titled by the `AW` IDs they prove; expected failures mark `(not built)` statements.

`scope-defaults.ts` is the one policy of reads and commands. A feature package's tests build their query client with `scopedQueryClient` from `@offscreen/authn-web/testing`, through a dev dependency on this package. That import also brings the type of a command's `meta` into the feature's own typecheck.

## Known gaps

- No settings screen yet (AW-10 to AW-13); it needs the settings storage and route written into [Authn](../../platform/authn/REQUIREMENTS.md) and the API.
- `callbackURL` and `errorCallbackURL` are better-auth's option names and fail the naming lint rule; they cannot be renamed.
- Sign-out carries no owner tag (AW-29): Better Auth's route does not read one, so an old tab signs out whichever session the browser holds now.
- After a failed sign-in the notice does not appear (AW-4).
- The owner-scope test reaches into the scope's QueryClient through a module variable, which the React Hooks lint rule rejects.
