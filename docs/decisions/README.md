# Decision records

A decision record (ADR) captures one consequential architecture or product choice made among real alternatives: its context, the options considered, the decision, its consequences and when to revisit it. Records are immutable once accepted; a changed decision is a new record that supersedes the old one. The binding result of a decision lives in its requirement set and the architecture description, not here. When a record is required, its exact format, statuses and audit are the [decision records rule](../../.agents/rules/decision-records.md).

| Record | Title | Status | Scope |
| --- | --- | --- | --- |
| [0001](0001-modular-engine.md) | A modular engine, not an LLM-led chat | Superseded by [0004](0004-modular-monolith.md) | Architecture |
| [0002](0002-react-next-client.md) | React, Next.js and TanStack Query for the client | Superseded by [0005](0005-next-react-web.md) | Architecture |
| [0003](0003-typescript-monorepo.md) | Keep all of Storyhand in one TypeScript monorepo on pnpm workspaces and Turborepo | Accepted | Architecture |
| [0004](0004-modular-monolith.md) | Build a modular monolith run as separate Web, API and Worker processes, not a service per capability | Accepted | Architecture |
| [0005](0005-next-react-web.md) | Use Next.js App Router and React for the web application | Accepted | Architecture |
| [0006](0006-nestjs-api.md) | Build the HTTP API with NestJS on Express | Accepted | Architecture |
| [0007](0007-postgresql-drizzle.md) | PostgreSQL is the one authoritative store, reached through Drizzle and node-postgres, and each package owns its tables | Accepted | Architecture |
| [0008](0008-temporal-durable-execution.md) | Temporal runs story writing as durable workflows | Accepted | Architecture |
| [0009](0009-redis-progress-hints.md) | Redis publish and subscribe carries progress hints and development previews from the Worker to the API | Accepted | Architecture |
| [0010](0010-s3-object-storage.md) | S3-compatible object storage holds large immutable bytes, with SeaweedFS locally | Accepted | Architecture |
| [0011](0011-better-auth-github.md) | Better Auth with GitHub sign-in and database-backed cookie sessions | Accepted | Architecture |
| [0012](0012-mastra-ai-sdk-openrouter.md) | Agents run on the Vercel AI SDK with Mastra workspace tools, reaching models through OpenRouter | Accepted | Architecture |
| [0013](0013-opentelemetry.md) | OpenTelemetry and Pino for logs, traces and metrics, with agent traces sent separately to Phoenix | Accepted | Architecture |
| [0014](0014-kubernetes-deployment.md) | Release is one Kubernetes definition for any conforming cluster: upstream Helm charts under one Helmfile, rehearsed on Kind | Accepted | Architecture |
| [0015](0015-background-work-mechanisms.md) | Background work runs on a CronJob, RabbitMQ or Temporal, chosen by the kind of work | Accepted | Architecture |
| [0016](0016-histories-lapse.md) | Execution histories and stored payloads of an erased story lapse, and are not deleted with it | Accepted | Architecture |
| [0017](0017-worker-runs-any-roles.md) | One Worker process runs any set of roles, chosen by its settings | Accepted | Architecture |
| [0018](0018-evaluation-text-in-phoenix.md) | Keep the full text of evaluation runs, and of nothing else, in the development Phoenix | Accepted | Architecture |
