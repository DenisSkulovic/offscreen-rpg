# @offscreen/authn

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Who is making a request: sign-in with GitHub and sessions stored in the database, through one Better Auth instance. Why Better Auth: [ADR 0011](../../../docs/decisions/0011-better-auth-github.md).

## Using it

A host mounts the instance and asks the session service who is asking:

```ts
import { createAuthnServices, readAuthConfig } from '@offscreen/authn';

const { auth, sessions } = createAuthnServices(
  db,
  readAuthConfig(process.env),
  logger,
);
const resolution = await sessions.resolveSession(headers);
if (resolution.kind === 'authenticated') {
  return resolution.user;
}
```

The API mounts exactly three operations of the instance: the start of a sign-in, its callback and the sign-out. The browser client in [`@offscreen/authn-web`](../../web/authn/README.md) runs elsewhere and keeps its own `better-auth` dependency.

## How it is built

What the SDK does by itself, and where this package steps in. Better Auth, its Drizzle adapter and its command are pinned to one version.

- **Start of a sign-in.** The SDK refuses an untrusted redirect URL itself. Our request hook also refuses a URL that Node would not send as a header: the SDK's Node adapter catches that later and answers a plain 500 with the error's text, which the API's error handling never sees.
- **Sign-out.** The SDK checks the origin, then our hook has `SessionService` delete the session and confirm it, and only then does the SDK clear the cookie. By itself the SDK ignores a failed deletion. Calls inside the hook keep their own response headers, so one that fails clears nothing.
- **What expired.** The SDK's own removal of expired states is off, and no hook removes anything at a sign-in. `pnpm --filter @offscreen/authn clear-expired` (with `DATABASE_URL`) clears both tables in batches; a release runs it every hour ([WL-38](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#expired-sign-ins)).
- **Failures.** `onAPIError.throw` with a disabled logger: the SDK's refusals stay responses, and anything else rejects to the host.
- **Telemetry.** The SDK obeys `BETTER_AUTH_TELEMETRY` over its own options, so `readAuthConfig` refuses a value that turns it on.
- **Provider deadline.** No option of the SDK bounds the token exchange, so [`@better-auth/core` is patched](../../../patches/README.md).
- **Closed accounts.** A row in `account_closure` (`src/db/account-closure.table.ts`, ours and not generated) closes an account. Each session read asks for it; other hosts ask through `createAccountClosures`. Removing the row restores the account (`AccountClosureService.restore`); the API offers that to the closed account's own session.
- **The tables.** `src/db/auth.table.ts` is generated with `pnpm --filter @offscreen/authn schema:generate`, which connects to nothing. The script adds the two indexes on the expiry. Keep the index `account_provider_identity_unique` by hand: the generator does not write it.

## Development

From this directory, with the workspace dependencies built:

```bash
pnpm run build
pnpm run typecheck
pnpm run test:unit
pnpm run test:integration
```

The integration tests need PostgreSQL ([check and test a change](../../../docs/guides/testing.md)). They call the instance's own handler, with a stand-in for GitHub. The API's part is tested in [`apps/api`](../../../apps/api/test/integration/sign-in.integration.ts).

## Known gaps

- **Display settings** are accepted and not built (AN-54 to AN-56, AN-70).
- **Defects** and open questions are in the [requirement set](REQUIREMENTS.md#open-questions).
- **Paths outside the API.** The API never records URLs, so the tag in `?owner=` and the parameters of the callback do not reach its telemetry. Whether Web, the ingress or other telemetry record them is not proven.
- **AN-46** is exercised only through the API's shutdown test.
