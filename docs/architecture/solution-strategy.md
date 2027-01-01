# Solution strategy

**Type:** solution strategy view. **Concern:** which principles and fundamental choices shape every part of Storyhand? This page owns the architecture principles; every other document links them. How agents enforce them in plans, code and reviews is in [architecture boundaries](../../.agents/rules/architecture-boundaries.md).

## Principles

Each principle names its automated check. "Review only" means no tool catches a violation, and the review checklist in [architecture boundaries](../../.agents/rules/architecture-boundaries.md#checklist-for-tech-leads-developers-and-reviewers) does.

### P1. Applications are composition roots

An application runs, routes, hosts and assembles; packages hold what the product does. Business rules, SQL, workflows, activities, provider calls, prompts, billing and authorization decisions live in packages, never in `apps/*`.

- **Web** mounts screens from `web` packages in its routes and owns routing, rendering policy, access boundaries and configuration.
- **API** controllers authorize, parse, delegate to a package and map the result to HTTP.
- **Worker** is a generic host that knows how to perform work and not what the work is: any set of roles in one process, selected by validated configuration from compiled compositions, with bounded intake and ordered shutdown. Workflows, activities and their business meaning live in packages.

**Check:** `pnpm lint:deps` (`domain-no-nestjs` keeps framework code out of domain packages; `web-app-no-backend` keeps `apps/web` to server packages' `./schemas`); placing logic in an app is review only.

### P2. Dependencies point one way

`apps → packages`, never the reverse; runtime code never imports a tool; there are no package cycles. Within packages, families are navigation, not permissions: a new edge needs a reason.

**Check:** `pnpm lint:deps` (`no-import-app`, `no-import-tool`, `no-cycle`, `no-cross-package-relative`), `import-x/no-extraneous-dependencies` in `pnpm lint` for declared dependencies, and Turborepo rejects workspace dependency cycles.

### P3. The browser side is separate

Browser code lives in the `web` family: `apps/web → <capability>-web → design-system`, plus the browser-safe `./schemas` entry of a server package. A `web` package never imports a server entry, a database driver, a secret, a workflow or an activity, and capability `web` packages do not import each other; composition across capabilities happens in the route. The browser reaches the backend only over HTTP, with request and response schemas defined once in the server package's `./schemas`.

**Check:** `pnpm lint:deps` (`browser-no-server`, `schemas-pure`, `web-peer-isolation`, `web-http-leaf`, `design-system-leaf`, `sql-free`) and, for `'use client'` modules, `offscreen-web/no-client-server-reach` in `pnpm lint`.

### P4. One owner for each kind of state

Each kind of data has one owning package, which alone declares its tables, writes them and opens the transactions that change them ([information](information.md)). Others use the owner's public operations, including its transaction-scoped operations when they must commit together. Each responsibility has one home: two clients for one resource, two schemas for one payload or two implementations of one rule are defects.

**Check:** `@offscreen/db` declares no workspace runtime dependency, so `import-x/no-extraneous-dependencies` in `pnpm lint` keeps it free of domain tables, and its `exports` expose only `.` and `./migrate`; ownership of tables and rules is review only.

### P5. Public surfaces are deliberate

A package exposes a curated entry through its `package.json` `exports`. Deep imports into another package's source, path aliases around `exports` and relative cross-package paths are not used. Sensitive entries, such as Usage's composition and administration, are importable only by their named consumers.

**Check:** `pnpm lint:deps` (`no-cross-package-relative`, `testing-subpath-test-only`, `usage-composition-importers`, `usage-administration-importers`) and package resolution through `exports`.

### P6. Guarantees live with their owner

Authorization, idempotency, transactions, spending limits, isolation between accounts and recovery are enforced by the package that owns the resource, inside its own operations ([identity and authorization](concepts/identity-and-authorization.md), [transactions and idempotency](concepts/transactions-and-idempotency.md)). A thin application never means a skipped guarantee.

**Check:** review only.

### P7. Durable work is admitted before it runs

Work that outlives a request is first committed as a record by its owning package, then executed by a durable workflow that checks it is the exact execution bound to that record. Domain services stay callable without the workflow engine; workflows coordinate, activities adapt ([durable execution](concepts/durable-execution.md)).

**Check:** `workflow-deterministic` in `pnpm lint:deps`, with the Temporal bundler and replay tests as the authority on determinism; the admission-first order is review only.

### P8. The model proposes; the system decides

Model output is a proposal. What becomes part of a story, what is spent and who may act are decided by the owning packages against committed state, never by the model alone ([continuing a story](runtime/continuing-a-story.md)).

**Check:** review only.

### P9. Background work gets the mechanism of its kind

Work outside a request is classified before it is built, and its durable record stays in PostgreSQL whichever mechanism runs it:

- **Periodic work of one bounded step,** safe to repeat, whose missed run the next one makes good: a Kubernetes CronJob that runs a command of the owning package, or of the Worker where the work needs the Worker's settings.
- **Many independent short jobs, or one event with several consumers:** RabbitMQ, consumed by a Worker role. Stripe's events are the first: the API stores each one, answers, and sends its id; the Worker processes it, with Billing's repair as the safety net for a lost message.
- **Several steps whose progress has to survive a crash:** a Temporal workflow ([durable execution](concepts/durable-execution.md)). A periodic pass over Temporal's own executions belongs to it; deleting discarded pictures and correcting estimated costs are periodic work of one step, each a CronJob.

**Check:** review only.

## Fundamental choices

| Choice | Where it applies | Decision record |
| --- | --- | --- |
| A TypeScript monorepo on pnpm workspaces and Turborepo | Every unit | [0003](../decisions/0003-typescript-monorepo.md) |
| Next.js and React for the web application | Web, `web` packages | [0005](../decisions/0005-next-react-web.md) |
| NestJS on Express for the HTTP API | API | [0006](../decisions/0006-nestjs-api.md) |
| PostgreSQL as the one authoritative store, through Drizzle | Every package with state | [0007](../decisions/0007-postgresql-drizzle.md) |
| Temporal for durable execution | Worker, story-play, API | [0008](../decisions/0008-temporal-durable-execution.md) |
| Execution histories and stored payloads of an erased story lapse, and are not deleted with it | Temporal, object storage, Worker | [0016](../decisions/0016-histories-lapse.md) |
| A CronJob, RabbitMQ or Temporal for background work, by its kind | Release, Worker, every package with background work | [0015](../decisions/0015-background-work-mechanisms.md) |
| Better Auth with GitHub sign-in and database sessions | authn, API | [0011](../decisions/0011-better-auth-github.md) |
| An agent loop on the AI SDK with Mastra workspace tools, reaching models through OpenRouter | agents, models, story-play | [0012](../decisions/0012-mastra-ai-sdk-openrouter.md) |
| A modular monolith of packages run as separate Web, API and Worker processes, not services per capability | Every unit | [0004](../decisions/0004-modular-monolith.md) |
| One Worker process runs any set of roles, chosen by its settings | Worker, release, development | [0017](../decisions/0017-worker-runs-any-roles.md) |
| Redis publish and subscribe for progress hints | API, Worker, story-play | [0009](../decisions/0009-redis-progress-hints.md) |
| S3-compatible object storage for large immutable bytes | temporal-payloads, image-jobs, API, Worker | [0010](../decisions/0010-s3-object-storage.md) |
| OpenTelemetry for logs, traces and metrics | observability, every application | [0013](../decisions/0013-opentelemetry.md) |
| The full text of evaluation runs is kept in the development Phoenix, and no other text | Phoenix, evaluation runs | [0018](../decisions/0018-evaluation-text-in-phoenix.md) |
| Kubernetes on any conforming cluster (Kind locally) with CloudNativePG, the Gateway API and Helm charts under one Helmfile, for release | Release | [0014](../decisions/0014-kubernetes-deployment.md) |
