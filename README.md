# Offscreen RPG

A medium for playing and collaboratively developing persistent stories, and the engineering system that makes it possible. A story may be an individual RPG, an ensemble, a saga or another form of interactive fiction; it is not defined by one permanent player character. In the first playable slice, the player reads a scene, chooses an intention and returns to a world that remembers what was actually admitted. Rules and precise time are optional; durable history and honest authority are not. See the [product vision](docs/product/foundations/vision.md).

The Storyteller investigates and writes. Game Authority decides what becomes true. The development system applies a similar distinction: product and technical contracts own intent; code and evidence show realization.

**Where the project stands:** a local engineering platform with bounded native foundations and an exploratory game application, not a hosted or production-ready RPG. The [First Playable Campaign](work/undertakings/open/first-playable-campaign/OVERVIEW.md) brings those foundations toward an authenticated, continuing narrative-only campaign. It is a target, not a delivered game.

| Start here | What you will learn |
| --- | --- |
| [The game](docs/product/README.md) | Player experience, world rules and the Storyteller |
| [Architecture Atlas](docs/architecture/README.md) | Intended system, existing foundations and legacy source |
| [Current status](STATUS.md) | What is selected, exists and has been proved |
| [Engineering tour](ENGINEERING.md) | How the repository turns decisions into maintainable software |
| [Documentation](docs/README.md) | Exact owners, source maps and evidence |

## Local setup

Start with the [fresh-clone bootstrap runbook](docs/runbooks/fresh-clone-bootstrap.md) for incremental host, cluster and platform preparation. Windows + WSL2 is the initial supported host path; native Linux and macOS setup are not implemented.

## Two systems, developed together

| The storytelling platform | The engineering ecosystem |
| --- | --- |
| Persistent stories, characters and worlds | Product and technical documentation as explicit design authority |
| Optional deterministic rules, state and time when a story enables them | Undertaking → Design → Change → small implementation tasks → proof |
| AI Storyteller proposing narrative continuations | A planner prepares source-grounded work; an implementation agent executes bounded tasks. ChatGPT, Claude Code and Cursor are clients, not roles |
| Durable Library, branch/fork and source identity | A navigable wiki with retrieval, link/claim-health checks and lifecycle rules |
| Controlled publication, retries and provider costs | Reproducible evidence, negative tests, cost-aware agent orchestration |
| Browser, API, workers and data services | Isolated Change worktrees, parallel workstreams and controlled integration |

These are not two unrelated demos: **the RPG provides the hard, stateful engineering problems; the engineering system provides the repeatable method for solving them.** Each exposes weaknesses in the other.

## The engineering ecosystem

The repository treats its development process as **inspectable software engineering**, not a collection of chat prompts. It aims to keep architectural intent, current implementation, work authorization and test evidence distinguishable.

```mermaid
flowchart LR
    A["Product intent\ndocs/product"] --> B["Technical contracts\ndocs/technical"]
    B --> C["Planner\nDesigns + bounded Changes"]
    C --> D["Implementation agent\nindependent worktrees"]
    D --> E["Source + focused tests\nnegative cases"]
    E --> F["Evidence + reconciliation\nstatus, wiki, lifecycle"]
    F -. "New findings" .-> A
```

The current method emphasizes:

- **Documentation before new contracts:** Selected product behavior and architectural guarantees are established in the owning wiki before implementation is commissioned. Code and tests show *realization*, not product authority.
- **Explicit work lifecycles:** Undertakings coordinate multi-Change efforts; Designs resolve questions; Changes own lasting code or substantive documentation outcomes; standalone Tasks record independent actions; temporary packets retire after their results are promoted.
- **Planner-first, executor-cheap:** The planner inspects source, interfaces, data schemas, failure paths and tests, decides the algorithm and prepares small execution-ready tasks. The implementation coordinator and its workers implement bounded edits and return factual receipts. They do not repeat the investigation. The client may be ChatGPT, Claude Code, Cursor or another authorized environment.
- **Parallelism without shared-checkout chaos:** Independently commissioned Changes get separate branches **and linked Git worktrees**. One integration custodian serializes shared files, reconciliations and final joins.
- **Discoverability and evidence:** The wiki has heading-level lookup and health checks. Change outcomes are reconciled with product/technical claims, tests, status and dated evidence. A selected design, an inspected implementation, a passing fixture and a live operational proof are not interchangeable.
- **Economics with correctness:** Limit unnecessary agent context, fanout and repeated test sweeps, without waiving authorization, privacy, data integrity, idempotency or provider spending safeguards.

### Explore the methodology

| Start here | What it explains |
| --- | --- |
| [Engineering System Tour](ENGINEERING.md) | Why the method exists, concrete examples, trade-offs and limitations |
| [How We Work](WORKFLOW.md) | End-to-end Undertaking, Design, Change, Task, review and Git lifecycle |
| [Repository Structure](REPOSITORY-STRUCTURE.md) | What belongs where; permanent knowledge versus temporary dossiers and retirement |
| [Documentation wiki](docs/README.md) | Product/technical authority and discoverable topic maps |
| [Agent entrypoint](AGENTS.md) · [ChatGPT](CHATGPT.md) · [Claude Code](CLAUDE.md) | How a coding agent loads shared rules. Client adapters do not own the roles |
| [Work selection](work/QUEUE.md) · [Change catalog](work/changes/README.md) | Current default assignment, proposed work and execution receipts |
| [Evidence](evidence/README.md) · [realization status](STATUS.md) | What actually ran, what exists and what remains unproven |
| [Developer environments, illustrated](docs/architecture/10-developer-environments.md) | How several coding agents share one workstation without sharing code, tenants or active processes; current vs planned capabilities |

