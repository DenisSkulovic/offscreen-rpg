# Building blocks

**Type:** building blocks view (C4 levels 2 and 3). **Concern:** what are the parts of Storyhand, and what does each own? Inside a unit, the services and files of its requirement set and the code take over.

## Applications and services

```mermaid
---
title: Storyhand containers (C4 level 2)
---
flowchart LR
    Browser([Participant or operator browser])
    Web[Web<br/>Next.js]
    API[API<br/>NestJS]
    Worker[Worker<br/>Node, Temporal SDK]
    PG[(PostgreSQL)]
    Temporal[Temporal]
    Objects[(Object storage<br/>S3-compatible)]
    Redis[(Redis)]
    Browser -->|pages, forms| Web
    Browser -->|JSON over HTTPS| API
    Web -->|server-side session lookup| API
    API -->|SQL| PG
    API -->|start and query workflows| Temporal
    API -->|read and write objects| Objects
    Redis -->|progress hints| API
    Worker -->|poll tasks| Temporal
    Worker -->|SQL| PG
    Worker -->|large payloads| Objects
    Worker -->|progress hints, previews| Redis
```

Telemetry export from every application, and calls to external systems, are in [context](context.md).

| Element                               | Type                   | Technology                        | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------- | ---------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Web](../../apps/web/README.md)       | Application            | Next.js, React                    | Serves the participant and operator interfaces. Composes the `web` package family; holds no business rules and no data access beyond the API.                                                                                                                                                                                                                                                                   |
| [API](../../apps/api/README.md)       | Application            | NestJS on Express                 | The HTTP boundary: routing, authentication guards, request validation, response mapping and the runtime composition of the story packages. Business rules, SQL and workflows live in packages.                                                                                                                                                                                                                  |
| [Worker](../../apps/worker/README.md) | Application            | Node, Temporal Worker             | Generic background host, one role per process. Its one compiled role runs Story Play workflows and activities (writing passages with the Storyteller) and the image job of Image Jobs.                                                                                                                                                                                                                                                           |
| PostgreSQL                            | Datastore              | PostgreSQL 18                     | The authoritative store for accounts, stories, documents, profiles, spending and administration. Each package owns its own tables ([information](information.md)).                                                                                                                                                                                                                                              |
| Temporal                              | Infrastructure service | Temporal                          | Durable execution of story writing: workflow history, timers and retries for the Worker.                                                                                                                                                                                                                                                                                                                        |
| Object storage                        | Datastore              | S3-compatible (SeaweedFS locally) | Large immutable bytes: Temporal payloads too large for workflow history, and the images of image jobs.                                                                                                                                                                                                                                                                                                                                |
| Redis                                 | Datastore              | Redis                             | Publish and subscribe between the Worker and the API: content-free hints that a story changed, which the API passes to an open browser, and, for development inspection only, live writing previews on a separate Redis user. It also holds the API's shared rate-limit counts. Never authoritative: a missed hint is recovered by the next read, and without Redis each API process enforces its limits alone. |

## Package families

Every package lives at `packages/<family>/<leaf>/` with a unique `@offscreen/<name>` identity. Families are navigation, not dependency permissions;[the dependency rules are in solution strategy](solution-strategy.md).

| Family       | Holds                                                                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `domain`     | Product capabilities: stories, story play, the Storyteller's profiles, starter content, administration                                                      |
| `platform`   | Product-agnostic capabilities with their own state: authentication, document collections                                                                    |
| `ai`         | Agent execution and guarded model inference                                                                                                                 |
| `commerce`   | Spending custody and account features                                                                                                                       |
| `foundation` | Technical building blocks with no product meaning: database, cache, object storage, observability, text versioning, Temporal payloads, shared configuration |
| `web`        | Browser-side feature packages, the design system and the HTTP transport. Six of them have no README yet ([risks and debt](risks-and-debt.md)).              |

## Server-side packages

