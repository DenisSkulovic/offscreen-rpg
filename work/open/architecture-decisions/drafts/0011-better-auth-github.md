# 0011 | Better Auth with GitHub sign-in and database-backed cookie sessions

- **Status:** Accepted
- **Date:** 2026-12-10
- **Scope:** Architecture
- **Decided by:** Owner

## Context

Storyhand has to know who a request is before any owning package decides what that person may see or do. Participants and operators use the same sign-in; an operator is an ordinary account with a grant held by admin. The API is the authenticated boundary, and the Web server asks the API for the session instead of reading it itself.

The [first technical architecture](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/architecture.md) recommended Better Auth with one OAuth provider: identity and session flows handled by a library and owned by the API, with an integration spike before the scaffold was committed. Its [identity notes](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/client-and-identity.md) added that the library, not Storyhand, handles provider callbacks, state and session lifecycle, and that session tokens live in HttpOnly cookies. GitHub was the first provider.

When the authentication foundation was redesigned from scratch, [AUTHN-D01](https://github.com/DenisSkulovic/offscreen-rpg/blob/3f3b228d05951c823bab6bc1f717b13518e069b3/work/designs/archive/authn/E1-DRAFT.md) treated keeping Better Auth as an open question. It settled on the library's native flow with GitHub as the only method, sessions in Storyhand's own PostgreSQL, the library's Node handler mounted in the API's Express server without a community NestJS wrapper, and no custom credential or session code. The exposure at the time was private development and a lab; public registration was left as a separate owner decision.

The repository does not record a side-by-side comparison with other authentication libraries or hosted identity providers. The options below other than Better Auth are the realistic mainstream alternatives, judged after the fact against the drivers.

## Decision drivers

- **Authoritative revocation and fail-closed reads.** An expired or revoked session cannot authenticate at any API replica, and an unavailable store is distinguished from a bad credential ([sessions and sign-in](../system/platform/identities-and-access.md#sessions-and-sign-in-implemented), [authn invariants](../../packages/platform/authn/README.md#invariants)).
- **Authorization stays with the resource owner.** The session establishes an actor and grants nothing ([authorization is separate from the session](../system/platform/identities-and-access.md#authorization-is-separate-from-the-session)).
- **Stable local identity.** One provider identity maps to one local user, created atomically ([authn required behavior](../../packages/platform/authn/README.md#required-behavior)).
- **Minimized credential exposure.** Tokens stay out of script, URLs, payloads and logs ([authn invariants](../../packages/platform/authn/README.md#invariants)).
- **Maintainability.** No custom credential, session or OAuth handling, and no separate authentication service ([authn not required](../../packages/platform/authn/README.md#not-required)).
- **Data custody.** Identity and sessions live in the one authoritative store, PostgreSQL, under the same backups and migrations as everything else.

## Considered options

**Better Auth, GitHub OAuth, database sessions in Storyhand's PostgreSQL.** The library runs OAuth state, PKCE, callbacks, session issue and revocation, and rate limits. Every session read goes to the database, so revocation is authoritative at every replica and a store outage is visible as such. The session grants nothing by itself. The library generates its tables, which one package owns through Drizzle. It meets every driver; its cost is a database read per authenticated request and a dependency whose defaults need checking against the stated guarantees.

**A hosted identity provider (such as Auth0 or Clerk).** Least authentication code in Storyhand, and mature account features. Identity data and session state move outside PostgreSQL, so data custody fails. Revocation depends either on a call to the provider on every request or on signed tokens that stay valid until they expire. It adds a paid external dependency on the sign-in path.

**Auth.js in the Next.js application.** A widely used library, but centered on Next.js. Authentication would sit in the Web application while the API is the boundary that has to verify every request, which splits one responsibility across two applications and conflicts with keeping applications as thin composition roots.

**Stateless signed tokens instead of database sessions.** No database read per request. Revocation is not authoritative until the token expires unless a revocation list is added, which brings the database read back. Fails the revocation driver.

**Custom OAuth and session handling.** Full control. It means writing and maintaining security-sensitive protocol and cookie code that a maintained library already provides. Fails the maintainability driver.

## Decision

We will authenticate with Better Auth, using GitHub OAuth as the only sign-in method and database-backed cookie sessions stored in Storyhand's PostgreSQL, through one authentication package that the API mounts.

## Consequences

- OAuth protocol details, session lifecycle and route rate limits come from a maintained library instead of Storyhand code.
- Revocation and expiry take effect at every API replica, because each read checks the database.
- Every authenticated request costs one database read; the session store's availability is part of the API's availability.
- Participants need a GitHub account. This suits a private development and lab audience and narrows a public one; opening registration or adding a sign-in method is a separate owner decision, and a second method also needs an account-linking decision.
- The library's defaults do not always match the required guarantees, so the authentication package carries corrections at the host boundary, and each library upgrade has to recheck them.
- Staff step-up and terminal pairing are intended capabilities that will need their own credential designs on top of this session model.

## Revisit when

- The owner selects public registration and it needs a sign-in method other than GitHub, or an identity feature the library cannot provide.
- A required credential, such as terminal pairing or staff step-up, cannot be expressed with Better Auth sessions.
- Measured session reads become a material share of API request latency or database load.
- Better Auth stops publishing security fixes for the release line in use.

## Realized in

- [Sessions and sign-in](../system/platform/identities-and-access.md#sessions-and-sign-in-implemented)
- [Authn requirements](../../packages/platform/authn/README.md#requirements)
- [Identity and authorization](../architecture/concepts/identity-and-authorization.md)
- [Building blocks](../architecture/building-blocks.md)
- [Context](../architecture/context.md)
