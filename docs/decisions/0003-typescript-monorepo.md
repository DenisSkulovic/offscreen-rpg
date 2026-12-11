# 0003 | Keep all of Storyhand in one TypeScript monorepo on pnpm workspaces and Turborepo

- **Status:** Accepted
- **Date:** 2026-12-11
- **Scope:** Architecture
- **Decided by:** Owner

## Context

Storyhand has a web interface, an HTTP API, a background worker and many capability packages. One owner and several coding agents change them at the same time, each in its own worktree. The browser and the server use the same request and response schemas, and some pure logic is shared.

The [first technical architecture](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/architecture.md#recommendation) (September 2026) recommended a strict TypeScript monorepo on pnpm workspaces and Turborepo, to share contracts and pure logic with one lockfile and a repeatable, cached task graph, and with no custom monorepo framework. The workspace was scaffolded that way the same day. That design recorded its reasons but no comparison with other languages or with separate repositories.

Two later choices refined it. On 2026-11-27 the owner selected [grouped package directories](https://github.com/DenisSkulovic/offscreen-rpg/blob/f36590992accef68e410166e9fd775b62082a076/work/designs/open/agent-core-monorepo-map/PACKAGE-MAP.md#organization-convention-r2), `packages/<family>/<leaf>/` with short unique `@offscreen/<name>` identities, over flat alphabetic packages and family-prefixed names. In December 2026 the monorepo engineering design compared Nx and Nx Conformance with Turborepo on the real repository, and the owner's [decision D2](https://github.com/DenisSkulovic/offscreen-rpg/blob/0b05212e5d1ebff1f022e643f665f74e2ae41801/work/designs/open/monorepo-engineering/WAVE-VII-CANDIDATE.md#1-owner-decision-d2-2026-12-06) of 2026-12-06 kept pnpm and Turborepo. This record states the whole choice retrospectively.

## Decision drivers

- **One contract, defined once, for browser and server.** Request and response schemas live in the server package and the browser imports them ([P3](../architecture/solution-strategy.md#p3-the-browser-side-is-separate)).
- **Concurrent, reproducible change.** A small team and its agents change any part of the workspace at once, and every result builds reproducibly ([engineering environment purpose](../system/engineering-environment.md#purpose), [engineering system](../system/engineering-environment.md#engineering-system)).
- **Conventional tools, no custom machinery.** The engineering system uses maintained tools in their usual shape ([engineering system](../system/engineering-environment.md#engineering-system)).
- **Enforceable package boundaries.** Dependencies point one way and public surfaces are deliberate ([P2](../architecture/solution-strategy.md#p2-dependencies-point-one-way), [P5](../architecture/solution-strategy.md#p5-public-surfaces-are-deliberate)).
- **Per-application release closure.** Each application image is built from only the dependencies it uses ([image requirements](../../infra/images/REQUIREMENTS.md#required-behavior)).
- **Maintainability.** An engineer new to the code finds a capability by where it lives.

## Considered options

1. **One TypeScript monorepo on pnpm workspaces and Turborepo, packages grouped as `packages/<family>/<leaf>/`.** Schemas are shared by ordinary imports, and one change can update a schema with its server and browser consumers together. pnpm gives one lockfile, declared dependencies and a shared version catalog. Turborepo orders and caches tasks from the workspace graph and prunes a release install per application. Boundaries come from package `exports` and dependency rules, which both tools leave to dedicated checks. Grouping makes the package list navigable.
2. **The same monorepo with Nx, and Nx Conformance, in place of Turborepo.** It meets the sharing and concurrency drivers equally. In the D2 comparison the task plans matched, and Nx removed stale outputs when restoring from its cache, which Turborepo did not. Against that, Nx added several times as many packages to the lockfile, its Conformance chain changed how existing peer dependencies resolved, its pruned release installs were larger, and it still needed Turborepo to prune releases. It was the larger migration with more new concepts, against the conventional-tools driver.
3. **The same tools with a flat `packages/<name>/` layout, or family-prefixed names.** Equivalent for sharing and build. As the package count grew, a flat alphabetic list hid which packages are product capabilities and which are technical building blocks, and prefixes lengthen every import without adding a boundary. This does worse on maintainability.
4. **Separate repositories per application, with shared schemas published as versioned packages.** Each application could release on its own. A schema change would become a publish and an upgrade in each consumer, a contract change could not land in one reviewed commit, and concurrent agents would coordinate across repositories. It fails the shared-contract and concurrent-change drivers. This option, and a different backend language, were not recorded as compared at the time; they are the mainstream alternatives a reasonable engineer would weigh.

## Decision

We will keep all Storyhand code in one TypeScript repository, managed as pnpm workspaces with Turborepo running its tasks, and place each package at `packages/<family>/<leaf>/` with a unique `@offscreen/<name>` identity.

Applications live under `apps/` and developer tools under `tools/`. A family directory is navigation, not a dependency permission or a deployment unit; boundaries come from package `exports` and the dependency rules.

## Consequences

- A schema, its server owner and its browser consumers change in one commit, reviewed together.
- One lockfile and one toolchain serve every workspace, so a dependency or toolchain upgrade can affect all of them at once, and the lockfile is a shared point of conflict between concurrent branches.
- The repository layout does not stop a bad import. Dependency rules and package `exports` carry that, and they are maintained alongside the code.
- Turborepo's cache is trusted only where a restored result is known to equal a fresh run. Its cache restore can leave stale files that Nx would have removed, so that equivalence is established per task.
- Every application and package is written in TypeScript on Node; only workstation tooling outside the workspace, such as the Python monitor in `infra/monitoring/`, is not. Libraries that exist only in other ecosystems, such as much of Python's machine-learning tooling, are reached over a network boundary or not at all.
- Moving a package to another family is a path change across workspace globs, images and links, so a wrong classification has a cost.

## Revisit when

- A required component depends on a runtime or library that has no maintained TypeScript or Node equivalent.
- A part of the system gets a separate owning team or a release cadence that needs independent versioning.
- Turborepo, measured on this repository, cannot provide a capability the [engineering environment requirements](../system/engineering-environment.md#engineering-system) need, such as correct cache restore or release pruning, and another maintained tool can.

## Realized in

- [Engineering environment: engineering system](../system/engineering-environment.md#engineering-system) and [invariants](../system/engineering-environment.md#invariants)
- [Engineering tour: selected monorepo engineering direction](../../ENGINEERING.md#selected-monorepo-engineering-direction)
- [Building blocks: package families](../architecture/building-blocks.md#package-families)
- [Solution strategy: P2](../architecture/solution-strategy.md#p2-dependencies-point-one-way) and [P5](../architecture/solution-strategy.md#p5-public-surfaces-are-deliberate)
