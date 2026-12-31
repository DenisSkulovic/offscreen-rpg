# Storyhand

**Write a story together with an AI writer that doesn't forget.** The Storyteller writes; you steer it, through the options it offers, as the hand of god. Behind that sits a full-stack TypeScript system built so that no story, payment or published passage is ever silently lost, duplicated or contradicted.

[![Code checks](https://github.com/DenisSkulovic/offscreen-rpg/actions/workflows/code.yml/badge.svg)](https://github.com/DenisSkulovic/offscreen-rpg/actions/workflows/code.yml)
[![Documentation checks](https://github.com/DenisSkulovic/offscreen-rpg/actions/workflows/docs.yml/badge.svg)](https://github.com/DenisSkulovic/offscreen-rpg/actions/workflows/docs.yml)
[![Structure gate](https://github.com/DenisSkulovic/offscreen-rpg/actions/workflows/structure.yml/badge.svg)](https://github.com/DenisSkulovic/offscreen-rpg/actions/workflows/structure.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-7.1-3178C6?logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)
![NestJS](https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs)
![Temporal](https://img.shields.io/badge/Temporal-durable_execution-000000?logo=temporal)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Drizzle-4169E1?logo=postgresql&logoColor=white)
![Kubernetes](https://img.shields.io/badge/Kubernetes-Helm_%2B_Kind-326CE5?logo=kubernetes&logoColor=white)

## TL;DR

| | |
| --- | --- |
| **What it is** | A story co-creation product: an LLM Storyteller that keeps a durable body of knowledge about its world, so the story stays true to itself instead of drifting like a chat window ([vision](docs/product/foundations/vision.md)). |
| **What it shows** | A production-shaped system (web, API, durable workers, Postgres, object storage, observability, Kubernetes) and an engineering process in which **requirements are the authority, tests are their executable form and code is the artifact**. |
| **How it was built** | By one engineer directing several AI coding agents (Claude Code, ChatGPT, Cursor) under shared, versioned rules: roles, independent review, evidence and Git discipline ([engineering tour](ENGINEERING.md)). |
| **Where it stands** | The first continuing story is built and tested end to end with a scripted writer. One real passage with a real model is the next check ([status](#status)). |

## At a glance

| Workspaces | Production TypeScript | Test code | Test files | Numbered requirements | Decision records |
| :---: | :---: | :---: | :---: | :---: | :---: |
| **39** | **~69k lines** | **~98k lines** | **480+** | **~1,500** in 52 sets | **16** ADRs |

There is more test code than production code. Every package, app and tool has its own requirement set, and its specification tests name the statements they prove.

## The core idea: requirements drive the code

```mermaid
flowchart LR
    P["Product requirements<br/><i>what the product must do</i>"] --> S["System requirements<br/><i>cross-package guarantees</i>"]
    S --> C["Component requirements<br/><i>one set per package</i>"]
    C --> T["Specification tests<br/><i>written first, seen to fail</i>"]
    T --> I["Implementation<br/><i>simplest code that passes</i>"]
    I --> G{"CI gates<br/>types · lint · tests ·<br/>dependency rules ·<br/>structure · docs"}
    G -->|green| O["Pull request<br/><i>merged by the owner</i>"]
    O --> M[main]
    G -->|red| I
```

**One trace, end to end:** the product promises that [one choice produces one continuation](docs/product/story/options-and-choices.md#invariants), however often it is repeated or retried. Story Play's requirement set states it as [one step per choice](packages/domain/story-play/REQUIREMENTS.md#continuing-a-story), and a [specification test](packages/domain/story-play/test/integration/continuing.integration.ts) fires twenty concurrent mixed choices at one passage against a real PostgreSQL and checks that exactly one is admitted.

## Engineering highlights

| Problem | How the system handles it |
| --- | --- |
| **Paid AI calls must never be lost or doubled** | One unit authorizes all spending: a signed quote and consent before any spend, a whole-task budget held against every limit (to be replaced by admission while a limit is not spent, at most three at once: not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631)), one send per authorization, and unknown charges kept on hold until resolved ([cost control](docs/architecture/concepts/cost-control.md)). |
| **Long AI work must survive crashes** | Temporal runs the work and PostgreSQL decides its outcome: paid activities run once, a recovery pass reconciles every 60 seconds, and payloads are encrypted with AES-256-GCM ([durable execution](docs/architecture/concepts/durable-execution.md)). |
| **Concurrent and retried requests** | Every state-changing command carries a key and records a receipt, so a repeat returns the first result. Money locks are taken in a fixed order, and race tests run against a real PostgreSQL ([transactions and idempotency](docs/architecture/concepts/transactions-and-idempotency.md)). |
| **A story belongs to its owner only** | GitHub OAuth through Better Auth, server-side authorization on every read, operator grants and a written [threat model](docs/architecture/threat-model.md). |
| **Seeing what the system does** | OpenTelemetry traces, logs and metrics, Grafana dashboards and Phoenix traces for agent runs ([telemetry](docs/architecture/concepts/telemetry.md)). |
| **Architecture that stays clean** | Thin apps over 30+ domain, AI, commerce, platform and web packages. dependency-cruiser, Oxlint, Knip and a structure gate enforce the boundaries in CI ([building blocks](docs/architecture/building-blocks.md)). |
| **Directing AI agents without losing control** | A versioned agent harness (21 skills, 35 rules), role separation, independent reviews and exact evidence: PASS, FAIL and NOT RUN are different claims ([AGENTS.md](AGENTS.md), [process model](WORKFLOW.md)). |

## Architecture

```mermaid
flowchart LR
    Browser([Browser])
    Web["Web<br/>Next.js 16 · React 19"]
    API["API<br/>NestJS 12"]
    Worker["Worker<br/>Temporal SDK"]
    PG[(PostgreSQL)]
    Temporal[Temporal]
    S3[(S3 object storage)]
    Redis[(Redis)]
    LLM["OpenRouter<br/>model providers"]
    OTel["OpenTelemetry<br/>Grafana · Phoenix"]
    Browser --> Web & API
    Web --> API
    API --> PG & Temporal & S3
    Worker --> Temporal & PG & S3 & Redis
    Redis --> API
    Worker -->|paid, metered| LLM
    API & Worker -.-> OTel
```

| Layer | Technology |
| --- | --- |
| Web | Next.js 16, React 19, TanStack Query, design system with Storybook and browser screenshot tests |
| API | NestJS 12, Better Auth (GitHub OAuth), Stripe billing |
| Durable work | Temporal workflows and activities, encrypted payload converter |
| AI | Mastra agents, Vercel AI SDK, OpenRouter model routing, fal image generation |
| Data | PostgreSQL with Drizzle ORM and 35 SQL migrations, Redis, S3-compatible storage |
| Operations | Docker Compose for development; Kubernetes with Helm (11 charts) on Kind for release; OpenTelemetry, Grafana, Phoenix |
| Tooling | pnpm workspaces, Turborepo, Vitest, dependency-cruiser, Knip, GitHub Actions |

Why each was chosen: [decision records](docs/decisions/README.md). How the parts fit together: [architecture](docs/architecture/README.md).

## Status

| Demonstrated | Not yet demonstrated |
| --- | --- |
| `main` green on every CI check, browser journeys of the whole application included | One real passage by a real model, real GitHub sign-in and payments in Stripe's test mode ([issue](https://github.com/DenisSkulovic/offscreen-rpg/issues/161)). CI never calls a paid provider |
| A signed-in participant begins a story, chooses, and returns to the same history, with the scripted writer | The whole system on Kubernetes: so far only parts of it ran there ([issue](https://github.com/DenisSkulovic/offscreen-rpg/issues/176)) |
| A requirement set with specification tests for every unit; what the code does not meet yet is marked `(not built)` there | Several participants in one story ([issue](https://github.com/DenisSkulovic/offscreen-rpg/issues/181)) |
| Illustrations of a passage: funded, durable, privately stored, with the scripted image generator | Real illustrations ([issue](https://github.com/DenisSkulovic/offscreen-rpg/issues/172)) |

**What comes next** is in the [milestones](https://github.com/DenisSkulovic/offscreen-rpg/milestones); everything else that is open is in the [issues](https://github.com/DenisSkulovic/offscreen-rpg/issues).

## Explore

| If you want to… | Start with |
| --- | --- |
| See how the engineering works | [Engineering tour](ENGINEERING.md), then follow the trace above |
| Understand the product | [Product specification](docs/product/README.md) |
| Review the architecture | [Architecture](docs/architecture/README.md) and [system requirements](docs/system/README.md) |
| See how AI agents are directed | [AGENTS.md](AGENTS.md), [process model](WORKFLOW.md), [harness](.agents/HARNESS.md) |
| Run it | [Run Storyhand locally](docs/guides/fresh-clone-bootstrap.md) (Windows with WSL2) and [check and test a change](docs/guides/testing.md) |
| Find any document | [Documentation index](docs/README.md) and [repository structure](REPOSITORY-STRUCTURE.md) |

`pnpm check` builds, typechecks, lints and tests the monorepo; `pnpm docs:check` tests the documentation; `pnpm check:structure` runs the structure gate.

The repository is named `offscreen-rpg` for historical reasons. _No project license has been selected yet._
