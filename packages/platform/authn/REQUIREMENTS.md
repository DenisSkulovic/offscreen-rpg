# packages/platform/authn requirements

- **ID prefix:** `AN`
- **Kind:** server package
- **Owns:** sign-in with GitHub, the stored session and its verification, sign-out, the browser-safe projection of the signed-in user, the tag of a session, each user's display settings, the identity reads Admin uses, and the identity tables.
- **Does not own:** which operations a host exposes, its HTTP refusals and draining ([API](../../../apps/api/REQUIREMENTS.md#required-behavior)), the browser's session fencing and sign-in screens ([authn-web](../../web/authn/REQUIREMENTS.md)), any authorization, the database pool ([db](../../foundation/db/REQUIREMENTS.md)).

## Purpose

Establish who is making a request: a stable local user behind a verified, stored session that only a GitHub sign-in creates ([authentication](../../../docs/system/identity-and-access.md#authentication)).
It grants nothing; each owner authorizes its own resources.
Consumers: the API, the Web server and `@offscreen/authn-web` (the projection), `@offscreen/admin` and the local administration setup (identity reads), `tools/db-migrations` (the tables).

## Promises

- **AN-P1** **Nobody else gets into an account.** The only way into an account is the GitHub account that it was made with: not the same email address, not a login name, and nothing that a browser claims. What keeps a person signed in cannot be read by a script on a page. While it cannot be checked who is asking, nobody is let in.
  For: [authentication](../../../docs/system/identity-and-access.md#authentication), [signing in](../../../docs/product/experience/first-contact.md#signing-in), [fail closed at the boundary](../../../docs/system/security-boundaries.md#invariants).
- **AN-P2** **The same person finds the same account.** Whoever signs in again with the same GitHub account is the same user as before, whatever their name and email address have become. A sign-in that fails leaves no half-made account behind.
  For: [a story is theirs alone](../../../docs/system/identity-and-access.md#purpose), [commits](../../../docs/system/data-integrity.md#invariants), [Stories](../../domain/stories/REQUIREMENTS.md).
- **AN-P3** **A sign-in ends where the visitor expects it.** It leads to the page they were heading for. When it fails or is given up, they come back to the application, which can tell them so.
  For: [signing in](../../../docs/product/experience/first-contact.md#signing-in), [authn-web](../../web/authn/REQUIREMENTS.md) (AW-4, AW-5).
- **AN-P4** **Signed out means signed out.** A person stays signed in for seven days at most. When they sign out, or the seven days are over, that session opens nothing any more, wherever it is tried. They are told that they are signed out only when it is so. No other website can sign them out, and their other sessions go on.
  For: [authentication](../../../docs/system/identity-and-access.md#authentication), [the API](../../../apps/api/REQUIREMENTS.md) (API-18, API-25), [authn-web](../../web/authn/REQUIREMENTS.md) (AW-6, AW-7).
- **AN-P5** **An old page does not act for a new session.** Every session has a mark of its own. By it, a page that was opened under another session is recognized and refused.
  For: [authentication](../../../docs/system/identity-and-access.md#authentication), [the API](../../../apps/api/REQUIREMENTS.md) (API-23), [authn-web](../../web/authn/REQUIREMENTS.md) (AW-16, AW-17).
- **AN-P6** **Little is asked, little is kept, little is told.** GitHub is asked only to let us read a person's profile and email addresses, no key to their GitHub account is kept, and no other company learns of a sign-in. Where somebody signed in from is kept only with the record of that session, and is deleted with it. A browser learns only a few facts about its own user. No secret, and no error text of GitHub or the database, is shown or printed.
  For: [what a response carries](../../../docs/system/privacy-and-data-lifecycle.md#what-a-response-carries), [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials).
- **AN-P7** **A deleted account is closed at once and gone after 30 days.** Nobody can use it from that moment. For 30 days it can be restored as it was; then its details are deleted. Closing, restoring and deleting are not built yet.
  For: [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted), [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure).
- **AN-P8** **A person's settings go with them.** How text looks, motion, sound and images are set once and hold wherever that person signs in. Until they choose, nothing is chosen for them, and light or dark follows their device. This is not built yet.
  For: [personal settings](../../../docs/product/experience/settings.md#personal-settings), [Web](../../../apps/web/REQUIREMENTS.md) (WEB-50), [authn-web](../../web/authn/REQUIREMENTS.md) (AW-10).
- **AN-P9** **No sign-in hangs or is cut off, and nothing piles up.** GitHub gets a few seconds for each answer. A sign-in or sign-out that is being answered while the application stops is finished first. Sessions and sign-ins that have expired are cleared away, and a failure to clear them never stops a sign-in.
  For: [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [signing in](../../../docs/product/experience/first-contact.md#signing-in), [the API](../../../apps/api/REQUIREMENTS.md) (API-58).
- **AN-P10** **One place answers "who is this?".** Every application and package asks here, and none keeps accounts of its own or reaches past the few ways in that are offered. A few facts about a user can be read for administration, without the secrets of the sign-in. What we test, and the database we set up, match what is really in use. A failure is reported as a failure, never as "nobody".
  For: [one authority per fact](../../../docs/system/data-integrity.md#invariants), [trust boundaries](../../../docs/system/security-boundaries.md#trust-boundaries), [the API](../../../apps/api/REQUIREMENTS.md) (API-16, API-18), [Admin](../../domain/admin/REQUIREMENTS.md) (AD-8).
- **AN-P11** **A wrong setup stops the start.** It is refused before anybody can sign in, and the operator is told the name of every wrong setting. Only the settings that were handed over count. Two local copies of the application on one machine do not disturb each other's sessions.
  For: [each process gets its own settings](../../../docs/system/security-boundaries.md#secrets-and-credentials), [local copies kept apart](../../../docs/system/security-boundaries.md#development-and-release-separation).

## Interface

### Offers

| Name                                                                                                     | Kind      | Statements                                                                                                    |
| -------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------- |
| `readAuthConfig`, `AuthConfig`                                                                           | function  | AN-1 to AN-5, AN-61 to AN-64, AN-88                                                                           |
| `createAuthnServices`, `AuthnServices`, `Auth`                                                           | function  | AN-78                                                                                                         |
| `auth.handler`: `POST /sign-in/social`, `GET /callback/github`, `POST /sign-out`, all under `/api/auth`  | operation | AN-6 to AN-16, AN-26 to AN-30, AN-65 to AN-68, AN-92 to AN-94, AN-96, AN-99, AN-100, AN-102, AN-104 to AN-108 |
| `sessions.resolveSession`, `SessionService`, `SessionResolution`                                         | method    | AN-17 to AN-21, AN-41, AN-95, AN-108                                                                          |
| `users.listSummaries`, `users.findSummary`, `users.findUserIdByEmail`, `UserDirectoryService`            | method    | AN-31 to AN-34, AN-77                                                                                         |
| `createUserDirectory`, `UserSummaryForAdmin`                                                             | function  | AN-85                                                                                                         |
| `checkOwnerTag`, `OwnerTagRefusal`, `OWNER_TAG_HEADER`                                                   | function  | AN-25, AN-74 to AN-76                                                                                         |
| `deriveOwnerTag`, `deriveOwnerTagKey`                                                                    | function  | AN-23, AN-24, AN-73                                                                                           |
| `authOptions`: the options of the instance, for schema generation and test fixtures                      | function  | AN-86                                                                                                         |
| `APIError`, `parseCookies`, `toNodeHandler`: Better Auth's own, so that a host loads one copy of the SDK | re-export | AN-58                                                                                                         |
| `./schemas`: `currentUserSchema`, `CurrentUser`, `OWNER_TAG_PATTERN`                                     | schema    | AN-22, AN-59, AN-71                                                                                           |
| `./db`: the four identity tables and their relations                                                     | tables    | AN-35, AN-60                                                                                                  |

### Errors

| Error                                                                       | Means                                                             | What changed                                     | Statements                                                 |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------- |
| `Error` from `readAuthConfig`                                               | A setting is missing or invalid                                   | Nothing                                          | AN-2 to AN-5, AN-62, AN-63, AN-88                          |
| 400 `SIGN_IN_PARAMETER_REFUSED`                                             | The start request chose an OAuth input itself                     | Nothing                                          | AN-8                                                       |
| 400 `INVALID_REDIRECT_URL`                                                  | A redirect URL cannot be sent as a header                         | Nothing                                          | AN-66                                                      |
| 403                                                                         | The redirect URL, or the origin of a sign-out, is not trusted     | Nothing                                          | AN-9, AN-30                                                |
| 302 with `error`                                                            | GitHub, the state or the provisioning refused the callback        | No session exists                                | AN-12 to AN-14, AN-49, AN-93, AN-96, AN-99, AN-100, AN-104 |
| 503 `SIGN_OUT_UNAVAILABLE`                                                  | The end of the session is not confirmed                           | Unknown: the session may still stand             | AN-28                                                      |
| 428 `OWNER_TAG_MISSING`, 400 `OWNER_TAG_MALFORMED`, 409 `OWNER_TAG_CHANGED` | The sign-out does not carry the tag of its session                | Nothing                                          | AN-94                                                      |
| A rejection of `auth.handler`                                               | A failure without a refusal of its own                            | No response, and possibly a user without session | AN-15, AN-16                                               |
| `unauthenticated`                                                           | No valid session stands behind the request                        | Nothing                                          | AN-18                                                      |
| `unavailable`                                                               | The identity store cannot answer                                  | Nothing                                          | AN-19, AN-108                                              |
| `missing`, `malformed`, `changed`                                           | The caller's tag is absent, unreadable or that of another session | Nothing                                          | AN-25, AN-74, AN-75                                        |
| The database's own error, from `users`                                      | The identity store cannot answer                                  | Nothing                                          | AN-34                                                      |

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

- **AN-1** `readAuthConfig` returns the origin, the secret, the GitHub client credentials and the optional cookie prefix ([secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials)). (for AN-P11)
- **AN-61** `readAuthConfig` reads only the environment it is given.
  Without it, a value left over on the machine could decide who is let in. (for AN-P1, AN-P11)
- **AN-2** If `APP_ORIGIN` is not a bare origin served over HTTPS, or over HTTP on `localhost` or `127.0.0.1`, `readAuthConfig` throws.
  Without it, a session could travel unencrypted. (for AN-P1)
- **AN-3** If the secret is missing or shorter than 32 characters, `readAuthConfig` throws.
  Without it, somebody could guess the secret and forge what a browser sends. (for AN-P1)
- **AN-62** If a GitHub credential is missing or empty, `readAuthConfig` throws. (for AN-P11)
- **AN-63** If a cookie prefix is given that is not one lowercase DNS label, `readAuthConfig` throws.
  Without it, two local copies on one machine could take each other's cookie. (for AN-P11)
- **AN-4** The error of `readAuthConfig` names every invalid setting. (for AN-P11)
- **AN-64** The error of `readAuthConfig` contains no value of the environment. (for AN-P6)
- **AN-5** If `BETTER_AUTH_TELEMETRY` holds a value that would turn the SDK's telemetry on, `readAuthConfig` throws.
  Without it, the makers of the SDK would be told about our application. (for AN-P6)
- **AN-88** If `BETTER_AUTH_TRUSTED_ORIGINS` or `BETTER_AUTH_SECRETS` holds a value, `readAuthConfig` throws.
  Without it, the SDK would count that value beside or before the configured origin and secret. (for AN-P1)

### Starting a sign-in

- **AN-6** GitHub is the only way to sign in: a request with email and password, with another provider or anonymously creates no session ([authentication](../../../docs/system/identity-and-access.md#authentication)). (for AN-P1)
- **AN-7** When a sign-in starts from the trusted origin, the answer is the GitHub authorization URL with a single-use state and a PKCE challenge ([signing in](../../../docs/product/experience/first-contact.md#signing-in)).
  Without it, somebody could finish a sign-in that another person began. (for AN-P1)
- **AN-65** The authorization URL asks for exactly the scopes `read:user` and `user:email`. (for AN-P6)
- **AN-8** If a start request carries scopes, authorization parameters, a login hint, an ID token or additional data, it is refused with 400 `SIGN_IN_PARAMETER_REFUSED`.
  No OAuth state is stored and GitHub is not contacted.
  Without it, a caller could make us ask GitHub for more rights than we need. (for AN-P6)
- **AN-9** If a redirect URL of a start request does not resolve to a path on the trusted origin that begins with a single `/`, the request is refused with 403.
  No OAuth state is stored.
  Without it, a sign-in could end on the page of a stranger that looks like ours. (for AN-P1, AN-P3)
- **AN-66** If the callback, new-user or error URL of a start request passes AN-9 and cannot be sent as a `Location` header, the request is refused with 400 `INVALID_REDIRECT_URL`.
  No OAuth state is stored.
  Without it, the sign-in would fail only after the person agreed at GitHub, with an error text of the server. (for AN-P3, AN-P6)

### Completing a sign-in

- **AN-10** When a callback completes for a GitHub identity seen for the first time, one local user and its GitHub association are created in one atomic step. (for AN-P2)
- **AN-67** When a callback completes, it issues a session and redirects to the callback URL with the session cookie. (for AN-P3)
- **AN-11** When a callback completes for a GitHub identity already associated, the session is one of the same local user, whatever its email is now. (for AN-P2)
- **AN-92** A GitHub identity is the permanent number of the GitHub account, never its login name or email address. (inspection)
  Without it, whoever takes over a login name that was given up would get into the account. (for AN-P1, AN-P2)
- **AN-68** A new sign-in leaves the user's existing sessions valid. (for AN-P4)
- **AN-12** If the email of the GitHub account belongs to another local user, the callback gives no session of that user, and changes neither that user nor its associations.
  Without it, whoever has the address would get into the account. (for AN-P1)
- **AN-100** If the email of the GitHub account belongs to another local user, the callback creates no user and no association, and redirects to the error URL without a session. (no reason found)
- **AN-13** If GitHub refuses the code or answers with an error, or the state is missing, unknown, already used or expired, the callback redirects with an `error` code, to the error URL of its start where it knows that (otherwise AN-93).
  It issues no session and creates no user. (for AN-P1, AN-P3)
- **AN-99** If a callback arrives in another browser than the one that began the sign-in, it issues no session and creates no user.
  Without it, a stranger could send somebody a link that signs them in to the account of the stranger. (for AN-P1)
- **AN-93** If a callback knows no error URL of its start, because the state is missing, unknown or already used, it redirects to a page of the application that can report the failure.
  Without it, a person who goes back in the browser ends on raw text; one who waits long at GitHub may. (for AN-P3)
- **AN-104** A callback that redirects for a failure does so with exactly one `error`, `signin` unless AN-96 names another, and no `error_description`; the rest of the address stays, as far as AN-106 allows.
  Without it, the page would not learn that the sign-in failed, and words of GitHub would stand in the address. (for AN-P3, AN-P6)
- **AN-106** No callback redirects away from the trusted origin, also not for an address that an earlier start stored; a failed one then leads to the sign-in page.
  Without it, a sign-in could end on another site. (for AN-P1, AN-P3)
- **AN-107** A callback whose `state` holds a character that no started sign-in has in its state is answered like one with an unknown state, without asking the store.
  Without it, a request that no sign-in made could read as a failure of the store. (for AN-P10)
- **AN-14** If provisioning fails, the callback leaves no user and no association, and redirects to the error URL without a session.
  Without it, an account that nobody can enter would keep its email address taken. (for AN-P2)
- **AN-105** When a callback redirects because a new user could not be stored, the host's logger receives one error that holds nothing of the person or of the failure.
  Without it, a store that takes no new users would show to the visitor alone. (for AN-P10)
- **AN-15** If issuing the session fails after provisioning, the callback issues no session, the provisioned user remains, and that person's next sign-in reaches this same user.
  Without it, one failure would shut the person out, or give them a second account. (for AN-P2)
- **AN-16** If the handler meets a failure it has no refusal for, such as an unreadable GitHub profile or a store error, also while it looks up the OAuth state or the user, it rejects with an error.
  It has produced no response, cookie or redirect. (for AN-P10)

### Reading the session

- **AN-17** When the headers carry the cookie of a stored session that has not expired and was not revoked, `resolveSession` returns `authenticated` with the projection of the session's user. (for AN-P10)
- **AN-18** When the headers carry no session cookie, or one whose signature fails or whose session is unknown, expired or revoked, `resolveSession` returns `unauthenticated`. (for AN-P1, AN-P4)
- **AN-19** If the identity store cannot answer, `resolveSession` returns `unavailable`.
  Without it, an outage would look to everybody as if they were signed out. (for AN-P1, AN-P10)
- **AN-20** If any other failure occurs, or the session's user does not fit the projection, `resolveSession` rejects. (for AN-P1, AN-P10)
- **AN-21** Every read verifies the session in the database, on whichever instance it runs; no cached session is used.
  Without it, a session that was ended would live on in another process. (for AN-P4)
- **AN-108** If the read that finds a session fails, also at a sign-out, the host's logger receives one warning with one code only.
  The code is the SQLSTATE, else `NO_ANSWER` or `CONNECTION_LOST`, else the database failure's kind ([DB-80](../../foundation/db/REQUIREMENTS.md#required-behavior)), else `unknown`.
  Without it, nobody could tell why the store could not be read. (for AN-P6, AN-P10)

### The projection of the user

- **AN-22** The projection is exactly the user's id, display name, email, session tag and, once built, display settings (AN-70). (for AN-P6)
- **AN-71** `currentUserSchema` refuses a projection with any other field, or without one of its fields.
  Without it, a field added by mistake would reach the browser. (for AN-P6)
- **AN-70** The projection carries the user's stored display settings. (not built) (for AN-P8)

### Display settings

- **AN-54** Each local user has display settings for color scheme, text size, contrast, motion, sound and art, each with one of its allowed values or unset; a new user has every one unset ([personal settings](../../../docs/product/experience/settings.md#personal-settings)). (not built) (for AN-P8)
- **AN-55** When the verified user changes display settings, exactly the given values are stored for that user only, and returned. (not built) (for AN-P8)
- **AN-56** If a change names a setting or a value outside the allowed set, it is refused and no setting changes. (not built) (for AN-P8)

### The tag of a session

- **AN-23** A session's tag is the same at every read, on every instance configured with the same secret.
  Without it, pages of a session that still stands would be refused. (for AN-P5)
- **AN-73** Another session has another tag, also after a new sign-in of the same user, and so has the same session under another secret. (for AN-P5)
- **AN-24** The tag reveals neither the session id nor the secret: it is a keyed one-way derivation, under a key derived from the secret. (analysis) (for AN-P6)
- **AN-25** When a caller sends no tag, `checkOwnerTag` returns `missing`. (for AN-P5)
- **AN-74** When a caller sends more than one tag, or a value that is not in the tag format, `checkOwnerTag` returns `malformed`. (for AN-P5)
- **AN-75** When a caller sends a well-formed tag that is not the expected one, `checkOwnerTag` returns `changed`. (for AN-P5)
- **AN-76** When a caller sends the expected tag, `checkOwnerTag` returns no refusal. (for AN-P5)

### Signing out

- **AN-26** When a sign-out from the trusted origin carries a valid session and its tag, the session is deleted and confirmed gone before the answer is success and clears the cookie. (for AN-P4)
- **AN-27** When a sign-out carries no session, or an unknown or expired one, it succeeds and clears the cookie.
  Without it, a person whose session has already ended would be told that signing out failed. (for AN-P4)
- **AN-28** If the deletion fails or cannot be confirmed, the sign-out answers 503 `SIGN_OUT_UNAVAILABLE` without a `Set-Cookie`, so that the browser can try again. (for AN-P4)
- **AN-29** A sign-out ends only the session it carries; the user's other sessions stay valid. (for AN-P4)
- **AN-30** If a sign-out with a cookie comes from an untrusted origin or names no origin, it is refused with 403.
  Nothing is revoked or cleared.
  Without it, any other website could sign people out. (for AN-P4)
- **AN-94** If a sign-out with a valid session carries no owner tag, it is refused with 428 `OWNER_TAG_MISSING`; a malformed or repeated one with 400 `OWNER_TAG_MALFORMED`; that of another session with 409 `OWNER_TAG_CHANGED`.
  Nothing is revoked or cleared.
  Without it, an old page would sign out the person who has signed in since. (for AN-P5)

### A deleted account

Constrained by [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted).

- **AN-95** When an account is closed, all its sessions end: every later read with one of them returns `unauthenticated`. (not built) (for AN-P7)
- **AN-96** While an account is closed, a sign-in with its GitHub identity opens no session, creates no user and does not restore it by itself; the error URL it redirects to says that it is closed. (not built)
  Without it, a deleted account would open again by itself, or the person would have two. (for AN-P7)
- **AN-97** When a closed account is restored within 30 days, the next sign-in reaches the same user with the name, email and display settings from before, and no earlier session works again. (not built) (for AN-P7)
- **AN-98** When 30 days have passed since an account was closed, its name, email, picture, GitHub association and display settings are deleted. (not built) (for AN-P7)
- **AN-101** The id of a user is never given to another user, also after its details were deleted. (analysis)
  Without it, a new person would inherit the records that must stay. (for AN-P7)
- **AN-102** When somebody signs in with a GitHub identity whose account was deleted for good, a new user is created. (not built)
  Without it, a person who once deleted their account could never come back. (for AN-P7)
- **AN-103** When a backup of the database is restored, details that were deleted after it was made do not come back ([erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure)). (not built) (for AN-P7)

### Identity reads for administration

- **AN-31** `listSummaries` returns the user id, display name and sign-up time of exactly the existing users among the given ids; unknown ids are left out. (for AN-P10)
- **AN-77** When `listSummaries` is given no id, it returns an empty list without reading the store. (no reason found)
- **AN-32** `findSummary` returns the same three facts of one user, or `undefined` when no user has that id. (for AN-P10)
- **AN-33** `findUserIdByEmail` returns the id of the user whose email is exactly the given one, or `undefined` when there is none.
  Without it, the local setup could not find the user it is to make an operator. (for AN-P10)
- **AN-34** If the store fails, each of these reads rejects with the store's error.
  Without it, an outage would look like a user who does not exist. (for AN-P10)

### Public surface

- **AN-58** `@offscreen/authn` exports at runtime exactly `APIError`, `OWNER_TAG_HEADER`, `SessionService`, `authOptions`, `checkOwnerTag`, `createAuthnServices`, `createUserDirectory`, `deriveOwnerTag`, `deriveOwnerTagKey`, `parseCookies`, `readAuthConfig` and `toNodeHandler`.
  Without it, a part of the inside could become something that others build on. (for AN-P10)
- **AN-59** `@offscreen/authn/schemas` exports at runtime exactly `OWNER_TAG_PATTERN` and `currentUserSchema`.
  Without it, server code could reach the browser with it. (for AN-P6, AN-P10)
- **AN-60** `@offscreen/authn/db` exports at runtime exactly the tables `account`, `session`, `user` and `verification` and the relations `accountRelations`, `sessionRelations` and `userRelations`. (for AN-P10)
- **AN-78** The created services are exactly `auth`, `sessions` and `users`. (for AN-P10)
- **AN-85** `createUserDirectory` returns the identity reads without any sign-in configuration.
  Without it, a tool that reads a name would need the secrets of the sign-in. (for AN-P10)
- **AN-86** `authOptions` gives the generation of the tables and the browser tests the options of the created instance, without the request hook that refuses inputs and ends sessions. (inspection)
  Without it, both would be made for other options than those in use. (for AN-P10)

## Services

A statement no row names is met by the Better Auth instance, which `BetterAuthClient` sets up.
The display settings (AN-54 to AN-56, AN-70) and the closing of an account (AN-95 to AN-98, AN-102, AN-103), all not built, are in no row either: building them needs its own decision on this list.

| Service                | Responsible for                                                                                                          | Statements                                                                       | May call | Not its job                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | -------- | ----------------------------------------- |
| `SessionService`       | Who is asking: verifies the session, confirms its end before sign-out, removes the sessions and OAuth state that expired | AN-17 to AN-23, AN-26 to AN-29, AN-41, AN-51, AN-52, AN-73, AN-84, AN-94, AN-108 | none     | Setting up sign-in, which is the client's |
| `UserDirectoryService` | What Admin may know about users: name and sign-up time, and the user with an exact email                                 | AN-31 to AN-34, AN-77                                                            | none     | Deciding who may ask, which is Admin's    |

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

| File                                    | Its job                                                                                                      | Must not hold                                                                 |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `index.ts`                              | The `.` entry: the names of AN-58 and their types                                                            | Wiring (`authn.module.ts`)                                                    |
| `authn.module.ts`                       | Creates the services, the user directory alone, and the bare options (AN-78, AN-85, AN-86)                   | An option of the instance (`better-auth/better-auth.client.ts`)               |
| `schemas/current-user.schema.ts`        | Declares the projection and the tag format (AN-22, AN-71)                                                    | Deriving a tag (`session/owner-tag.rules.ts`)                                 |
| `config/auth-config.schema.ts`          | Declares the settings and what each may hold (AN-2, AN-3, AN-5, AN-62, AN-63, AN-88)                         | The error and the returned shape (`config/auth-config.rules.ts`)              |
| `config/auth-config.rules.ts`           | `readAuthConfig`: the configuration, or an error that names settings and no value (AN-1, AN-4, AN-61, AN-64) | Reading the process environment (its caller passes it)                        |
| `db/auth.table.ts`                      | Declares the four identity tables and their relations, the `./db` entry (AN-35 to AN-39). Generated          | Queries (the repositories)                                                    |
| `session/session.service.ts`            | `SessionService`: the verified read, the confirmed end before a sign-out and the removal of what expired     | Which request calls it (`better-auth/better-auth.client.ts`)                  |
| `session/session.repository.ts`         | Deletes the sessions and the OAuth state that expired before an instant                                      | Revoking a session, which the SDK does (`session/session.service.ts` asks it) |
| `session/session.types.ts`              | The outcomes of a read, and what the service uses of the instance                                            | The projection (`schemas/current-user.schema.ts`)                             |
| `session/owner-tag.rules.ts`            | Derives the key and the tag of a session, and checks a caller's tag (AN-23 to AN-25, AN-73 to AN-76)         | The HTTP answer to each refusal (the API)                                     |
| `users/user-directory.service.ts`       | `UserDirectoryService`: the three identity reads (AN-31 to AN-33, AN-77)                                     | The queries (`users/user.repository.ts`)                                      |
| `users/user.repository.ts`              | Reads id, name and sign-up time by id, and an id by email                                                    | The shape Admin receives (`users/user-summary.mapper.ts`)                     |
| `users/user-summary.mapper.ts`          | A user's row as the summary Admin receives                                                                   | Selecting columns (`users/user.repository.ts`)                                |
| `better-auth/better-auth.client.ts`     | `BetterAuthClient`: the options and hooks of the instance (AN-6, AN-42, AN-50, AN-90, AN-91, AN-93)          | What refuses a sign-in input (`better-auth/sign-in.rules.ts`)                 |
| `better-auth/sign-in.rules.ts`          | Refuses chosen OAuth inputs and unfit redirect URLs; which state can be ours (AN-8, AN-9, AN-66, AN-107)     | Ending a session at sign-out (`session/session.service.ts`)                   |
| `better-auth/failed-callback.client.ts` | `FailedCallbackClient`: what a failed callback answers, rejects and tells the host (AN-16, AN-104, AN-105)   | Setting up the instance (`better-auth/better-auth.client.ts`)                 |

## Owned data

The columns are in [the table declarations](src/db/auth.table.ts); the migrations are in [`tools/db-migrations`](../../../tools/db-migrations/README.md).

| Data           | Kept until                                                                                                      | Erased by                                 | Statements                        |
| -------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | --------------------------------- |
| `user`         | [30 days after account deletion](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted) | [Nothing yet](#defects-to-fix)            | AN-36, AN-37, AN-98, AN-101       |
| `account`      | Its user is removed                                                                                             | The database, with the user               | AN-38, AN-39, AN-50, AN-79        |
| `session`      | Sign-out, or the first sign-in after it expired                                                                 | Sign-out; the removal of what expired     | AN-26, AN-39, AN-51, AN-79, AN-89 |
| `verification` | The callback, or the first sign-in after it expired                                                             | The callback; the removal of what expired | AN-13, AN-52                      |

- **AN-35** `@offscreen/authn/db` declares every table, column and constraint the instance uses. (inspection)
  Without it, a sign-in would fail on a column that no migration made. (for AN-P10)
- **AN-36** The package is the only reader and writer of its tables, also for the local tools `(not built)`; no other unit joins or references them.
  Without it, any package could read email addresses. (for AN-P6, AN-P10)
- **AN-37** A local user is identified by an opaque id that never changes and depends on neither the email nor the display name. (for AN-P2)
- **AN-38** A GitHub identity is associated with at most one local user, also after concurrent first sign-ins. (for AN-P2)
- **AN-39** The store refuses an association or a session without an existing user.
  Without it, a GitHub account or a session could lead to a user who does not exist. (for AN-P2)
- **AN-79** When a user is removed, its associations and sessions are removed with it. (for AN-P7)
- **AN-89** A session's client address and user agent are stored only with the session, and go with it. (inspection) (for AN-P6)
- **AN-91** The client address stored with a session is the one the host supplies in `x-offscreen-client-ip` ([API-84](../../../apps/api/REQUIREMENTS.md#required-behavior)).
  Of an IPv6 address the network is stored, its first 64 bits. (no reason found)
- **AN-50** The store holds no GitHub access, refresh or ID token. (for AN-P6)

## Invariants

- **AN-41** Only the verified session decides the user `resolveSession` returns: no other header, field or tag a caller sends names or changes it. (for AN-P1)
- **AN-42** The session cookie is `HttpOnly` and `SameSite=Lax`. (for AN-P1)
- **AN-81** The session cookie is `Secure` exactly when the origin is served over HTTPS. (for AN-P1)
- **AN-82** Where a cookie prefix is configured, the name of the session cookie begins with it.
  Without it, local copies on one machine would overwrite each other's session. (for AN-P11)
- **AN-43** The session token appears only in the session cookie, never in a response body, a URL or a redirect. (for AN-P1)
- **AN-44** The package writes nothing to standard output or standard error. (for AN-P6)
- **AN-80** No response contains a store error, a token, the secret or GitHub's error text, also not the one that comes with a sign-in given up at GitHub. (for AN-P6)
- **AN-90** The instance counts no request and refuses none for its number: the host limits the operations it serves ([API-28](../../../apps/api/REQUIREMENTS.md#required-behavior)).
  Without it, a second limit, which the host does not know, would refuse people whom the host lets in. (for AN-P3)
- **AN-45** The instance contacts no network party but GitHub and its store. (for AN-P6)
- **AN-46** Every operation settles only after its own store and GitHub work has finished, so a host that awaits it may close the store afterwards. (analysis)
  Without it, a restart would cut off a sign-in that had begun. (for AN-P9)

## Bounds

- **AN-47** **Limit:** a session authenticates for at most seven days from its issue; no operation extends it. (for AN-P4)
- **AN-49** **Limit:** each GitHub call of a callback ends within five seconds and is not repeated.
  A callback whose call reaches the deadline issues no session. (for AN-P9)

| Policy value                                                                      | Value                                    | Serves |
| --------------------------------------------------------------------------------- | ---------------------------------------- | ------ |
| `SESSION_LIFETIME_SECONDS`                                                        | 7 days                                   | AN-47  |
| Provider deadline: the [patch](../../../patches/README.md) of `@better-auth/core` | 5 s                                      | AN-49  |
| Registration                                                                      | Open: every GitHub identity may register | AN-10  |

## Best effort

- **AN-51** Each sign-in deletes the sessions that have expired ([privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md)). (for AN-P9)
- **AN-52** Each sign-in deletes the OAuth state that has expired. (for AN-P9)
- **AN-84** If deleting what expired fails, the sign-in succeeds and the host's logger receives one warning.
  What expired stays until a later sign-in, and is accepted from nobody. (for AN-P9)

## Concerns

| Concern                   | Answer                                                                                                                       |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | None: the package says who is asking. Admin decides who may use the identity reads, and the API which operations are served. |
| Untrusted input           | AN-8, AN-9, AN-18, AN-30, AN-41, AN-66, AN-74, AN-94, AN-99, AN-106, AN-107                                                  |
| Secrets and personal data | AN-22, AN-24, AN-43, AN-44, AN-50, AN-64, AN-80                                                                              |
| Concurrent calls          | AN-29, AN-38                                                                                                                 |
| Repetition and retry      | AN-13, AN-15, AN-27, AN-28                                                                                                   |
| A dependency fails        | AN-13 to AN-16, AN-19, AN-28, AN-34, AN-49, AN-84, AN-108                                                                    |
| Atomicity                 | AN-10, AN-14, AN-15                                                                                                          |
| Retention and erasure     | AN-51, AN-52, AN-79, AN-97, AN-98, AN-101 to AN-103 and the [defects](#defects-to-fix)                                       |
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
- Stopping an account from signing in while it is not deleted: a freeze stops its spending only ([access and entitlements](../../../docs/product/policies/access-and-entitlements.md#not-required)).
- Operator step-up and paired devices: intended, not built ([identity and access](../../../docs/system/identity-and-access.md#not-required)).
- Email and password, other providers, account linking, session listing or management, a public session read, a separate authentication service, custom credential or session handling.

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** an account cannot be closed, restored or deleted. A person who asks for it stays signed in, can sign in again, and their name, email address and picture stay for good. Target: [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted). Every other package waits for this one to say that an account is closed: running work, a membership and the data they keep depend on it. Decides: the tech lead, how, and how the others learn of it. Waits: AN-P7, AN-95 to AN-98, AN-102, AN-103.
- **Defect:** an email address shuts people out. Whoever comes first with an address keeps it, also when GitHub never verified it or they have given it up, and its real holder then cannot sign in at all. A stranger can do that on purpose. Keeping the two apart needs no refusal: a user of their own would do. Recommended: people are identified by the number of their GitHub account, never by an address, so two users may have the same one, and `findUserIdByEmail` says when an address is not unique. Decides: the tech lead, how. Waits: AN-33, AN-100.
- **Defect:** the local command `pnpm dev:play provision-live` reads the table of users itself instead of asking `findUserIdByEmail`. Decides: the tech lead. Waits: AN-36.
- **Defect:** each sign-in looks through all stored sessions and all stored states to delete those that have expired, without an index and without a limit, although [no request is served by an unbounded read](../../../docs/system/performance-and-capacity.md#invariants). Decides: the tech lead, how. Waits: AN-P9, AN-51, AN-52.

- **Defect:** a sign-in that fails because of GitHub or of our credentials there, such as a refused code or a profile that GitHub does not give, comes back to the sign-in page and leaves no line for an operator. Decides: the tech lead, which failures are recorded and how; the owner, whether a record may hold personal data ([#321](https://github.com/DenisSkulovic/offscreen-rpg/issues/321)). Waits: AN-P10.

- **Defect:** when the store fails after a sign-out has found its session, the log says nothing: the SDK reads and deletes the session itself and drops part of the reasons. Recommended: log the reason where the SDK still gives one. Decides: the tech lead, when. Waits: AN-108.

### Questions for the owner

- **Needs clarification:** how does a person see everything that is kept here about them, have it corrected, and take it with them? They are [promised all of it](../../../docs/product/policies/privacy-and-data.md#requests-about-personal-data), and nothing here does any of it. Who may ask, for a deletion too, how the request is checked and in what form the data is handed over is open [for the whole system](../../../docs/system/privacy-and-data-lifecycle.md#not-required), so it is not asked again here. Decides: the owner, there. Waits: statements on seeing, correcting and exporting; until then nobody may invoke a deletion.

### For the tech lead to find out

- **Not built yet:** nobody can choose how text looks, motion, sound or images, as the page on [settings](../../../docs/product/experience/settings.md#personal-settings) says. Nothing stores such a choice. Decides: the tech lead, when and how. Waits: AN-P8, AN-54 to AN-56, AN-70.
- **Needs clarification:** may a person restore their closed account themselves, by signing in and confirming it? It is settled that they [can have it restored](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted), not how. X, Discord and Meta offer it that way. Recommended: yes, with an explicit confirmation, never by the sign-in alone. Decides: the tech lead writes the product wording, the owner approves it. Waits: AN-96, AN-97.
- **Needs clarification:** what happens when a person's name or email address changes, or their GitHub account is gone? Name and address are taken at the first sign-in and never again. Whoever has lost their GitHub account has no way back to what they made. Recommended: take both over at every sign-in, and let an operator connect an account to a new GitHub account after the same check as for a data request. Decides: the tech lead proposes the change, the owner approves it. Waits: AN-11.
- **Needs clarification:** can a person see where they are signed in, and end those sessions? Whoever loses a computer cannot end the session on it, and it goes on for up to seven days. No page asks for it; GitHub and others offer it. Recommended: "sign out everywhere" on the account page, first in the product page on [settings](../../../docs/product/experience/settings.md). Decides: the tech lead proposes the page, the owner approves it. Waits: AN-29, AN-68.
- **Needs clarification:** what are the client address and the browser's name kept for with each session, and the address of the GitHub picture with each user? Nobody reads any of them. Recommended: do not store the picture, and store the other two only once a person can see a list of their sessions. Decides: the tech lead. Waits: AN-89, AN-91.
- **Needs clarification:** what goes wrong when a request for no summary at all asks the database first? The answer is the same empty list (AN-31). Recommended: drop it. Decides: the tech lead. Waits: AN-77.
- **Needs clarification:** an answer to a sign-out that arrives after a newer sign-in clears the cookie that the browser then holds. The newer session stands, but the person has to sign in again. Recommended: accept it, since it needs a sign-in to overtake an answer and nobody else gets in. Decides: the tech lead. Waits: AN-P4.
