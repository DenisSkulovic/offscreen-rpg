# Storyhand

Storyhand is story co-creation with a writer. The Storyteller writes the story; you take part as the hand of god, steering it through the options it offers. It is not a game: there is no win condition and no fixed genre. A story can follow one person, an ensemble, a family across generations or a place, and every published passage stays a faithful point in that story's history. See the [product vision](docs/product/foundations/vision.md).

The Storyteller decides what happens and how it is told. It never decides what a story has already established, what a rules family settles, who may access a story or what may be spent; the application owns those ([role and authority](docs/product/storyteller/role-and-authority.md)).

The repository is named `offscreen-rpg` for historical reasons.

**Where the project stands:** a local engineering system with tested foundations. An authenticated story played end to end has not been demonstrated. [STATUS](STATUS.md) records what is built and what has been shown to work.

| Start here | What you will learn |
| --- | --- |
| [Product specification](docs/product/README.md) | What Storyhand must do, for whom and why |
| [Architecture](docs/architecture/README.md) | How the system is structured and why |
| [System requirements](docs/system/README.md) | The guarantees that span packages |
| [Status](STATUS.md) | What is built and what has been demonstrated |
| [Engineering tour](ENGINEERING.md) | How requirements become maintained software here |
| [Documentation](docs/README.md) | Every document and its owner |

## Run it locally

Start with [run Storyhand locally](docs/guides/fresh-clone-bootstrap.md), from a fresh clone to a running system. Windows with WSL2 is the supported host; native Linux and macOS setups are not implemented.

## What the repository contains

- **Applications:** [`apps/web`](apps/web/README.md) (Next.js), [`apps/api`](apps/api/README.md) (NestJS) and [`apps/worker`](apps/worker/README.md) (Temporal worker). They are thin composition roots.
- **Packages:** product logic in [`packages/`](packages/README.md): foundation services, platform identity and documents, the story domain, AI agents and models, commerce, and web screens.
- **Infrastructure:** [`infra/`](infra/README.md). Development runs on Docker Compose with the applications on the host. Release runs on Kubernetes, locally on Kind or on any conforming cluster.
- **Tools:** [`tools/`](tools/) for database migrations, Storyteller publication, API integration tests and verification.

## How it is built

The repository treats its development process as inspectable engineering, not a collection of prompts. Product, system and component requirements are the authority; code is the artifact that implements them, and tests are the evidence ([agent entry](AGENTS.md)).

| Start here | What it explains |
| --- | --- |
| [Engineering tour](ENGINEERING.md) | Why the method exists, with a worked example |
| [Process model](WORKFLOW.md) | Work items, roles, approvals, review, verification and the Git lifecycle |
| [Repository structure](REPOSITORY-STRUCTURE.md) | What belongs where |
| [Agent entry](AGENTS.md) · [ChatGPT](CHATGPT.md) · [Claude Code](CLAUDE.md) | How coding agents load the shared rules |
| [Work selection](work/QUEUE.md) · [Open work](work/README.md) | What is selected and proposed |

`pnpm docs:check` checks documentation links and the documentation requirements; `pnpm check:structure` runs the structure gate. `pnpm repo:snapshot` writes `out/offscreen-snapshot.zip` from the committed HEAD, without archived work and session notes.

## Browse by role

| If you are… | Start with |
| --- | --- |
| **Evaluating the engineering work** | [Engineering tour](ENGINEERING.md), then one trace from product requirement to source and tests |
| **Exploring the product** | [Product specification](docs/product/README.md) and [architecture](docs/architecture/README.md) |
| **A coding agent** | [AGENTS.md](AGENTS.md), then your client adapter ([CHATGPT.md](CHATGPT.md), [CLAUDE.md](CLAUDE.md) or the Cursor rules) |
| **Running locally or testing** | [Run Storyhand locally](docs/guides/fresh-clone-bootstrap.md); [check and test a change](docs/guides/testing.md) |

_No project license has been selected yet._
