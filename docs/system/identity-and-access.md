# Identity and access

**Type:** system requirements. **Owns:** how every request establishes who is acting, how access to each resource is decided, sessions, isolation between accounts and stories, and operator and developer access. **Does not own:** what a participant is promised about their data ([privacy and data lifecycle](privacy-and-data-lifecycle.md)), secrets and untrusted input ([security boundaries](security-boundaries.md)), who may spend money ([financial integrity](financial-integrity.md)), or one unit's own session and grant mechanics ([Authn](../../packages/platform/authn/REQUIREMENTS.md), [Admin](../../packages/domain/admin/REQUIREMENTS.md)).

## Purpose

A participant's story is theirs alone, and an operator acts only within a grant ([privacy and data](../product/policies/privacy-and-data.md#who-sees-a-story), [operator authority](../product/policies/operator-authority.md)). Every application and package that reads or changes private state relies on these guarantees. They are realized as described in [identity and authorization](../architecture/concepts/identity-and-authorization.md) and the [threat model](../architecture/threat-model.md).

## Required behavior

### Authentication

- A person signs in only through an external account provider ([signing in](../product/experience/first-contact.md#signing-in)). There is no open-access mode, fixed local user or product-managed password.
- The verified session's user is the only actor passed to an operation. An actor named in a request body, header or query is never trusted.
- A missing, expired or revoked session, or one of a closed account, is refused as unauthenticated before any work starts. The one exception: the session of a closed account may see the closure, restore the account and sign out. An unavailable identity store is refused as unavailable, also before any work.
- A session expires after a bounded lifetime and is never silently renewed.
- Sign-out reports success only after the session's revocation is confirmed. When revocation fails or is uncertain, success is withheld and the browser keeps its credential so the person can retry.
- A provider identity proves who signed in; it is not the access model. A matching email, story identifier or content hash never links or merges accounts.
- The session credential is never readable by page scripts and never appears in a URL, a browser payload, a cache key or a log. Mutations authenticated by a cookie are accepted only from trusted origins.
- A browser never applies a response or sends a command under a different session than the one that rendered the page. When the session changes underneath an open page, the page stops showing private content and asks for a reload; it never replays an earlier action under the new session. The marker that detects this is correlation, not a credential.

### Authorization

- Authentication is not authorization. The operation that owns a resource authorizes each exact resource, action and purpose against committed state, default-deny, on every read and command, whichever entrypoint calls it (HTTP, durable execution or another trusted caller). An edge check only admits a session; it never substitutes for the owner's decision.
- Authorization is independent of entitlements and funding: having money or holding a feature never grants access, and access never grants a feature or spending ([financial integrity](financial-integrity.md)). Whether an account holds a product feature is decided by [Entitlements](../../packages/commerce/entitlements/REQUIREMENTS.md) ([access and entitlements](../product/policies/access-and-entitlements.md)).
- Lists, aggregates, nested references and projections are scoped by the owner before data leaves it.
- A resource the actor may not read and one that does not exist give the same answer. Unavailable authority refuses; it never falls back to a weaker check.
- The account's own profile read returns only that account's details; it is not a directory.
- Authorization precedes any cached lookup, and a cache key or cache hit grants nothing.
- A long-lived connection re-proves current read access before every read it triggers and closes when access is revoked. A push channel is not authentication and never carries a command.

### Story membership

- Administer, read and choose are distinct capabilities of a story member. Membership never authorizes choosing or spending on behalf of another member.
- Removing a member's capability ends it at once and fences that member's unfinished execution on the story, serialized with admission and publication. Restoring the capability later never revives the fenced execution.
- Story read access covers the story's committed supporting documents at their exact publications ([what participants see](../product/storyteller/library-and-workbench.md#what-participants-see)).
- Durable work carries the admitted actor, scope and execution fence, never a cookie or a lasting session. Sign-out after admission need not cancel admitted work, but every later sensitive read, effect and publication rechecks current rights. Revocation does not recall what was already lawfully shown.

### Adopted sources

- A story adopts an exact source edition or profile revision only when the actor is authorized on both the source and the story, atomically.
- Continued use of an adopted source within the story needs current authority on the story, not renewed authority on the source.
- An adoption grants nothing on the source: no newer edition, raw access, editing or copying.

### Operator and developer access

- An operator acts only under exact grants held in trusted configuration, each naming actor, action, subject, environment, purpose and expiry; the subject may be every account only for spending. Holding several grants never yields a power none of them grants. Story ownership, sign-up order, email, provider identity and anything the browser sends confer nothing ([authority comes from grants](../product/policies/operator-authority.md#authority-comes-from-grants)).
- Before each disclosure or change, the operator's session and every grant used are rechecked. An expired grant refuses at once.
- Every disclosure is audited before it happens, as [observability and operability](observability-and-operability.md) requires; an operator's change attempt is audited the same way.
- A subject the operator is not granted looks the same as one that does not exist.
- An operator is always themselves; acting for an account never runs under that account's session.
- Developer inspection of a story's execution requires all three, rechecked on every read and every stream batch: membership of the server-side developer allowlist, the story's own opt-in made when it was started, and current read access to the story. It confers no other authority: no spending, starting, retrying, publishing, recovery or cancellation. Where it may exist is in [security boundaries](security-boundaries.md).

## Invariants

- **Nothing but the owner's decision grants access.** A browser value, a prompt, model output, an opaque handle or content hash, a workflow or task identifier, a mount, reference or historical identifier, a cache hit, available money and eligibility never confer access.
- **Stories stay apart.** The input the Storyteller works from for a story contains only that story's own material and the sources it legitimately adopted, never another story's.
- **The Storyteller grants nothing.** Nothing the model writes, proposes or calls grants access to anyone ([role and authority](../product/storyteller/role-and-authority.md#what-the-storyteller-never-decides)).
- **No standing superuser.** No grant, role or combination of them opens everything ([operator authority](../product/policies/operator-authority.md#invariants)).

## Not required

- Invitations, shared stories with several participants, public reading and collaboration on collections or profiles: not built; [participation](../product/story/participation.md) and the open issues own them.
- A production operator role, a recent-authentication step-up for operators, and paired secondary devices: not built.
- A central authorization service or access-control table: each owning package decides its own resources.