```mermaid
---
title: Server-side package dependencies (C4 level 3)
---
flowchart TB
    subgraph domain
        StoryPlay[story-play]
        Stories[stories]
        Storyteller[storyteller]
        Content[content-packages]
        Library[library]
        Admin[admin]
    end
    subgraph platform
        Collections[document-collections]
        Authn[authn]
    end
    subgraph ai
        Agents[agents]
        Models[models]
    end
    subgraph commerce
        Usage[usage]
    end
    StoryPlay --> Stories & Storyteller & Content & Library & Collections & Agents & Models & Usage
    Library --> Collections & Agents
    Stories --> Storyteller & Collections
    Content --> Stories
    Admin --> Authn & Usage
```

Arrows point from a package to the packages it depends on. Dependencies on `foundation` packages are omitted for readability; they are listed in the table.

| Element                                                                        | Type               | Technology                                      | Responsibility                                                                                                                                                                                  |
| ------------------------------------------------------------------------------ | ------------------ | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [image-jobs](../../packages/ai/image-jobs/README.md) | AI package | TypeScript, Drizzle, Temporal | One paid image job from its record to its stored or deleted picture, with the Workflow that runs it. Depends on db, images, object-storage and usage. |
| [story-play](../../packages/domain/story-play/README.md)                       | Domain package     | TypeScript, Drizzle, Temporal workflows, Mastra | Starting and continuing a story: commands and consent, the Storyteller's writing execution, private working changes, publication of passages and story history. Depends on db, text-versioning. |
| [stories](../../packages/domain/stories/README.md)                             | Domain package     | TypeScript, Drizzle                             | A story's identity, ownership and configuration, and its Library collection. Depends on db.                                                                                                     |
| [storyteller](../../packages/domain/storyteller/README.md)                     | Domain package     | TypeScript, Drizzle, Mastra                     | Storyteller profiles and the writing skills they pin: revisions, sharing, built-in publication. Depends on db.                                                                                  |
| [library](../../packages/domain/library/README.md)                             | Domain package     | TypeScript                                      | Reads a Library as it stood at an edition, checks and saves changes to it, and gives the Storyteller its tools for it. Stores nothing. Depends on db.                                                                           |
| [content-packages](../../packages/domain/content-packages/README.md)           | Domain package     | TypeScript                                      | Turns the reviewed starter release (prompt templates) into validated values. Stores nothing.                                                                                                    |
| [admin](../../packages/domain/admin/README.md)                                 | Domain package     | TypeScript, Drizzle                             | Operator administration: which operator may see or change which account, with its audit. Depends on db.                                                                                         |
| [document-collections](../../packages/platform/document-collections/README.md) | Platform package   | TypeScript, Drizzle                             | Versioned document collections: stable identities, immutable versions and editions, collaboration, search and exact reads. Knows nothing of stories. Depends on db, text-versioning.            |
| [authn](../../packages/platform/authn/README.md)                               | Platform package   | Better Auth, Drizzle                            | Sign-in through GitHub and database-backed cookie sessions.                                                                                                                                     |
| [agents](../../packages/ai/agents/README.md)                                   | AI package         | Mastra                                          | Generic bounded agent execution: turns, tools, budgets. Knows nothing of stories.                                                                                                               |
| [models](../../packages/ai/models/README.md)                                   | AI package         | AI SDK, OpenRouter provider                     | Guarded model inference through OpenRouter.                                                                                                                                                     |
| [usage](../../packages/commerce/usage/README.md)                               | Commerce package   | TypeScript, Drizzle                             | The sole authority over provider expense: envelopes, reservations, one-use send permits, settlement and correction. Depends on db.                                                              |
| [entitlements](../../packages/commerce/entitlements/README.md)                 | Commerce package   | TypeScript                                      | Which product features an account holds. No unit asks it today.                                                                                                                                 |
| [db](../../packages/foundation/db/README.md)                                   | Foundation package | node-postgres, Drizzle                          | The connection pool, the Drizzle client and the migration runner. Declares no domain tables.                                                                                                    |
| [text-versioning](../../packages/foundation/text-versioning/README.md)         | Foundation package | TypeScript, zstd, Drizzle                       | Versioned text: a storage-free codec with full and delta encoding, and the PostgreSQL store of scoped, immutable, erasable texts that Document Collections and Story Play share.                |
| [object-storage](../../packages/foundation/object-storage/README.md)           | Foundation package | AWS SDK S3 client                               | Byte transport to a private bucket: bounded reads, write-once puts, deletes.                                                                                                                             |
| [temporal-payloads](../../packages/foundation/temporal-payloads/README.md)     | Foundation package | Temporal SDK                                    | The one Temporal data converter shared by every client and worker. Depends on object-storage.                                                                                                   |
| [cache](../../packages/foundation/cache/README.md)                             | Foundation package | Redis client                                    | A safely configured Redis client and subscriber with validated configuration and per-command deadlines.                                                                                         |
| [observability](../../packages/foundation/observability/README.md)             | Foundation package | Pino, OpenTelemetry                             | Logging, tracing and metrics for every Node process.                                                                                                                                            |
| [config](../../packages/foundation/config/README.md)                           | Foundation package | TypeScript                                      | Shared compiler configuration.                                                                                                                                                                  |

