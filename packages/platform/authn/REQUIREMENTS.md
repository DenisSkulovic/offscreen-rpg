# Authentication requirements

Component requirements of `@offscreen/authn`, ID prefix `AN`. **Owns:** sign-in with GitHub, the database-backed session and its verification, sign-out, the browser-safe projection of the signed-in user with its session incarnation tag, each user's display settings, the identity reads Admin uses, and the identity tables. **Does not own:** which operations a host exposes, its HTTP refusals and draining ([API](../../../apps/api/REQUIREMENTS.md#required-behavior)), the browser's session fencing and sign-in screens ([authn-web](../../web/authn/REQUIREMENTS.md)), any authorization, or the database pool ([db](../../foundation/db/REQUIREMENTS.md)). The files are listed under [Files](#files); development notes and known gaps are in the [README](README.md).

## Purpose

Establish who is making a request: a stable local user behind a verified, database-backed session that only a GitHub sign-in creates ([authentication](../../../docs/system/identity-and-access.md#authentication)). It grants nothing; each owner authorizes its own resources. Consumers: the API (its composition, session guard, owner-tag guard, the auth operations it mounts and `GET /api/me`), the Web server's session read and `@offscreen/authn-web` (the projection), `@offscreen/admin` and the local administration setup (identity reads), and `tools/db-migrations` (the table declarations).

## Required behavior

**Configuration.** Constrained by [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials) and [development and release separation](../../../docs/system/security-boundaries.md#development-and-release-separation). The interface specification is the variable schema in [`src/config/auth-config.schema.ts`](src/config/auth-config.schema.ts).

- **AN-1** `readAuthConfig(env)` returns the origin, the secret, the GitHub client credentials and the optional cookie prefix from `APP_ORIGIN`, `BETTER_AUTH_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `BETTER_AUTH_COOKIE_PREFIX`. It reads only the `env` it is given.
- **AN-2** If `APP_ORIGIN` is not a bare origin served over HTTPS, or over HTTP on `localhost` or `127.0.0.1`, `readAuthConfig` throws.
- **AN-3** If the secret is shorter than 32 characters, a GitHub credential is missing or empty, or the cookie prefix is not one lowercase DNS label, `readAuthConfig` throws.
- **AN-4** Every error `readAuthConfig` throws names each invalid variable and contains none of the values.
- **AN-5** If `BETTER_AUTH_TELEMETRY` holds a value that would turn the SDK's telemetry on, `readAuthConfig` throws.

**Sign-in.** Constrained by [authentication](../../../docs/system/identity-and-access.md#authentication) and [signing in](../../../docs/product/experience/first-contact.md#signing-in). `createAuthnServices(db, config)` returns, as `auth`, the instance whose handler serves the operations below under `/api/auth`, with the services `sessions` and `users`.

- **AN-6** GitHub is the only way to sign in: a request to sign in with email and password, with another provider or anonymously creates no session.
- **AN-7** Starting a GitHub sign-in from the trusted origin answers the GitHub authorization URL, carrying a single-use state and a PKCE challenge, and asking for exactly the profile and email read scopes (`read:user`, `user:email`).
- **AN-8** If a start request carries caller-chosen scopes, authorization parameters, a login hint, an ID token or additional data, it is refused with 400 `SIGN_IN_PARAMETER_REFUSED`. No OAuth state is stored and GitHub is not contacted.
- **AN-9** If a start request's callback, new-user or error URL is outside the trusted origin, it is refused with 403; if the URL cannot be sent as a `Location` header, with 400 `INVALID_REDIRECT_URL`. No OAuth state is stored.
- **AN-10** When the callback completes for a GitHub identity seen for the first time, the instance creates one local user and its GitHub association in one atomic step, then issues a session and redirects to the callback URL with the session cookie.
- **AN-11** When the callback completes for a GitHub identity already associated, the instance issues a new session for the same local user. The user's existing sessions stay valid.
- **Policy:** registration is open: the first sign-in of any GitHub identity that can reach the deployment provisions a local user.
- **AN-12** If the GitHub account's email already belongs to another local user, the callback redirects to the error URL without a session. No user or association is created or changed: an email never links two identities.
- **AN-13** If GitHub refuses the code or answers with an error, or the state is missing, unknown or already used, the callback redirects to the error URL with an `error` code, issues no session and creates no user. `@offscreen/authn-web` relies on the redirect to show what went wrong.
- **AN-14** If provisioning fails, the callback issues no session and leaves no user and no association.
- **AN-15** If issuing the session fails after provisioning, the callback issues no session. The provisioned user remains, and a later sign-in reaches it.
- **AN-16** If the handler meets a failure it has no typed refusal for (a store error, an unparseable GitHub profile), it rejects with that failure and has produced no response, cookie or redirect, so the host answers it with its own [sanitized error](../../../apps/api/REQUIREMENTS.md#required-behavior).

**Session read.** `SessionService`. Constrained by [authentication](../../../docs/system/identity-and-access.md#authentication).

- **AN-17** `resolveSession(headers)` returns `authenticated`, with the session's user id as the actor and the browser-safe projection, when `headers` carry the cookie of a stored session that has not expired and was not revoked.
- **AN-18** It returns `unauthenticated` when `headers` carry no session cookie, or one whose signature fails or whose session is unknown, expired or revoked.
- **AN-19** It returns `unavailable` when the identity store cannot answer.
- **AN-20** If any other failure occurs, or the session's user does not fit the projection, it rejects. It never returns `authenticated` on a failure.
- **AN-21** Every read verifies the session in the database: no cached session is used and no read extends the session's expiry, on whichever instance it runs.

**Browser-safe projection.** The interface specification is `currentUserSchema` in [`src/schemas/current-user.schema.ts`](src/schemas/current-user.schema.ts).

- **AN-22** The projection is exactly the user id, display name, email, session incarnation tag and display settings (AN-54), and `currentUserSchema` refuses any other field. It never carries a session id, session token, cookie, provider token or secret. (not built: the display settings)

**Display settings.** Constrained by [personal settings](../../../docs/product/experience/settings.md#personal-settings), which follow the account and take effect from the first paint, and by the design system's [root settings](../../web/design-system/README.md#display-settings-interface), which Web renders from them.

- **AN-54** Each local user has display settings: color scheme, text size, contrast, motion, sound and art. Each is either one of its allowed values or unset, and a new user has every setting unset. (not built)
- **AN-55** Updating display settings for the verified actor stores exactly the given values for that user only and returns them; the next session read returns them. (not built)
- **AN-56** If an update names a setting or a value outside the allowed set, it is refused and no setting changes. (not built)

**Session incarnation tag.** Constrained by [authentication](../../../docs/system/identity-and-access.md#authentication) (the marker that detects a changed session) and used by the API as its [session incarnation](../../../apps/api/REQUIREMENTS.md#required-behavior). The interface specification is the tag format and header name in [`src/schemas/current-user.schema.ts`](src/schemas/current-user.schema.ts) and [`src/session/owner-tag.rules.ts`](src/session/owner-tag.rules.ts).

- **AN-23** A session's tag is the same at every read on every instance configured with the same secret. It differs for every other session, including a new sign-in of the same user, and under another secret.
- **AN-24** The tag is a keyed one-way derivation of the user and session under a key derived from the secret, so it reveals neither the session id nor the secret. (analysis)
- **AN-25** `checkOwnerTag(values, expected)` returns `missing` for no value, `malformed` for more than one value or a value not in the tag format, `changed` for a well-formed value unequal to `expected`, and `ok` for an equal one.

**Sign-out.** Constrained by [authentication](../../../docs/system/identity-and-access.md#authentication).

- **AN-26** When a sign-out from the trusted origin carries a valid session, the instance deletes that session and confirms it is gone before it answers success and clears the session cookie. The old cookie no longer authenticates.
- **AN-27** When a sign-out carries no session, or an unknown or expired one, it succeeds and clears the cookie.
- **AN-28** If the deletion fails or cannot be confirmed, the sign-out answers 503 `SIGN_OUT_UNAVAILABLE` with no `Set-Cookie`. The session stays valid, so a retry can succeed.
- **AN-29** A sign-out revokes only the session it carries; the user's other sessions stay valid.
- **AN-30** If a cookie-carrying sign-out comes from an untrusted origin or names no origin, it is refused with 403 before anything is revoked or cleared.

**Identity reads for administration.** For `@offscreen/admin`, which authorizes its caller first, and the offline local administration setup (`infra/development/admin-setup-database.ts`). `UserDirectoryService` answers them, and `createUserDirectory(db)` returns it where no sign-in is configured.

- **AN-31** `readSummaries(userIds)` returns the user id, display name and creation time of exactly the existing users among `userIds`. Unknown ids are omitted, and an empty list returns an empty result without reading the store.
- **AN-32** `readSummary(userId)` returns that user's record, or `undefined` when no user has that id.
- **AN-33** `findUserIdByEmail(email)` returns the id of the user whose email is exactly `email`, or `undefined` when none matches.
- **AN-34** If the store fails, each of these reads rejects with the store's error.

**Public surface.** The declared exports of `package.json`; a runtime name not listed here is not exported.

- **AN-58** `@offscreen/authn` exports at runtime exactly `APIError`, `OWNER_TAG_HEADER`, `SessionService`, `authOptions`, `checkOwnerTag`, `createAuthnServices`, `createUserDirectory`, `deriveOwnerTag`, `deriveOwnerTagKey`, `parseCookies`, `readAuthConfig` and `toNodeHandler`.
- **AN-59** `@offscreen/authn/schemas` exports at runtime exactly `OWNER_TAG_PATTERN` and `currentUserSchema`.
- **AN-60** `@offscreen/authn/db` exports at runtime exactly the tables `account`, `rateLimit`, `session`, `user` and `verification` and the relations `accountRelations`, `sessionRelations` and `userRelations`.

## Services

Authn is these two services ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). A statement no row names holds for the package as a whole: configuration and sign-in are carried out by the Better Auth instance, which `BetterAuthClient` sets up.

| Service                | Responsible for                                                                                                                | Statements                                   | May call | Not its job                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- | -------- | ----------------------------------------- |
| `SessionService`       | Who is asking: reads and verifies the session and its owner tag, confirms revocation before sign-out, removes expired sessions | AN-17 to AN-21, AN-23 to AN-29, AN-41, AN-51 | none     | Setting up sign-in, which is the client's |
| `UserDirectoryService` | What Admin may know about users: name and sign-up time, and the one user with an exact email                                   | AN-31 to AN-34                               | none     | Deciding who may ask, which is Admin's    |

## Files

Authn is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)). The folder column counts type-only imports.

| Folder         | Holds                                              | May import from              |
| -------------- | -------------------------------------------------- | ---------------------------- |
| `schemas/`     | The browser-safe projection, the `./schemas` entry | none                         |
| `config/`      | The environment the instance is configured from    | none                         |
| `db/`          | The identity tables and the database type          | none                         |
| `session/`     | Who is asking                                      | `schemas/`, `db/`            |
| `users/`       | What Admin may know about users                    | `db/`                        |
| `better-auth/` | Setting up the Better Auth instance                | `config/`, `db/`, `session/` |
| `./`           | The package entry and the wiring                   | every folder                 |

| File                                | Its job                                                                                                                                          | Must not hold                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `index.ts`                          | The package entry: the create functions, the two services, the owner-tag rules, the types and the three Better Auth pieces a host needs (AN-58). | Wiring (`authn.module.ts`)                                                    |
| `authn.module.ts`                   | `createAuthnServices`, `createUserDirectory` and `authOptions`, which gives the fixed options to schema generation and test fixtures.            | Any option of the instance (`better-auth/better-auth.client.ts`)              |
| `schemas/current-user.schema.ts`    | Declares the projection of the signed-in user and the tag format (AN-22).                                                                        | Deriving a tag (`session/owner-tag.rules.ts`)                                 |
| `config/auth-config.schema.ts`      | Declares the environment variables and what each may hold (AN-2, AN-3, AN-5).                                                                    | The error and the returned shape (`config/auth-config.rules.ts`)              |
| `config/auth-config.rules.ts`       | `readAuthConfig`: returns the configuration or refuses it, naming variables and no value (AN-1, AN-4).                                           | Reading the process environment (the caller passes it)                        |
| `db/auth.table.ts`                  | Declares the five identity tables and their relations, the `./db` entry (AN-35 to AN-39). Generated.                                             | Queries (the repositories)                                                    |
| `db/drizzle.mapper.ts`              | Declares the database type the adapter accepts and narrows it to this package's Drizzle type.                                                    | Queries (the repositories)                                                    |
| `session/session.service.ts`        | `SessionService`: the verified session read, the confirmed revocation before sign-out and the pruning of expired sessions.                       | Which request paths call it (`better-auth/better-auth.client.ts`)             |
| `session/session.repository.ts`     | `SessionRepository`: deletes the sessions that have expired.                                                                                     | Revoking a session, which the SDK does (`session/session.service.ts` asks it) |
| `session/session.types.ts`          | Declares the actor, the outcomes of a read and what the service uses of the instance.                                                            | The projection (`schemas/current-user.schema.ts`)                             |
| `session/owner-tag.rules.ts`        | Derives the tag key and a session's tag, and classifies a caller's header values (AN-23 to AN-25).                                               | The HTTP refusal for each outcome (the API)                                   |
| `users/user-directory.service.ts`   | `UserDirectoryService`: an empty list reads nothing, and an email names a user only if exactly one has it (AN-31 to AN-33).                      | The queries (`users/user.repository.ts`)                                      |
| `users/user.repository.ts`          | `UserRepository`: selects id, name and sign-up time, or ids by email.                                                                            | Deciding what a result means (`users/user-directory.service.ts`)              |
| `users/user-summary.mapper.ts`      | Converts a user row to the summary Admin receives.                                                                                               | Selecting columns (`users/user.repository.ts`)                                |
| `better-auth/better-auth.client.ts` | `BetterAuthClient`: the fixed options, the account and session hooks and the request hook of the instance (AN-6, AN-7, AN-42, AN-48, AN-50).     | What refuses a sign-in input (`better-auth/sign-in.rules.ts`)                 |
| `better-auth/sign-in.rules.ts`      | Refuses caller-chosen OAuth inputs and a redirect URL that no header can carry (AN-8, AN-9).                                                     | Revoking at sign-out (`session/session.service.ts`)                           |

## Owned data

Constrained by the [information view](../../../docs/architecture/information.md) and [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md). The interface specification is [`src/db/auth.table.ts`](src/db/auth.table.ts), exported as `@offscreen/authn/db` for [`tools/db-migrations`](../../../tools/db-migrations/README.md), and the migrations generated from it.

- **AN-35** `@offscreen/authn/db` declares every table, column and constraint the instance uses, so the migrations generated from it give the instance a complete store. (inspection)
- **AN-36** The package is the only reader and writer of its tables. Other units use the exports above; none joins or references them. (inspection)
- **AN-37** A local user is identified by an opaque id issued at provisioning. It never changes, and it depends on neither the email nor the display name.
- **AN-38** A GitHub identity is associated with at most one local user. The store refuses a second association, also under concurrent first sign-ins.
- **AN-39** Every association and session belongs to an existing user: the store refuses one without, and removing a user removes its associations and sessions.
- **AN-50** The store holds no GitHub access, refresh or ID token: they are discarded once the profile is read.
- **AN-57** Display settings belong to exactly one user and are removed with it. (not built)

Retention: an expired session, expired OAuth state and an idle rate-limit counter are removed by the best-effort pruning below; a session's recorded client address and user agent go with it. Account erasure waits for the [data lifecycle policy](../../../docs/system/privacy-and-data-lifecycle.md#not-required).

## Invariants

- **AN-41** Only the verified session establishes the actor: no header, field, query value or tag a caller sends names or changes the user `SessionService.resolveSession` returns.
- **AN-42** The session cookie is HttpOnly and SameSite=Lax, Secure when the origin is HTTPS, and its name starts with the configured prefix where one is set.
- **AN-43** The session token appears only in the session cookie: never in a response body, a URL or a redirect location.
- **AN-44** The instance writes nothing to standard output or standard error, and no response it produces contains GitHub's error text, a store error, a token or the secret.
- **AN-45** The instance contacts no network party but GitHub and the store it is given: it sends no telemetry, whatever the environment holds.
- **AN-46** Every operation settles only after its own store and GitHub work has finished, so a host that awaits it may close the store afterwards. (analysis)

## Bounds

- **AN-47** **Limit:** a session authenticates for at most its lifetime from issue; no operation extends it.
- **Policy:** 7 days: `session.expiresIn` in [`src/better-auth/better-auth.client.ts`](src/better-auth/better-auth.client.ts).
- **AN-48** **Limit:** requests to the instance are counted per client network address and path in the store, so a limit holds across instances. A request over the limit is answered 429 and does nothing. The host supplies the client address in `x-offscreen-client-ip` and never passes on a caller's value.
- **Policy:** 60 requests per 60 s: `rateLimit` in [`src/better-auth/better-auth.client.ts`](src/better-auth/better-auth.client.ts); sign-in start 3 per 10 s: the SDK's built-in rule, not overridden.
- **AN-49** **Limit:** each GitHub call during a callback settles within the provider deadline, without retry. A callback whose call reaches it issues no session.
- **Policy:** 5 s: the exact-version patch of `@better-auth/core` ([patches](../../../patches/README.md)); no native option bounds the token exchange.

## Best effort

Constrained by [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md): records that no longer serve anyone are not kept. A failed pruning never fails the request that carried it.

- **AN-51** Each sign-in deletes every session that has expired.
- **AN-52** A sign-in callback deletes expired OAuth state.
- **Policy:** at most once a minute per instance: the SDK's built-in verification cleanup.
- **AN-53** When a rate-limit counter's window restarts, counters idle for longer than the longest window are deleted.

## Not required

- Authorization, membership, operator grants, eligibility and spending: the owning domains ([authorization](../../../docs/system/identity-and-access.md#authorization), [financial integrity](../../../docs/system/financial-integrity.md)).
- Choosing which auth operations are reachable, request body limits, answering `unauthenticated` with 401 and `unavailable` with 503, the HTTP error boundary and draining operations at shutdown: the [API](../../../apps/api/REQUIREMENTS.md#required-behavior).
- Fencing browser state when the session changes, and the sign-in and sign-out screens: [authn-web](../../web/authn/REQUIREMENTS.md).
- Authenticating durable work: it carries the admitted actor, never a session ([story membership](../../../docs/system/identity-and-access.md#story-membership)).
- The connection pool and its lifecycle: [db](../../foundation/db/REQUIREMENTS.md).
- Account deletion, export and correction: undecided ([privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#not-required)); no unit exposes erasure yet.
- Refreshing the display name or email from GitHub after the first sign-in.
- Closing registration or exposing the product publicly: separate owner decisions this package does not imply. Closing registration would use the SDK's native sign-up switch.
- Operator step-up and paired devices: intended, not built ([identity and access](../../../docs/system/identity-and-access.md#not-required)).
- Email and password, other providers, account linking, session listing or management, a public session read, a user directory, a separate authentication service, custom credential or session handling.
