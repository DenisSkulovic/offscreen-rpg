# Retrospective architecture decision records | design proposal

**Standing:** drafted 2026-12-10 for the owner's batch acceptance. The owner decided to record the fundamental choices that shape Storyhand as decision records, retrospectively, from what the repository records about them.

## Why

The [solution strategy](../../../docs/architecture/solution-strategy.md#fundamental-choices) names twelve fundamental choices. Eleven have no decision record, and the two existing records (0001, 0002) predate the [decision records rule](../../../.agents/rules/decision-records.md). Until records exist, nobody can check why a choice was made or when to revisit it ([risks and debt](../../../docs/architecture/risks-and-debt.md)).

## The drafts

Links inside the drafts are written as they resolve from `docs/decisions/`, so the link check reports them until they move there.

| Draft                                             | Decision                                                                    | Supersedes |
| ------------------------------------------------- | --------------------------------------------------------------------------- | ---------- |
| [0003](drafts/0003-typescript-monorepo.md)        | A TypeScript monorepo on pnpm workspaces and Turborepo                      |            |
| [0004](drafts/0004-modular-monolith.md)           | A modular monolith with separate Web, API and Worker processes              | 0001       |
| [0005](drafts/0005-next-react-web.md)             | Next.js and React for the web application                                   | 0002       |
| [0006](drafts/0006-nestjs-api.md)                 | NestJS on Express for the HTTP API                                          |            |
| [0007](drafts/0007-postgresql-drizzle.md)         | PostgreSQL through Drizzle as the one authoritative store                   |            |
| [0008](drafts/0008-temporal-durable-execution.md) | Temporal for durable execution                                              |            |
| [0009](drafts/0009-redis-progress-hints.md)       | Redis publish and subscribe for progress hints                              |            |
| [0010](drafts/0010-s3-object-storage.md)          | S3-compatible object storage for large immutable bytes                      |            |
| [0011](drafts/0011-better-auth-github.md)         | Better Auth with GitHub sign-in and database sessions                       |            |
| [0012](drafts/0012-mastra-ai-sdk-openrouter.md)   | An agent loop on the AI SDK with Mastra workspace tools, through OpenRouter |            |
| [0013](drafts/0013-opentelemetry.md)              | OpenTelemetry for logs, traces and metrics                                  |            |
| [0014](drafts/0014-kubernetes-deployment.md)      | Kubernetes with CloudNativePG, the Gateway API and Helm                     |            |

## On acceptance

In one change: move the accepted drafts to `docs/decisions/` with the acceptance date, set the status of 0001 and 0002 to "Superseded by", list every record in the decisions router, link each record from the solution strategy's fundamental choices, remove the risk entry, and archive this item. A draft the owner rejects is deleted, and its choice stays a risk.