## Web packages

```mermaid
---
title: Web package dependencies (C4 level 3)
---
flowchart TB
    WebApp[apps/web]
    StoriesWeb[stories-web]
    PlayWeb[story-play-web]
    WorkbenchWeb[story-workbench-web]
    LibraryWeb[library-web]
    AdminWeb[admin-web]
    AuthnWeb[authn-web]
    DS[design-system]
    Viewer[document-viewer]
    Http[web-http]
    WebApp --> StoriesWeb & PlayWeb & WorkbenchWeb & LibraryWeb & AdminWeb & AuthnWeb
    StoriesWeb & PlayWeb & WorkbenchWeb & LibraryWeb & AdminWeb --> Http
    StoriesWeb & PlayWeb & WorkbenchWeb & LibraryWeb & AdminWeb & AuthnWeb --> DS
    LibraryWeb --> Viewer
```

Feature packages also import browser-safe schemas from their server-side counterpart (for example story-play-web from story-play); those edges are omitted.

| Element                                                             | Type        | Technology                | Responsibility                                                             |
| ------------------------------------------------------------------- | ----------- | ------------------------- | -------------------------------------------------------------------------- |
| [stories-web](../../packages/web/stories/README.md)                 | Web package | React, TanStack Query     | The stories home, story creation and start progress                        |
| [story-play-web](../../packages/web/story-play/README.md)           | Web package | React, TanStack Query     | The current passage and its options, the journal and a single past passage |
| [story-workbench-web](../../packages/web/story-workbench/README.md) | Web package | React, TanStack Query     | The Storyteller's workspace for a story, as a screen or embedded           |
| [library-web](../../packages/web/library/README.md)                 | Web package | React, TanStack Query     | The story archive: a story's Library documents                             |
| [admin-web](../../packages/web/admin/README.md)                     | Web package | React, TanStack Query     | Operator screens: accounts, spending and the allowance form                |
| [authn-web](../../packages/web/authn/README.md)                     | Web package | React, Better Auth client | Sign-in and account screens, and the owner scope of a page                 |
| [design-system](../../packages/web/design-system/README.md)         | Web package | React, Base UI, Tailwind  | Shared UI primitives, theme and visual language                            |
| [document-viewer](../../packages/web/document-viewer/README.md)     | Web package | React, react-markdown     | Read-only rendering of a Markdown document with sanitized links            |
| [web-http](../../packages/web/http/README.md)                       | Web package | Fetch                     | Shared HTTP transport for web features                                     |

## Tools

| Element                                                          | Type | Technology       | Responsibility                                                           |
| ---------------------------------------------------------------- | ---- | ---------------- | ------------------------------------------------------------------------ |
| [db-migrations](../../tools/db-migrations/README.md)             | Tool | Drizzle Kit      | Keeps the history of migrations and generates it from the tables                         |
| [storyteller-publish](../../tools/storyteller-publish/README.md) | Tool | Node CLI         | Validates and publishes built-in Storyteller profiles and writing skills |
