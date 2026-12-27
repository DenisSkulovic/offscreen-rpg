# Status | what is demonstrated

**As of:** 2026-12-20

This page says what is demonstrated today, with its limits. `pnpm docs:check` refuses it once the date is more than 30 days old: re-read the page, correct it and renew the date. Intended behavior is in the [product](docs/product/README.md) and [system requirements](docs/system/README.md); direction is in the [roadmap](ROADMAP.md); current work is in the [open issues](https://github.com/DenisSkulovic/offscreen-rpg/issues). Earlier dated receipts, the pre-reset audits and the 2026-11-27 maturity matrix are in the [previous full page](https://github.com/DenisSkulovic/offscreen-rpg/blob/7cc9b005a269a0a092125a7b6d8501e941d835db/STATUS.md); they are history, not current claims.

## Demonstrated

- **Source and offline checks.** `main` is green: every required CI check succeeds on it, including format, the Turbo graph (lint, typecheck, test, build), dependency rules, the structure gate, infrastructure checks and the design-system browser job.
- **Requirement sets.** Every unit has a requirement set with specification tests. Statements the code does not yet meet are marked `(not built)` in the set and listed in the owning issue.
- **Local development.** The native host applications and the optional Docker Compose services run on a developer workstation; the local observability group has its own Docker specification suite (`infra/development/tests/dev-group*.integration.ts`).
- **Foundations accepted at source scope.** The owner accepted the platform, API, web host, authentication edge, durable execution, Worker, document, usage and observability foundations as bounded source baselines. Each acceptance names its own limits in its record, kept in [Git](https://github.com/DenisSkulovic/offscreen-rpg/tree/2ab766f714dc0d0f9f764eff7c654071dcd580a6/work/ledger).
- **Scripted passage illustrations.** A participant asks for an illustration of a published passage; a funded Usage operation, a durable workflow, private storage and an authorized image read show it on that passage, demonstrated in a browser against a disposable local stack with the scripted image generator. Live generation through fal is disabled; its blockers are in [its issue](https://github.com/DenisSkulovic/offscreen-rpg/issues/172).

## Not demonstrated

- **The first increment of Storyhand.** An authenticated story that continues across steps, with durable history and authoritative publication, is the [first increment](ROADMAP.md#current-direction--first-increment-of-storyhand). It is built and its automated tests pass with the scripted writer; one real passage with a real model, by hand, is NOT RUN ([issue](https://github.com/DenisSkulovic/offscreen-rpg/issues/161)).
- **Native and release qualification.** Kubernetes (Kind and Helm) release runs, browser end-to-end journeys against a deployed stack and activation of the authentication edge are NOT RUN unless a record says otherwise.
- **Real providers.** Sign-in through a registered GitHub application, funded model calls and paid provider operations are NOT RUN. Automated tests and CI are provider-free.
- **Broader ambitions.** Shared play, spatial travel, livelihood and lifecourse are absent.
