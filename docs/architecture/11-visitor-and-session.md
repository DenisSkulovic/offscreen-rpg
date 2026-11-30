# 11. Visitor, GitHub sign-in and a private page

**Dated legacy source journey.** The source labels and paths below refer to the inspected baseline, not the selected API/Next E1 or a demonstrated First Playable campaign. For current standing start at the [human tour](00-human-tour.md) and [STATUS](../../STATUS.md).

**Question:** Someone types our URL into a browser. What actually happens? **Baseline:** source inspected at `e2c0e751` on 2026-11-23; CURRENT SOURCE, **not** a live OAuth/browser acceptance. [Canonical identity contract](../technical/platform/identities-and-access.md). [Back to the human map](00-human-tour.md).

## A visitor needs almost nothing

```mermaid
flowchart TD
  Visit["GET / anonymous"] --> Next["Next.js app/page.tsx"]
  Next --> Portal["PublicPortal server component"]
  Portal --> Choice{"Visitor choice"}
  Choice --> Demo["Public demo / preview"]
  Choice --> Login["/sign-in"]
  Login --> OAuth["Better Auth → GitHub OAuth"]
  OAuth --> Valid{"Successful session?"}
  Valid -->|no| Retry["Sign-in error / try again"]
  Valid -->|yes| Private["Private Next.js page"]
  Private --> Me["Nest GET /api/me with cookie"]
  Me --> Gate{"Session recognized?"}
  Gate -->|no| Login
  Gate -->|yes| Owned["Owner-scoped stories/drafts fetch"]
```

| Step | What you see | Code to open |
| --- | --- | --- |
| Anonymous `/` | Public portal, no Nest session dependency in this component | [page](../../apps/web/app/page.tsx) → [PublicPortal](../../apps/web/src/features/public-portal/public-portal.tsx) |
| Sign-in page | Continue with GitHub, optional safe return destination | [sign-in page](../../apps/web/app/sign-in/page.tsx) → [button](../../apps/web/src/features/session/sign-in-button.tsx) |
| OAuth round-trip | GitHub redirects through Better Auth's `/api/auth` handler, with callback/error URL | [browser auth client](../../apps/web/src/lib/auth-client.ts) → [Better Auth setup](../../apps/api/src/modules/auth/auth.ts) |
| Private layout | User must have a session | [authenticated layout](../../apps/web/app/%28authenticated%29/layout.tsx) → [requireViewer](../../apps/web/src/server/viewer.ts) |
| Account check | Nest looks up session via Better Auth | [IdentityService + `GET /api/me`](../../apps/api/src/modules/auth/identity.ts) |
| Owned story list | Two independent owned-resource reads, not only a login test | [stories page](../../apps/web/app/%28authenticated%29/stories/page.tsx) → [stories controller](../../apps/api/src/modules/stories/controllers/catalogue-and-launch.ts), [draft controller](../../apps/api/src/modules/drafts/controller.ts) |

**Registration:** The inspected web UI uses GitHub social sign-in, not a separate password-registration form. A first-time account is handled by Better Auth's user/session data. Do not invent an additional registration page or claim that OAuth succeeded in the real cluster without a browser proof.

## The session is a pass, not a master key

```mermaid
sequenceDiagram
  actor Visitor
  participant Web as Next private page
  participant API as Nest
  participant Auth as Better Auth
  participant Game as Story operations
  Visitor->>Web: GET /stories
  Web->>API: GET /api/me with session cookie
  API->>Auth: Validate session
  Auth-->>API: User ID or no session
  alt no session
    API-->>Web: 401
    Web-->>Visitor: Redirect to sign-in
  else valid session
    API-->>Web: User projection
    Web->>API: GET /api/stories and /api/drafts
    API->>Game: Read only this owner's resources
    Game-->>API: Owned data
    API-->>Web: Story and draft lists
    Web-->>Visitor: Private page
  end
```

**Sign-in proves a provider identity and nothing else.** A GitHub OAuth success never grants access to a story, a staff page or provider spending ([identities and access](../technical/platform/identities-and-access.md#authorization-is-separate-from-the-session)). Two further distinctions matter when reading source: the *actor* of a request is the user the session resolves to, and the selected rule is that every command and snapshot read checks story membership and character control. Membership does not exist yet; the current realization checks the story owner (`story.ownerId`), and shared membership and invitations are selected, not implemented. A terminal bearer is a different, narrower credential accepted only by the story controller.

**Authentication** means “which user is this?” **Authorization** means “can this user read or change this *specific* story?” The private Next layout gates the shell; Nest controllers and business operations still check ownership for individual data. The `requireViewer()` function itself explicitly says it is **not endpoint authorization**.

**Why a cookie passes from Next to Nest:** Next performs request-bound server reads, so its server forwards the incoming visitor cookie to Nest's session validation. It should not invent ownership from a client cache. For detailed cache/SSR behavior, go to [browser and trust](07-client-and-trust.md).

## If it fails

| What breaks | Expected behavior to understand |
| --- | --- |
| No/expired session | Nest `/api/me` returns 401; private Next page redirects to sign-in |
| Nest unreachable | Sign-in screen still offers sign-in; private session gate treats unavailable account service as an error, **not** authenticated access |
| Login succeeds, story belongs to another player | Login does not grant access; story read/command denies by owner |
| Cookie and terminal story bearer both supplied | Story-specific identity path refuses mixed credentials; terminal bearer cannot authenticate Draft or Admin operations |
| Browser loses return path | Safe entry-destination helper constrains where sign-in may redirect |

## Try this five-file tour

1. `apps/web/app/page.tsx` is only a few lines: it hands rendering to PublicPortal.
2. `apps/web/src/features/session/sign-in-button.tsx` is the first client-side network action.
3. `apps/api/src/modules/auth/auth.ts` configures Better Auth.
4. `apps/web/src/server/viewer.ts` gates private server-rendered pages.
5. `apps/api/src/modules/auth/identity.ts` resolves the actual authenticated user.

**Status:** Browser OAuth in the full disposable Kubernetes release has no acceptance evidence (its planned TURN03 gate was cancelled on 2026-11-27). This page documents implemented source and its intended failure behavior, not a live sign-in certification.
