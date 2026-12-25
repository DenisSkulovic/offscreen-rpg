# packages/platform/authn requirements

- **ID prefix:** `AN`
- **Kind:** server package
- **Owns:** sign-in with GitHub, the stored session and its verification, sign-out, the browser-safe projection of the signed-in user, the tag of a session, each user's display settings, the identity reads Admin uses, and the identity tables.
- **Does not own:** which operations a host exposes, its HTTP refusals and draining ([API](../../../apps/api/REQUIREMENTS.md#required-behavior)), the browser's session fencing and sign-in screens ([authn-web](../../web/authn/REQUIREMENTS.md)), any authorization, the database pool ([db](../../foundation/db/REQUIREMENTS.md)).

## Purpose

Establish who is making a request: a stable local user behind a verified, stored session that only a GitHub sign-in creates ([authentication](../../../docs/system/identity-and-access.md#authentication)).
It grants nothing; each owner authorizes its own resources.
Consumers: the API, the Web server and `@offscreen/authn-web` (the projection), `@offscreen/admin` and the local administration setup (identity reads), `tools/db-migrations` (the tables).

## Interface

### Offers

| Name                                                                                                     | Kind      | Statements                                    |
| -------------------------------------------------------------------------------------------------------- | --------- | --------------------------------------------- |
| `readAuthConfig`, `AuthConfig`                                                                           | function  | AN-1 to AN-5, AN-61 to AN-64, AN-88           |
| `createAuthnServices`, `AuthnServices`, `Auth`                                                           | function  | AN-78                                         |
| `auth.handler`: `POST /sign-in/social`, `GET /callback/github`, `POST /sign-out`, all under `/api/auth`  | operation | AN-6 to AN-16, AN-26 to AN-30, AN-65 to AN-69 |
| `sessions.resolveSession`, `SessionService`, `SessionResolution`                                         | method    | AN-17 to AN-21, AN-41                         |
| `users.listSummaries`, `users.findSummary`, `users.findUserIdByEmail`, `UserDirectoryService`            | method    | AN-31 to AN-34, AN-77                         |
| `createUserDirectory`, `UserSummaryForAdmin`                                                             | function  | AN-85                                         |
| `checkOwnerTag`, `OwnerTagRefusal`, `OWNER_TAG_HEADER`                                                   | function  | AN-25, AN-74 to AN-76                         |
| `deriveOwnerTag`, `deriveOwnerTagKey`                                                                    | function  | AN-23, AN-24, AN-73                           |
| `authOptions`: the options of the instance, for schema generation and test fixtures                      | function  | AN-86                                         |
| `APIError`, `parseCookies`, `toNodeHandler`: Better Auth's own, so that a host loads one copy of the SDK | re-export | AN-58                                         |
| `./schemas`: `currentUserSchema`, `CurrentUser`, `OWNER_TAG_PATTERN`                                     | schema    | AN-22, AN-59, AN-71                           |
| `./db`: the five identity tables and their relations                                                     | tables    | AN-35, AN-60                                  |

### Errors

| Error                                  | Means                                                             | What changed                                     | Statements                        |
| -------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------ | --------------------------------- |
| `Error` from `readAuthConfig`          | A setting is missing or invalid                                   | Nothing                                          | AN-2 to AN-5, AN-62, AN-63, AN-88 |
| 400 `SIGN_IN_PARAMETER_REFUSED`        | The start request chose an OAuth input itself                     | Nothing                                          | AN-8                              |
| 400 `INVALID_REDIRECT_URL`             | A redirect URL cannot be sent as a header                         | Nothing                                          | AN-66                             |
| 403                                    | The redirect URL, or the origin of a sign-out, is not trusted     | Nothing                                          | AN-9, AN-30                       |
| 429                                    | The client address is over its limit                              | Nothing                                          | AN-83                             |
| 302 with `error`                       | GitHub, the state or the provisioning refused the callback        | No session exists                                | AN-12 to AN-14, AN-49             |
| 503 `SIGN_OUT_UNAVAILABLE`             | The end of the session is not confirmed                           | Unknown: the session may still stand             | AN-28                             |
| A rejection of `auth.handler`          | A failure without a refusal of its own                            | No response, and possibly a user without session | AN-15, AN-16                      |
| `unauthenticated`                      | No valid session stands behind the request                        | Nothing                                          | AN-18                             |
| `unavailable`                          | The identity store cannot answer                                  | Nothing                                          | AN-19                             |
| `missing`, `malformed`, `changed`      | The caller's tag is absent, unreadable or that of another session | Nothing                                          | AN-25, AN-74, AN-75               |
| The database's own error, from `users` | The identity store cannot answer                                  | Nothing                                          | AN-34                             |

### Configuration

| Setting                                              | Required | Checked by       | Statements   |
| ---------------------------------------------------- | -------- | ---------------- | ------------ |
| `APP_ORIGIN`                                         | Yes      | `readAuthConfig` | AN-1, AN-2   |
| `BETTER_AUTH_SECRET`                                 | Yes      | `readAuthConfig` | AN-1, AN-3   |
| `GITHUB_CLIENT_ID`                                   | Yes      | `readAuthConfig` | AN-1, AN-62  |
| `GITHUB_CLIENT_SECRET`                               | Yes      | `readAuthConfig` | AN-1, AN-62  |
| `BETTER_AUTH_COOKIE_PREFIX`                          | No       | `readAuthConfig` | AN-63, AN-82 |
| `BETTER_AUTH_TELEMETRY`                              | No       | `readAuthConfig` | AN-5         |
| `BETTER_AUTH_TRUSTED_ORIGINS`, `BETTER_AUTH_SECRETS` | Refused  | `readAuthConfig` | AN-88        |

## Required behavior

### Configuration

- **AN-1** `readAuthConfig` returns the origin, the secret, the GitHub client credentials and the optional cookie prefix ([secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials)).
- **AN-61** `readAuthConfig` reads only the environment it is given.
- **AN-2** If `APP_ORIGIN` is not a bare origin served over HTTPS, or over HTTP on `localhost` or `127.0.0.1`, `readAuthConfig` throws.
- **AN-3** If the secret is missing or shorter than 32 characters, `readAuthConfig` throws.
- **AN-62** If a GitHub credential is missing or empty, `readAuthConfig` throws.
- **AN-63** If a cookie prefix is given that is not one lowercase DNS label, `readAuthConfig` throws.
- **AN-4** The error of `readAuthConfig` names every invalid setting.
- **AN-64** The error of `readAuthConfig` contains no value of the environment.
- **AN-5** If `BETTER_AUTH_TELEMETRY` holds a value that would turn the SDK's telemetry on, `readAuthConfig` throws.
- **AN-88** If the environment holds trusted origins or secrets of the SDK's own, which would count beside or before the configured ones, `readAuthConfig` throws.

### Starting a sign-in

- **AN-6** GitHub is the only way to sign in: a request with email and password, with another provider or anonymously creates no session ([authentication](../../../docs/system/identity-and-access.md#authentication)).
- **AN-7** When a sign-in starts from the trusted origin, the answer is the GitHub authorization URL with a single-use state and a PKCE challenge ([signing in](../../../docs/product/experience/first-contact.md#signing-in)).
- **AN-65** The authorization URL asks for exactly the scopes `read:user` and `user:email`.
- **AN-8** If a start request carries scopes, authorization parameters, a login hint, an ID token or additional data, it is refused with 400 `SIGN_IN_PARAMETER_REFUSED`.
  No OAuth state is stored and GitHub is not contacted.
- **AN-9** If the callback, new-user or error URL of a start request is outside the trusted origin, or cannot be matched against it, the request is refused with 403.
  No OAuth state is stored.
- **AN-66** If the callback, new-user or error URL of a start request passes AN-9 and cannot be sent as a `Location` header, the request is refused with 400 `INVALID_REDIRECT_URL`.
  No OAuth state is stored.

### Completing a sign-in

- **AN-10** When a callback completes for a GitHub identity seen for the first time, one local user and its GitHub association are created in one atomic step.
- **AN-67** When a callback completes, it issues a session and redirects to the callback URL with the session cookie.
- **AN-11** When a callback completes for a GitHub identity already associated, the session is one of the same local user, whatever its email is now.
- **AN-68** A new sign-in leaves the user's existing sessions valid.
- **AN-12** If the email of the GitHub account belongs to another local user, the callback redirects to the error URL without a session.
  No user or association is created or changed.
- **AN-13** If GitHub refuses the code or answers with an error, or the state is missing, unknown or already used, the callback redirects to the error URL with an `error` code.
  It issues no session and creates no user.
- **AN-14** If provisioning fails, the callback issues no session and leaves no user and no association.
- **AN-15** If issuing the session fails after provisioning, the callback issues no session.
  The provisioned user remains.
- **AN-69** When a user whose first callback ended without a session signs in again, the sign-in reaches that same user.
- **AN-16** If the handler meets a failure it has no refusal for, such as a store error or an unreadable GitHub profile, it rejects with that failure.
  It has produced no response, cookie or redirect.

### Reading the session

- **AN-17** When the headers carry the cookie of a stored session that has not expired and was not revoked, `resolveSession` returns `authenticated` with the projection of the session's user.
- **AN-18** When the headers carry no session cookie, or one whose signature fails or whose session is unknown, expired or revoked, `resolveSession` returns `unauthenticated`.
- **AN-19** If the identity store cannot answer, `resolveSession` returns `unavailable`.
- **AN-20** If any other failure occurs, or the session's user does not fit the projection, `resolveSession` rejects.
- **AN-21** Every read verifies the session in the database, on whichever instance it runs; no cached session is used.

### The projection of the user

- **AN-22** The projection is exactly the user's id, display name, email, session tag and, once built, display settings (AN-70).
- **AN-71** `currentUserSchema` refuses a projection with any other field, or without one of its fields.
- **AN-70** The projection carries the user's stored display settings. (not built)

### Display settings

- **AN-54** Each local user has display settings for color scheme, text size, contrast, motion, sound and art, each with one of its allowed values or unset ([personal settings](../../../docs/product/experience/settings.md#personal-settings)). (not built)
- **AN-72** A new user has every display setting unset. (not built)
- **AN-55** When the verified user changes display settings, exactly the given values are stored for that user only, and returned. (not built)
- **AN-56** If a change names a setting or a value outside the allowed set, it is refused and no setting changes. (not built)

### The tag of a session

- **AN-23** A session's tag is the same at every read, on every instance configured with the same secret.
- **AN-73** Another session has another tag, also after a new sign-in of the same user, and so has the same session under another secret.
- **AN-24** The tag reveals neither the session id nor the secret: it is a keyed one-way derivation, under a key derived from the secret. (analysis)
- **AN-25** When a caller sends no tag, `checkOwnerTag` returns `missing`.
- **AN-74** When a caller sends more than one tag, or a value that is not in the tag format, `checkOwnerTag` returns `malformed`.
- **AN-75** When a caller sends a well-formed tag that is not the expected one, `checkOwnerTag` returns `changed`.
- **AN-76** When a caller sends the expected tag, `checkOwnerTag` returns no refusal.

### Signing out

- **AN-26** When a sign-out from the trusted origin carries a valid session, the session is deleted and confirmed gone before the answer is success and clears the cookie.
- **AN-27** When a sign-out carries no session, or an unknown or expired one, it succeeds and clears the cookie.
- **AN-28** If the deletion fails or cannot be confirmed, the sign-out answers 503 `SIGN_OUT_UNAVAILABLE` without a `Set-Cookie`, so that the browser can try again.
- **AN-29** A sign-out ends only the session it carries; the user's other sessions stay valid.
- **AN-30** If a sign-out with a cookie comes from an untrusted origin or names no origin, it is refused with 403.
  Nothing is revoked or cleared.

### Identity reads for administration

- **AN-31** `listSummaries` returns the user id, display name and sign-up time of exactly the existing users among the given ids; unknown ids are left out.
- **AN-77** When `listSummaries` is given no id, it returns an empty list without reading the store.
- **AN-32** `findSummary` returns the same three facts of one user, or `undefined` when no user has that id.
- **AN-33** `findUserIdByEmail` returns the id of the user whose email is exactly the given one, or `undefined` when there is none.
- **AN-34** If the store fails, each of these reads rejects with the store's error.

### Public surface

- **AN-58** `@offscreen/authn` exports at runtime exactly `APIError`, `OWNER_TAG_HEADER`, `SessionService`, `authOptions`, `checkOwnerTag`, `createAuthnServices`, `createUserDirectory`, `deriveOwnerTag`, `deriveOwnerTagKey`, `parseCookies`, `readAuthConfig` and `toNodeHandler`.
- **AN-59** `@offscreen/authn/schemas` exports at runtime exactly `OWNER_TAG_PATTERN` and `currentUserSchema`.
- **AN-60** `@offscreen/authn/db` exports at runtime exactly the tables `account`, `rateLimit`, `session`, `user` and `verification` and the relations `accountRelations`, `sessionRelations` and `userRelations`.
- **AN-78** The created services are exactly `auth`, `sessions` and `users`.
- **AN-85** `createUserDirectory` returns the identity reads without any sign-in configuration.
- **AN-86** `authOptions` returns the options of the created instance, without the request hook that refuses inputs and ends sessions. (inspection)

## Services

A statement no row names is met by the Better Auth instance, which `BetterAuthClient` sets up.

| Service                | Responsible for                                                                                                          | Statements                                                        | May call | Not its job                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- | -------- | ----------------------------------------- |
| `SessionService`       | Who is asking: verifies the session, confirms its end before sign-out, removes the sessions and OAuth state that expired | AN-17 to AN-23, AN-26 to AN-29, AN-41, AN-51, AN-52, AN-73, AN-84 | none     | Setting up sign-in, which is the client's |
| `UserDirectoryService` | What Admin may know about users: name and sign-up time, and the user with an exact email                                 | AN-31 to AN-34, AN-77                                             | none     | Deciding who may ask, which is Admin's    |

## Files

| Folder         | Holds                                              | May import from              |
| -------------- | -------------------------------------------------- | ---------------------------- |
| `schemas/`     | The browser-safe projection, the `./schemas` entry | none                         |
| `config/`      | The environment the instance is configured from    | none                         |
| `db/`          | The identity tables                                | none                         |
| `session/`     | Who is asking                                      | `schemas/`, `db/`            |
| `users/`       | What Admin may know about users                    | `db/`                        |
| `better-auth/` | Setting up the Better Auth instance                | `config/`, `db/`, `session/` |
| `./`           | The package entry and the wiring                   | every folder                 |

| File                                | Its job                                                                                                           | Must not hold                                                                 |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `index.ts`                          | The `.` entry: the names of AN-58 and their types                                                                 | Wiring (`authn.module.ts`)                                                    |
| `authn.module.ts`                   | Creates the services, the user directory alone, and the bare options (AN-78, AN-85, AN-86)                        | An option of the instance (`better-auth/better-auth.client.ts`)               |
| `schemas/current-user.schema.ts`    | Declares the projection and the tag format (AN-22, AN-71)                                                         | Deriving a tag (`session/owner-tag.rules.ts`)                                 |
| `config/auth-config.schema.ts`      | Declares the settings and what each may hold (AN-2, AN-3, AN-5, AN-62, AN-63, AN-88)                              | The error and the returned shape (`config/auth-config.rules.ts`)              |
| `config/auth-config.rules.ts`       | `readAuthConfig`: the configuration, or an error that names settings and no value (AN-1, AN-4, AN-61, AN-64)      | Reading the process environment (its caller passes it)                        |
| `db/auth.table.ts`                  | Declares the five identity tables and their relations, the `./db` entry (AN-35 to AN-39). Generated               | Queries (the repositories)                                                    |
| `session/session.service.ts`        | `SessionService`: the verified read, the confirmed end before a sign-out and the removal of what expired          | Which request calls it (`better-auth/better-auth.client.ts`)                  |
| `session/session.repository.ts`     | Deletes the sessions and the OAuth state that expired before an instant                                           | Revoking a session, which the SDK does (`session/session.service.ts` asks it) |
| `session/session.types.ts`          | The outcomes of a read, and what the service uses of the instance                                                 | The projection (`schemas/current-user.schema.ts`)                             |
| `session/owner-tag.rules.ts`        | Derives the key and the tag of a session, and checks a caller's tag (AN-23 to AN-25, AN-73 to AN-76)              | The HTTP answer to each refusal (the API)                                     |
| `users/user-directory.service.ts`   | `UserDirectoryService`: the three identity reads (AN-31 to AN-33, AN-77)                                          | The queries (`users/user.repository.ts`)                                      |
| `users/user.repository.ts`          | Reads id, name and sign-up time by id, and an id by email                                                         | The shape Admin receives (`users/user-summary.mapper.ts`)                     |
| `users/user-summary.mapper.ts`      | A user's row as the summary Admin receives                                                                        | Selecting columns (`users/user.repository.ts`)                                |
| `better-auth/better-auth.client.ts` | `BetterAuthClient`: the options, the write hooks and the request hook of the instance (AN-6, AN-42, AN-48, AN-50) | What refuses a sign-in input (`better-auth/sign-in.rules.ts`)                 |
| `better-auth/sign-in.rules.ts`      | Refuses OAuth inputs a caller chose, and a redirect URL that no header can carry (AN-8, AN-66)                    | Ending a session at sign-out (`session/session.service.ts`)                   |

## Owned data

The columns are in [the table declarations](src/db/auth.table.ts); the migrations are in [`@offscreen/db`](../../foundation/db/README.md).

| Data           | Kept until                                                 | Erased by                                 | Statements                        |
| -------------- | ---------------------------------------------------------- | ----------------------------------------- | --------------------------------- |
| `user`         | [Not settled](#open-questions)                             | [Not settled](#open-questions)            | AN-36, AN-37                      |
| `account`      | Its user is removed                                        | The database, with the user               | AN-38, AN-39, AN-50, AN-79        |
| `session`      | Sign-out, or the first sign-in after it expired            | Sign-out; the removal of what expired     | AN-26, AN-39, AN-51, AN-79, AN-89 |
| `verification` | The callback, or the first sign-in after it expired        | The callback; the removal of what expired | AN-13, AN-52                      |
| `rate_limit`   | A restarted window, once it is idle for the longest window | The SDK                                   | AN-48, AN-53                      |

- **AN-35** `@offscreen/authn/db` declares every table, column and constraint the instance uses. (inspection)
- **AN-36** The package is the only reader and writer of its tables; no other unit joins or references them. (inspection)
- **AN-37** A local user is identified by an opaque id that never changes and depends on neither the email nor the display name.
- **AN-38** A GitHub identity is associated with at most one local user, also after concurrent first sign-ins.
- **AN-39** The store refuses an association or a session without an existing user.
- **AN-79** When a user is removed, its associations and sessions are removed with it.
- **AN-89** A session's client address and user agent are stored only with the session, and go with it. (inspection)
- **AN-50** The store holds no GitHub access, refresh or ID token.
- **AN-57** Display settings belong to exactly one user and are removed with it. (not built)

## Invariants

- **AN-41** Only the verified session decides the user `resolveSession` returns: no other header, field or tag a caller sends names or changes it.
- **AN-42** The session cookie is `HttpOnly` and `SameSite=Lax`.
- **AN-81** The session cookie is `Secure` exactly when the origin is served over HTTPS.
- **AN-82** Where a cookie prefix is configured, the name of the session cookie begins with it.
- **AN-43** The session token appears only in the session cookie, never in a response body, a URL or a redirect.
- **AN-44** The package writes nothing to standard output or standard error.
- **AN-80** No response contains GitHub's error text, a store error, a token or the secret.
- **AN-45** The instance contacts no network party but GitHub and its store.
- **AN-46** Every operation settles only after its own store and GitHub work has finished, so a host that awaits it may close the store afterwards. (analysis)

## Bounds

- **AN-47** **Limit:** a session authenticates for at most its lifetime from issue; no operation extends it.
- **AN-48** **Limit:** requests are counted in the store for each client address and path, so that one limit holds across all instances.
  The host supplies the address in `x-offscreen-client-ip` ([API-84](../../../apps/api/REQUIREMENTS.md#required-behavior)).
- **AN-83** **Limit:** a request over the limit is answered 429 and does nothing.
- **AN-49** **Limit:** each GitHub call of a callback ends within the provider deadline and is not repeated.
  A callback whose call reaches the deadline issues no session.

| Policy value                                                                      | Value                                    | Serves |
| --------------------------------------------------------------------------------- | ---------------------------------------- | ------ |
| `SESSION_LIFETIME_SECONDS`                                                        | 7 days                                   | AN-47  |
| `RATE_LIMIT`                                                                      | 60 requests in 60 s                      | AN-48  |
| Starts of a sign-in: the SDK's own rule                                           | 3 requests in 10 s                       | AN-48  |
| Provider deadline: the [patch](../../../patches/README.md) of `@better-auth/core` | 5 s                                      | AN-49  |
| Registration                                                                      | Open: every GitHub identity may register | AN-10  |

## Best effort

- **AN-51** Each sign-in deletes the sessions that have expired ([privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md)).
- **AN-52** Each sign-in deletes the OAuth state that has expired.
- **AN-84** If deleting what expired fails, the sign-in succeeds and the host's logger receives one warning.
  What expired stays until a later sign-in, and is accepted from nobody.
- **AN-53** When the window of a rate-limit counter restarts, the counters idle for longer than the longest window are deleted.
- **AN-87** If deleting the idle counters fails, the request is answered as if it had not.

## Concerns

| Concern                   | Answer                                                                                                                       |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | None: the package says who is asking. Admin decides who may use the identity reads, and the API which operations are served. |
| Untrusted input           | AN-8, AN-9, AN-18, AN-30, AN-41, AN-66, AN-74                                                                                |
| Secrets and personal data | AN-22, AN-24, AN-43, AN-44, AN-50, AN-64, AN-80                                                                              |
| Concurrent calls          | AN-29, AN-38, AN-48                                                                                                          |
| Repetition and retry      | AN-13, AN-27, AN-28, AN-69                                                                                                   |
| A dependency fails        | AN-13 to AN-16, AN-19, AN-28, AN-34, AN-49, AN-84, AN-87                                                                     |
| Atomicity                 | AN-10, AN-14, AN-15                                                                                                          |
| Retention and erasure     | AN-51 to AN-53, AN-79 and the [open question](#open-questions)                                                               |
| Telemetry                 | AN-44, AN-45, AN-84; the API records each request                                                                            |
| Paid or external calls    | AN-49: GitHub is called only during a callback, and nothing costs money                                                      |

## Not required

- Authorization, membership, operator grants, eligibility and spending: the owning domains ([authorization](../../../docs/system/identity-and-access.md#authorization), [financial integrity](../../../docs/system/financial-integrity.md)).
- Choosing which operations are reachable, limits on a request body, the HTTP answers to `unauthenticated` and `unavailable`, sanitized errors and draining: the [API](../../../apps/api/REQUIREMENTS.md#required-behavior).
- Fencing browser state when the session changes, and the sign-in and sign-out screens: [authn-web](../../web/authn/REQUIREMENTS.md).
- Rendering the display settings: [Web](../../../apps/web/REQUIREMENTS.md) and the [design system](../../web/design-system/README.md#display-settings-interface).
- Authenticating durable work: it carries the admitted user, never a session ([story membership](../../../docs/system/identity-and-access.md#story-membership)).
- The connection pool and its lifecycle: [db](../../foundation/db/REQUIREMENTS.md).
- Closing registration: an owner decision of its own ([ADR 0011](../../../docs/decisions/0011-better-auth-github.md)).
- Refreshing the display name or email from GitHub after the first sign-in.
- Operator step-up and paired devices: intended, not built ([identity and access](../../../docs/system/identity-and-access.md#not-required)).
- Email and password, other providers, account linking, session listing or management, a public session read, a separate authentication service, custom credential or session handling.

## Open questions

- **Needs clarification:** what deletes, exports and corrects an account, and when. Decides: the owner, with [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#not-required). Waits: the retention of `user`.
