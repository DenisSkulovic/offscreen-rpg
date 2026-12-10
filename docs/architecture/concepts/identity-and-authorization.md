# Identity and authorization

**View:** cross-cutting concept. **Concern:** how does every request establish who is acting, and how is access to each resource decided?

**Requirements it satisfies:** [sessions and sign-in](../../system/platform/identities-and-access.md#sessions-and-sign-in-implemented), [session incarnation tag](../../system/platform/identities-and-access.md#session-incarnation-tag), [authorization is separate from the session](../../system/platform/identities-and-access.md#authorization-is-separate-from-the-session), [selected resource authorization](../../system/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1), [cross-owner 404](../../system/platform/security-and-trust-boundaries.md#cross-owner-404), [authenticated actor scope](../../system/platform/http-api-and-client-contracts.md#authenticated-actor-scope).

## How it works

1. **Sign-in.** [authn](../../../packages/platform/authn/README.md) runs one Better Auth instance: GitHub OAuth, then a database-backed session in a cookie. There is no other way in.
2. **Session check at the edge.** The API's authentication guard resolves the cookie to a verified, database-backed session before any protected handler runs, and fails closed: no session or a revoked one is 401, an unavailable identity store is 503. The Web server asks the API for the session rather than reading it itself.
3. **Owner tag.** The browser sends the account it believes it is acting for. The API refuses a request whose session now belongs to a different account, so a tab left open across a sign-out and a new sign-in cannot act as the new account.
4. **Actor, not role.** The handler passes the authenticated actor to the owning package. Holding a session grants nothing beyond being that actor.
5. **Authorization inside the owner.** Each package decides access to its own resources inside its own operation, against committed state, on every read and command: story membership in stories, collection roles in document-collections, profile roles in storyteller, operator grants in admin. A long-lived stream re-checks authority before every read it triggers.
6. **Concealment.** A resource the actor may not see and one that does not exist give the same answer.

Operators use the same sign-in. What makes an account an operator is a grant held by [admin](../../../packages/domain/admin/README.md), checked at database time, with every disclosure and change audited.
