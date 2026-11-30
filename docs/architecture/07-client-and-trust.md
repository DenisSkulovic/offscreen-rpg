# 7. The browser, session and trust perimeter

**Reading boundary (2026-11-30):** the selected [Next E1](../technical/client/architecture.md) and [private API E1](../technical/platform/http-api-and-client-contracts.md#private-developer-api-foundation-e1) foundations are not an authenticated product edge or a new public game-command path. The earlier browser/session/cache diagrams explain selected invariants and dated legacy source. They do not establish new host realization, staff authorization or end-to-end browser qualification.

**Storyteller evolution client boundary:** the browser submits one durable Play/Story Prompt launch or a scene-specific fork command and renders server truth. It does not own generation authority, fictional time, Library roots or fork completion. Reload/GET must recover the same operation.

**Reader question:** when does a player actually see a committed scene, and which actors can access private data? **Baseline:** 584b594, with the sections below marked SELECTED, TARGET or source-observed. A cached or optimistic client value is a projection that a GET can replace; an accepted 202 is never the committed scene; and a private story is reachable only through the owner-scoped Nest API. Canonical [client state/server boundary](../technical/client/state-and-server-boundary.md), [authentication](../technical/platform/identities-and-access.md), [platform trust](../technical/platform/security-and-trust-boundaries.md).

## Query cache is a projection, never another story authority

```mermaid
sequenceDiagram
    autonumber
    actor Player
    participant Next as Next server
    participant API as Authenticated Nest
    participant PG as PostgreSQL
    participant Query as Browser TanStack Query
    Player->>Next: Open a private story URL with session
    Next->>API: Request-bound fetch with same viewer cookie
    API->>PG: Read owner-scoped committed snapshot
    PG-->>API: Passage, revision and authorized projection
    API-->>Next: Validated DTO
    Next-->>Player: SSR scene HTML plus hydration state
    Player->>Query: Hydrate viewer and story query key
    Player->>API: Submit one frozen command ID
    API-->>Player: Accepted/pending, not committed scene
    PG-->>API: Later committed-view notification
    API-->>Query: SSE hint with story ID and view version
    Query->>API: GET owner-scoped story snapshot
    API-->>Query: Canonical new scene
    Query-->>Player: Render new committed scene
```

The client contract selects **request-scoped** server QueryClient and **one memory-only viewer-scoped** browser QueryClient, no duplicate story state in Zustand/useState. Only GET provides story truth. The SSE event contains a small invalidation hint, **not** private narrative. A dropped event recovers via GET or bounded pending polling; it never triggers a new POST. Browser code must not import Node-only token/origin configuration.

## Status handling makes retries safe

```mermaid
flowchart TD
    Intent[Freeze command ID, endpoint, body and viewer] --> POST[Send one mutation]
    POST --> Status{HTTP result}
    Status -->|2xx accepted, maybe 202| Pending[Show pending and GET receipt or snapshot]
    Status -->|409 conflict| Refresh[GET latest authoritative snapshot and preserve editable intent]
    Status -->|401| Login[Reauthenticate, do not auto-POST]
    Status -->|403 or 404| Stop[No access or not found]
    Status -->|timeout or 5xx| Ambiguous[Unknown admission outcome]
    Ambiguous --> Reconcile[GET snapshot or receipt first]
    Reconcile -->|same op already accepted| Pending
    Reconcile -->|explicit user recovery allowed| Same[Resend identical frozen envelope]
    Pending --> SSE[SSE hint or scheduled GET]
    SSE --> GET[GET current committed scene]
    GET --> Render[Monotonic viewVersion update]
```

**SELECTED client behavior; code coverage varies.** The contract says mutations have **zero automatic retries**. Recovery of a frozen operation is an explicit, bounded action after checking authoritative state, not a useEffect that repeats irreversible game commands on reconnect. A 409 is not permission to rewrite the request with a new ID and hope.

## Cross-service trust boundary

```mermaid
flowchart LR
    Browser[Browser with Better Auth cookie] -->|public HTTP| API[Nest API]
    API -->|owner scoped token| GA[Private Game Authority]
    Control[Temporal control identity] -->|publish saved result only| GA
    Executor[Storyteller executor identity] -->|task, claim, save only| GA
    Executor -->|bounded versioned read| S3[(Documents)]
    GA --> PG[(Story database)]
    GA --> S3
    Executor -.->|forbidden general SQL writer| PG
    Browser -.->|forbidden direct private API| GA
    Browser -.->|forbidden raw object access| S3
```

**TARGET with gaps.** The private GA server exposes role-scoped Storyteller executor credentials for task GET, claim, save, and read-saved only. **STORY02 (`ec73a535`, 2026-11-20):** provider-free tests prove missing or wrong story token → **401** and task routes stay unreachable from a browser-shaped caller; two executor HTTP clients against one GA process on disposable PostgreSQL share one attempt id (see [Remote task custody](../technical/storyteller/generation-and-publication.md#remote-task-custody)). **Still unproven:** separate Pods, distinct GA replicas, or PostgreSQL writer isolation for the executor identity. Control versus executor negative matrix on a real cluster is not closure. No user browser request should go directly to GA, PostgreSQL, S3 internals, Temporal or the model provider.

## View isolation between players and story branches

```mermaid
flowchart TD
    Req[Request story B] --> Session{Session valid?}
    Session -->|no| Unauthorized[401 before operation]
    Session -->|yes| Owner{Story belongs to viewer?}
    Owner -->|no| Hidden[404 without leaking B]
    Owner -->|yes| Key[Query key includes viewer and story identity]
    Key --> Revision{Incoming viewVersion newer?}
    Revision -->|no| Ignore[Ignore stale SSE or response]
    Revision -->|yes| Display[Replace authorized projection]
    Display --> Logout[Logout clears private memory cache]
```

This is a compact view of the selected security/client contract, not a standalone audit of browser cache, OAuth configuration, cookie flags or revocation race timing. The client boundary explicitly forbids cross-viewer cached payloads and late hydration from overwriting newer data. The current Nest story hub (apps/api/src/modules/stories/story-update-hub.ts) listens to PostgreSQL notifications, emits small story-update hints and reconnects on LISTEN failure; it is not a Rabbit consumer.

## What to test, not merely trust

- Real same-origin Next rewrite and SSR must hit **the same Nest service** while the browser cookie remains scoped to the forwarded origin. Backend API_INTERNAL_ORIGIN and API_PROXY_ORIGIN are different knobs.
- Owner A can open A's scene; owner B receives the same not-found behavior as a nonexistent story. A browser's stale A query must not render in B's session or after logout.
- A POST that times out and later succeeds must not be replayed by SSE reconnect or hydration. One admitted mechanical outcome and one passage.
- Out-of-order event versions and late GET results cannot roll back the visible committed scene.
- Executor credential cannot call GA publish/start or query raw SQL; control credential cannot act as a browser owner. Token and task-route negatives are proved in-process (**STORY02**); publish/start/SQL denial and multi-Pod separation are **not** proved in kind.
