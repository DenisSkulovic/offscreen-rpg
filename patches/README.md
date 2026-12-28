# Dependency patches

pnpm applies these via `patchedDependencies` in `pnpm-workspace.yaml` on every install. Prefer a fixed upstream release over a patch. Each file here is temporary custody for a known defect until that release lands.

## `drizzle-orm@0.45.2.patch`

**Why:** Unpatched `drizzle-orm@0.45.2` node-postgres `transaction()` mishandles pooled connections: it can return a broken client to the pool, treat an acknowledged ROLLBACK as success, and fail to destroy unhealthy connections after a failed BEGIN or ambiguous COMMIT. Its `DrizzleQueryError` also writes every parameter of a failed statement, which can be private text, into its message, its stack and `params`.

**What it changes:** top-level `node-postgres/session.cjs` and `session.js`: require acknowledged BEGIN/COMMIT, refuse ROLLBACK-as-success, listen for active-client errors, release once, and destroy (`release(true)`) when the connection is uncertain or broken. Top-level `errors.cjs` and `errors.js`: `DrizzleQueryError` holds the statement with its placeholders and no parameter. The driver's error below it is cleaned by `db` itself, not here.

**Authority:** [database package requirements](../packages/foundation/db/REQUIREMENTS.md#required-behavior) (DB-11 to DB-16, DB-67). Stable-first: install a compatible upstream artifact that passes the same transaction specification tests ([`database.client.spec.ts`](../packages/foundation/db/src/connection/database.client.spec.ts)) when one exists; keep this exact-version patch until then.

**Remove when:** A compatible stable `drizzle-orm` (or later pin) passes those tests, and the DB-67 cases of [`cleaning.client.spec.ts`](../packages/foundation/db/src/connection/cleaning.client.spec.ts), without this patch. Delete the file, drop the `patchedDependencies` entry, and reinstall so the lock no longer records a patch hash.

## `@better-auth__core@1.7.30.patch`

**Why:** the GitHub provider in `@better-auth/core@1.7.30` sets no deadline on its three provider calls: the token exchange (`fetchRefusingRedirects`), the profile read and the email read (`betterFetch`). A stalled GitHub response therefore holds an OAuth callback, its handler custody and shutdown indefinitely. No supported option bounds the token exchange; overriding `getUserInfo` would replace the provider's own code.

**What it changes:** only `dist/social-providers/github.mjs`. The package ships ESM only; its TypeScript `src/` is reached only through the non-default `dev-source` export condition. Each of the three calls gets `signal: AbortSignal.timeout(5e3)`. That signal also aborts reading the response body. Redirect refusal, state and PKCE, the token exchange, parsing and the SDK's error handling are unchanged. It adds no retry.

**Authority:**

- the owner authorized the patch for AUTHN-SAFE-01 on 2026-12-09;
- the requirement is the 5 s per-provider-call bound in the [Authn requirement set](../packages/platform/authn/REQUIREMENTS.md#bounds), selected in AUTHN-D01.

**Proof:** nine stall cases in `packages/platform/authn/test/integration/github-deadline.integration.ts`:

- each of the three calls stalled at the response headers, during a success body and during an error body;
- each is settled by the deadline, with no retry;
- each ends with no token or profile result.

**Remove when:** a compatible upstream release, or a supported native option, passes the same nine cases without this patch. Delete this file, drop the `patchedDependencies` entry, and reinstall.