### Try the repository navigation

With the [pinned local toolchain](docs/runbooks/local-development.md), from the repository root:

```bash
pnpm repo:brief
pnpm wiki:find "When does a completed activity earn its reward?"
pnpm wiki:read docs/product/gameplay/time-and-autonomy.md --outline
pnpm wiki:health
pnpm repo:maintenance
```

These are **discovery and integrity tools**, not proof that the game is production-ready. For a revision-stamped, Git-ignored source/wiki snapshot suitable for analysis in ChatGPT, run `pnpm repo:snapshot:chatgpt` ([runbook](docs/runbooks/chatgpt-design-snapshot.md)); it exports committed material, not your dirty working tree.

## The game: a life that continues while you're away

The long-term ambition is a configurable story-driven RPG where you choose a world, begin from a prepared experience or a freeform prompt, and return to a life with history. A body, a character sheet and a precise clock are not required. When the story enables mechanics or timing, travel, work and consequences persist as admitted facts rather than being reinvented whenever an LLM produces a new paragraph.

The distinction is **Storyteller versus authority**. The model can propose narration, explore context and suggest choices, but application rules and persistent state determine what is valid, what has happened, what can be published and what may be spent.

```mermaid
flowchart LR
    Player["Player decision"] --> Authority["Application + deterministic rules"]
    Authority --> State["Durable story state and sources"]
    State --> Writer["AI Storyteller proposes continuation"]
    Writer --> Gate["Validate + publish or reject"]
    Gate --> Player
```

What the repository actually contains is best read in three layers, none of which is a finished game:

- **Local engineering foundation.** Native local infrastructure, developer-environment and delivery tooling (PostgreSQL, Temporal, object storage and optional native Redis, RabbitMQ and observability), with component-specific qualification. This is the most established layer; see [technical platform contracts](docs/technical/README.md) and [platform verification](docs/technical/platform/verification-programmes.md).
- **Durable execution foundations.** [Agent Core](docs/technical/platform/agent-core.md) is an accepted generic mission-execution source foundation. [Native Temporal host E1](docs/technical/platform/execution-and-delivery.md#native-temporal-host-foundation-durable-execution-e1) has bounded dev proof: plain probe 5/5 and Agent Core 29/29 at the recorded revision, not release or real campaign adoption. [Agent Worker E1](docs/technical/platform/agent-worker.md) has accepted source; native `normal` failed and the remaining matrix was not run. Ratified Next/API E1 hosts are separate from the existing product application. Follow [STATUS](STATUS.md) for actual realization rather than inferring adoption from these components.
- **Legacy exploratory proof-of-concept application.** A Next.js player frontend and staff console, a NestJS API, a Game Authority process, a Temporal worker and domain packages under [packages/](packages/README.md) (rules in `packages/game`, Story Engine, Storyteller, documents, persistence, identity and spending). These show what was tried. They contain narrow, evidenced mechanisms (for example transactional commit and publication fences) worth retaining, but they are not a general game engine or an accepted product. The former monolithic Application package no longer exists; use the package map, not an old path.

The [architecture atlas](docs/architecture/README.md) distinguishes **current source**, **selected targets** and **gaps**, including crash/replay and persistence boundaries. [Product](docs/product/README.md) and [technical contracts](docs/technical/README.md) provide the governing details.

**Reality check:** The legacy application has implementation and focused tests for parts of persistent story creation, decisions, mechanical outcomes, time and publication; a narrow mechanism with its own evidence keeps that standing even though its consumer is exploratory. A coherent, generally reliable long-running campaign, arbitrary world mechanics, mature shared play and production hosting are **not established by those components**. See [STATUS.md](STATUS.md) and the dated [evidence](evidence/README.md), rather than inferring completeness from a diagram.

## Browse by role

| If you are… | Start with |
| --- | --- |
| **Evaluating the engineering work or portfolio** | [Engineering System Tour](ENGINEERING.md), then one product → technical → source → evidence trace |
| **Exploring the game design** | [Product wiki](docs/product/README.md) and [architecture atlas](docs/architecture/README.md) |
| **A planner on any capable client** | [AGENTS.md](AGENTS.md) → the client adapter ([CHATGPT.md](CHATGPT.md), [CLAUDE.md](CLAUDE.md), or Cursor rules) → the relevant planning standard |
| **An implementation agent** | [AGENTS.md](AGENTS.md) → commissioned Change → bounded task and worktree instructions |
| **Running locally or checking proofs** | [Choose a local test tier](docs/runbooks/local-development.md); for a Change worktree, [owned dev-stack runbook](docs/runbooks/dev-worktree-stacks.md) → focused tests/evidence |

This project deliberately exposes its assumptions, gaps, unsuccessful experiments and development process. Its goal is not to appear finished, but to make both **the software and the way it gets built** understandable and testable.

*No project license has been selected yet.*
