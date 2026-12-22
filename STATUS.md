# Status | what is demonstrated

**As of:** 2026-12-20

This page says what is demonstrated today, with its limits. `pnpm check:work` refuses it once the date is more than 30 days old: re-read the page, correct it and renew the date. Intended behavior is in the [product](docs/product/README.md) and [system requirements](docs/system/README.md); direction is in the [roadmap](ROADMAP.md); current work is in [open work](work/README.md). Earlier dated receipts, the pre-reset audits and the 2026-11-27 maturity matrix are in the [previous full page](https://github.com/DenisSkulovic/offscreen-rpg/blob/7cc9b005a269a0a092125a7b6d8501e941d835db/STATUS.md); they are history, not current claims.

## Demonstrated

- **Source and offline checks.** `main` is green: every required CI check succeeds on it, including format, the Turbo graph (lint, typecheck, test, build), dependency rules, the structure gate, infrastructure checks and the design-system browser job.
- **Requirement sets.** Every unit has a requirement set with specification tests. Statements the code does not yet meet are marked `(not built)` in the set and listed in the owning issue.
- **Local development.** The native host applications and the optional Docker Compose services run on a developer workstation; the local observability group has its own Docker specification suite (`pnpm test:integration infra/platform/observability/tests/dev-group.integration.mjs`).
- **Foundations accepted at source scope.** The owner accepted the platform, API, web host, authentication edge, durable execution, Worker, document, usage and observability foundations as bounded source baselines. Each acceptance names its own limits in its record under [open work](work/README.md) or in the [ledger](work/ledger/).
- **Scripted passage illustrations.** A participant asks for an illustration of a published passage; a funded Usage operation, a durable workflow, private storage and an authorized image read show it on that passage, demonstrated in a browser against a disposable local stack with the scripted image generator. Live generation through fal is disabled; its blockers are in [live illustrations](work/backlog/live-illustrations/PROPOSAL.md).

## Not demonstrated

- **The first increment of Storyhand.** An authenticated story that continues across steps, with durable history and authoritative publication, is the [first increment](ROADMAP.md#current-direction--first-increment-of-storyhand) and is not yet built; the [Story Play renewal](work/open/story-play-renewal/PROPOSAL.md) is its construction plan.
- **Native and release qualification.** Kubernetes (Kind and Helm) release runs, browser end-to-end journeys against a deployed stack and activation of the authentication edge are NOT RUN unless a record says otherwise.
- **Real providers.** Sign-in through a registered GitHub application, funded model calls and paid provider operations are NOT RUN. Automated tests and CI are provider-free.
- **Broader ambitions.** Shared play, spatial travel, livelihood and lifecourse are absent.
