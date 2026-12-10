# MONO-D01 | Monorepo engineering and developer tooling

**Closed 2026-12-10** in the work cleanup: no longer current work. The reason and what never passed are in the [archive index](../../README.md). The text below is the record as it stood at closure.

**Standing:** A1/A2/B1/B2 owner-ratified, 2026-12-04; A1/A2/B1 source-complete; B2 source-joined as MONO-D01-04 with heavy qualification still open. C/D: **selected design owner-ratified 2026-12-06 against `0b05212e5d1ebff1f022e643f665f74e2ae41801`** (pnpm, Turborepo, dependency-cruiser; correctness-gated caching; enforcement parity gates; conditional undeclared-import fallback), after independent defense (`2e3082e01`). Ratification commissioned only [MONO-D01-04](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--mono-d01-04-tasks/ISSUE.md), which is Done at source scope. MONO-D01-05–08 were refreshed and independently reviewed on 2026-12-07 against main `586d07efc`, then commissioned the same day as one dependency-gated construction batch, including the exact `dependency-cruiser@18.9.0` install. **Construction (2026-12-07):** -04 to -06 source-complete on main; -08 source-complete, independently reviewed (accept with minor corrections) and on main as a non-final source checkpoint; -07 partly built, retirement held on Wave VI consumers. Full verification and release qualification remain open ([§10](WAVE-VII-CANDIDATE.md#10-qualification-still-outstanding-not-pass)). **Kind:** renewal. Refresh main before work.

## Owner intent

Use monorepo technology properly, not just nominally. Replace accumulated script clutter and obsolete bespoke engineering machinery with conventional, understandable workspace management, native task orchestration, intentional module boundaries and a small discoverable developer command surface. Root `package.json` has become a dumping ground over the repository's history. Inventory it and the real system behind it before proposing removal or replacement.

## Investigation and decisions

- Enumerate every root script (84 at selection baseline; recount current main), actual implementation, consumers (CI, docs/runbooks, scripts, agents, package tasks), purpose, prerequisites, side effects, ownership, active versus historical/recovery status and proposed disposition: keep, relocate, consolidate, replace, retire, or retain for recovery. Include workspace manifests/scripts, relevant tooling entrypoints and task discovery. Do not execute arbitrary scripts, especially destructive, paid or live operations, to discover meaning.
- Inspect current pnpm workspace globs, versions/overrides/patches, lockfile, Turbo tasks, package exports and actual dependency/import graph. Examine lint, TypeScript, formatting, build/test/affected commands, CI, release packaging and existing custom graph/guard/check machinery. Quantify measured scope and identify stale hardcoded package names, duplicated enforcement, and actual useful guarantees.
- Compare ordinary pnpm/Turborepo practices with maintained alternatives such as Nx boundary rules or established dependency analysis tools using current upstream documentation and version-matched capabilities. Investigate pnpm catalogs, native filtering/task graphs, dependency caching, package exports and declarative restrictions using tags or equivalent. Keep existing pnpm/Turbo if sufficient; do not assume a migration to Nx or a new dependency is necessary. Demonstrate benefits/costs on the real repository.
- Propose concise, comprehensible dependency rules: applications compose packages, packages never import apps, permitted family directions, browser/server/workflow runtime boundaries, intentional public export subpaths, undeclared imports, cycles and deep cross-package imports. Evaluate whether family/runtime tags or a simpler native policy express actual boundaries. Preserve server-only isolation and workflow determinism; do not replace real safeguards with superficial lint. Include representative permitted and prohibited imports and enforcement limits. Avoid building a new graph framework or duplicating a manifest registry.
- Design an ordinary developer experience: small root command surface, appropriate package-scoped operations, build/test/typecheck/lint/format, dev and deployment entrypoints, local versus CI checks, reproducible toolchain, shared dependency versions where useful, and proportionate caching/affected checks. Preserve credential isolation, install/build controls, reproducible release closure and legitimate recovery operations. No arbitrary script-count quota.
- Coordinate WIKI-D01 for wiki/check semantics; DEV/INFRA for evolving Compose/Helm/native workflows; current capability owners for package contracts and SDK dependencies. MONO owns cross-workspace tooling and enforcement proposals, not the domain semantics or internal API of every package. No root manifest, CI or lockfile changes under active construction without serialized ownership.

## Existing inputs

- [Root package manifest](../../../../../package.json), [pnpm workspace](../../../../../pnpm-workspace.yaml), [Turbo tasks](../../../../../turbo.json), [package organization](../../../../../packages/README.md), [architecture laws](../../../../../.agents/rules/architecture-boundaries.md), [tooling](../../../../../scripts/repo-tools/README.md).
- Inspect `eslint.config.mjs`, actual TS configs, workflow files, `scripts/repo-tools/module-graph.mjs`, associated tests and current CI/deployment call sites. At selection, the root had 84 commands and module-graph contained historical identities; these are investigation leads, not a deletion decision.
- Counterparts: WIKI-D01, DEV-D01, INFRA-D01, active foundation capability Designs and the current main construction custodian.

## First milestone

A revision-bound script and tooling disposition inventory, actual workspace/dependency map, before/after developer command surface and file tree, native-first tooling comparison, concrete proposed enforcement rules with examples, and ordered bounded implementation/retirement plan with focused verification. Identify the smallest safe migration from current state, not an all-at-once rewrite. Keep ordinary development and safety/recovery paths usable.

## Investigation checkpoint (2026-12-04)

- [Script inventory](SCRIPT-INVENTORY.md): 81 root commands and 19 workspace manifests, revised dispositions and caller evidence.
- [E1 draft](E1-DRAFT.md): revised native-first direction and independent scope gates.
- [Frozen source census](SOURCE-CENSUS.md): measured imports, lockfile, caller anchors, defects and actual offline results.

Source census is bound to `3f3b228d05951c823bab6bc1f717b13518e069b3`; at that checkpoint neither proposed evolution nor any implementation was ratified or commissioned.

- [Pinned native task and lint specimen](NATIVE-PROOF.md): owner-operated Node 24/pnpm/Turbo/ESLint evidence, original fixture and receipt, corrected hash interpretation and reduced native task proposal. Historical A/B specimen.

## Ratified A/B evolution (2026-12-04)

[Owner acceptance](BASELINE-APPROVAL.md) at `d8adcf42123276027dcb9caea51a6c7044465af8`; [independent A/B verdict](AB-REVIEW.md) persisted at `6bd3621a11feb8653702ed95ec1c311c22f27ff7`. [Construction group](implementation/EPIC.md) records source-completed A1/A2/B1 and source-joined B2. Heavy B2 qualification remains open. Prior acceptance remains bound to its reviewed scope; it grants no C/D implementation authority.

## Wave VII selected design (2026-12-06)

Owner decision D2 selects pnpm, Turborepo and dependency-cruiser, with existing native package scripts, TypeScript, ESLint and formatting conventions, clean compilation and test-output hygiene, and correctness-gated caching; Nx and Nx Conformance are not adopted. The [selected design](WAVE-VII-CANDIDATE.md) owns the dependency rules, output and cache policy, caller dispositions, cutover order and planned construction sequence. [MONO-D01-04](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--mono-d01-04-tasks/ISSUE.md) owns clean-output construction. Evidence: [inventory](WAVE-VII-INVENTORY.md), [synthetic receipt](WAVE-VII-NATIVE-PROOF.md), [real workspace receipt](WAVE-VII-REAL-PROOF.md), [lock/release receipt](WAVE-VII-LOCK-RELEASE-PROOF.md) and [N-vs-T discriminator](WAVE-VII-DISCRIMINATOR-PROOF.md). Owner-ratified at `0b05212e5` (2026-12-06), including correctness-gated caching, the enforcement parity gates and the conditional existing undeclared-import check fallback of §4.3. MONO-D01-05–08 were commissioned together on 2026-12-07; the [construction group](implementation/EPIC.md) owns their standing.

## Agent-resilient engineering (in progress, 2026-12-09)

[Agent-resilient engineering](AGENT-RESILIENT-ENGINEERING.md) records the owner-directed continuation: make repository tooling enforce agreed engineering standards across coding agents, progressively qualify and enable native checks, and retain the developer ecosystem roadmap. This is a working direction, not blanket ratification or a new commission; existing compact Changes retain execution custody.

## Working method and authority

A1/A2/B1/B2 retain the exact ratified scope. A1/A2/B1 source-complete; B2 is source-joined as MONO-D01-04 with heavy qualification open. C/D: selected design ratified (2026-12-06). Packets for MONO-D01-05–08 were refreshed and reviewed on 2026-12-07 against main `586d07efc`, then commissioned the same day. Construction is dependency-gated; current standing is above. Start from the latest published main; read AGENTS.md, CHATGPT.md, applicable architecture, design, review and placement rules. Report exact inspected revision, coverage, inaccessible evidence and concurrent changes. Prefer established professional tools and native conventions over custom machinery; establish the ordinary baseline using current upstream evidence. Present the smallest coherent target, actual before/after paths, alternatives, material decisions, and proportionate acceptance evidence. Drive the design through owner ratification and implementation planning via the guarded Python handoff route. Keep findings and proposed work in this dossier until accepted; do not silently promote proposed meaning or create a second work selector. Do not modify shared runtime code, manifests, CI, lockfiles, active counterpart dossiers, or operational resources during investigation. Coordinate later implementation with the current main custodian and other Design owners. No destructive cleanup, paid provider calls, deployments or implementation commission follows from selection.
