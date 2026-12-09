# Identity and access

**Owns:** who a request is, and the identity-side access boundaries. Resource authorization is not here: under the [selected AUTHZ-D01 E1 contract](security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1) the owning domain enforces resource, action, purpose and business state, not the session or a central authorization package.

**Does not own:** the browser client architecture, Query, forms or SSE delivery; return and journal behavior ([product return](../../product/experience/return-and-journal.md)); scene media honesty ([product presentation](../../product/experience/presentation.md)); the cross-route HTTP rules ([HTTP contract](http-api-and-client-contracts.md)).

## Who owns the boundary

| Boundary | Owner |
| --- | --- |
| Sessions and sign-in | This page, [authentication and sessions](#authentication-and-sessions) |
| Invitations and membership | This page, selected and not implemented ([below](#selected-not-implemented-invitations-and-shared-membership)) |
| Entitlement, funding allowance, task recipe, usage window | [Distinct authorities](./spending-and-entitlements.md#distinct-authorities) |
| Creative setting | [Settings with distinct meanings](../../product/storyteller/profiles-and-settings.md#settings-with-distinct-meanings) |
| Selected topology | [Runtime shape](./topology.md#runtime-shape) |

## Authentication and sessions

### Sessions and sign-in (implemented)

- Better Auth owns PostgreSQL-backed sessions and GitHub OAuth (`packages/platform/authn/src/auth.ts`, tables in `packages/platform/authn/src/db/tables.ts`). The package's own guarantees, with its open corrections, are its [requirement set](../../../packages/platform/authn/README.md#requirements). Its handler is mounted directly in Nest's Express server on exactly three routes (`apps/api/src/modules/auth/auth-http.ts`); no community Nest wrapper is used.
- Sessions expire after 7 days. `updateAge` is one day, but the API's session read disables refresh and the native session route is not mounted, so the API never renews a session; a renewal, if added, keeps the session id. Cookie caching is off, account linking is off, OAuth tokens are encrypted, and secure cookies are used on HTTPS origins. The GitHub scope is `user:email`.
- `resolveSession()` (`packages/platform/authn/src/session.ts`) is the one session read behind the API `AuthGuard`. It reads the session from the database with refresh and cookie cache disabled. A missing, expired or revoked session is unauthenticated (401); a storage failure is unavailable (503). It projects the verified local `userId`, `name`, `email` and the session's `ownerTag` ([below](#session-incarnation-tag)).
- GitHub client id, client secret and `BETTER_AUTH_SECRET` are required; there is no open-access mode, fixed local player or email/password sign-in. The [local development guide](../../runbooks/local-development.md) describes the canonical local origin and callback.
- Sign-out reports success only after revocation of the current session is confirmed. On a failed or uncertain revocation it withholds success and keeps the browser credential so the player can retry. The installed SDK reports success even when the revocation fails; this is an open correction ([Authn known gaps](../../../packages/platform/authn/README.md#known-gaps)).
- OAuth is an identity connection, not the application's access model. The library handles provider callbacks, state and session lifecycle. Session tokens are HttpOnly cookies, never localStorage or query strings; cookie-authenticated mutations are protected by trusted origins and the Origin check.

### Session incarnation tag

Selected by [First Story Experience §6](../../../work/designs/open/first-story-experience/E2-CANDIDATE.md#6-session-incarnation-h3-g06-cf-8) and implemented in `packages/platform/authn/src/owner-tag.ts`:
- `resolveSession` derives `ownerTag` from the verified session by a keyed hash, with the key derived from `BETTER_AUTH_SECRET`, so the tag reveals neither the session id nor the secret. `currentUserSchema` carries it. The derivation is in the [Authn README](../../../packages/platform/authn/README.md#public-interface-and-consumers).
- The tag is the same for one session at every replica, and changes on re-login. Rotating the secret invalidates it.
- It is non-authorizing correlation metadata held only in browser memory: not a credential, operation id or business identity. No raw session id, token, cookie or secret appears in a browser payload, URL, cache key or log; the tag itself may appear in the event-stream URL ([HTTP contract](http-api-and-client-contracts.md#session-incarnation)).
- Its use on story routes (428, 400, 409) is the [HTTP contract's](http-api-and-client-contracts.md#session-incarnation).

### Authorization is separate from the session

Session validation and resource authorization are separate. The [selected AUTHZ-D01 E1 contract](security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1) requires authorization inside the owning operation on every protected read and command. A connection established earlier does not authorize data forever: every stream owner proves current scope and a disclosure cutoff. SSE is not an authentication mechanism. No generic identity-side grant mechanism is selected, and no staff role exists in source.

### Selected, not implemented: invitations and shared membership

Invitations use expiring, revocable random tokens stored hashed. Redemption requires a signed-in user and occurs atomically against capacity and invitation state. Never auto-link accounts because a provider returns a matching email. Notification-channel account linking is a separate flow from signing in.

Preserve a safe internal return destination through sign-in, such as a pending invitation or a story opened from a notification; never accept arbitrary redirect URLs. Keep invitation secrets out of provider redirect parameters, telemetry and referrers. After authentication, recheck invitation expiry, roster capacity and current access before redemption. The same user redeeming twice reaches the existing membership rather than consuming another slot.

An expired session during a choice sends the user through sign-in and back to the current scene. The old choice is never submitted automatically. Clearing an expired session is different from leaving a shared story.

### Intended capabilities without current source

The HOR demolition removed the source of two implemented capabilities. Their product intent stays; their next contracts belong to the named owners and are not selected here.
- **Staff step-up:** staff console entry is a separate, recent-authentication step-up on the player's session, never a staff credential by itself, with denial audited before any staff principal is selected (previous contract: [`2a13b78ba`](https://github.com/DenisSkulovic/offscreen-rpg/blob/2a13b78ba36a2c2b4fecd8199fced50f109b0595/docs/technical/platform/identities-and-access.md#staff-step-up-implemented)). Owner: [Administration](../../../work/designs/open/administration/README.md).
- **Terminal pairing:** the terminal is a second presentation over the same authority ([play and decisions](../../product/experience/play-and-decisions.md#terminal-access-is-a-second-presentation-not-a-second-authority)). Its credential is a distinct, browser-approved, revocable, single-scope bearer from a short one-time pairing, stored only as hashes, never accepted as a staff credential or in a query string (previous contract: [`2a13b78ba`](https://github.com/DenisSkulovic/offscreen-rpg/blob/2a13b78ba36a2c2b4fecd8199fced50f109b0595/docs/technical/platform/identities-and-access.md#terminal-pairing-authorization-boundary)). Owner: the future terminal client design; the [FSX](../../../work/designs/open/first-story-experience/E2-CANDIDATE.md) web routes neither accept nor exclude it.

### Rate limits and funding

Better Auth rate-limits its own routes in the database: 60 requests per 60 s by default, and its native 3 per 10 s for sign-in ([Authn bounds](../../../packages/platform/authn/README.md#bounds)). Account and IP limits also apply to story creation and expensive commands, with stronger per-story and funding limits before inference. Submitted text and payload sizes are bounded. OAuth proves a provider identity; it does not make unlimited free generation safe to fund. Membership checks on this page are not a privacy export and not a right to another person's data.

## Boundaries that stay next door

Next.js is not a second backend for story tables. Authenticated story responses never go into a public or cross-user cache. A `202` acknowledges a persisted command receipt, not a finished narration. WebSockets are not the selected story-update transport. The cross-boundary map of browser, API, session, admission, documents, worker and provider is [platform trust boundaries](./security-and-trust-boundaries.md#boundary-map).
