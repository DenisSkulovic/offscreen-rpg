# Package architecture | shared structure convention

**Binding laws now live in [architecture boundaries](../../../../.agents/rules/architecture-boundaries.md) (owner 2026-12-03); where this file differs, the rule wins. This dossier keeps rationale, sketches and references.** **Standing (2026-12-03):** Owner-requested design capture for the domain reset and wider monorepo. Proposed engineering convention, not a formal policy promotion, source refactor, deletion or implementation commission. Applies across package families when adopted, not just domain packages. The [package map](../../../../packages/README.md) and [code craftsmanship](../../../../.agents/rules/code-quality.md) retain current authority. The three core visions remain [Library and Workbench](../../../designs/open/library-and-workbench/VISION.md), [Storyteller](../../../designs/open/storyteller/VISION.md) and [Campaign](../../../designs/open/campaign/VISION.md).

## Principle

A package encapsulates a cohesive capability: its data shapes, operations, invariants and implementation. Use modular architecture with feature-oriented internals and conventional technical folders where they solve a real problem. Borrow vertical slice organization and selective layering, not a mandatory clean/hexagonal/DDD/CQRS framework. A domain package is an ordinary monorepo package with product-specific responsibilities. Prefer ordinary names, predictable navigation, small public surfaces and existing libraries. No empty architectural scaffolding, compulsory interfaces, abstraction-per-function or artificial layer count.

## Default shape (illustrative, not a required tree)

```text
package-name/
  package.json            # identity, dependencies, explicit public exports
  tsconfig.json
  README.md               # purpose, public usage, actual navigation
  src/
    index.ts              # default curated public entrypoint
    <feature>/            # real package functionality, named by meaning
    schemas/              # reusable runtime validators and inferred types
    db/                   # package-owned persistence
      tables/             # Drizzle table declarations
      queries/            # reusable database queries
    workflows/            # Temporal-safe orchestration
    activities/           # side-effecting Temporal handlers
    adapters/             # integrations when justified
  test/
    unit/
    integration/
    fixtures/
```

Only create directories that contain real responsibilities. A small package can use a few files directly in `src/`; use `db/tables.ts` and `db/queries.ts` until splitting by coherent responsibility improves navigation. Keep package config, tests and build outputs outside executable source as appropriate. Do not prescribe a universal source-to-dist layout or change test runners in this design.

| Directory | Meaning |
| --- | --- |
| `schemas/` | Shared runtime validation and associated inferred TypeScript types; feature-local schemas may stay beside their feature. |
| `db/` | Owned table definitions, queries and other persistence-specific behavior; not a new database infrastructure layer. |
| `workflows/` / `activities/` | Separate deterministic workflow logic from side-effecting Activity implementations; only when the package actually owns them. |
| `adapters/` | Concrete boundary integrations where a useful distinction exists; prefer named integrations when clearer. |
| Named feature modules | Actual behavior, including calculations, rules, operations and feature-specific helpers. |

`internal/`, `core/`, `utils/`, `logic/`, `services/`, `types/` and `contracts/` are not default organizational layers. Use a name only when it communicates a coherent real responsibility. Everything is private by default. A contract is the agreement about inputs, outputs and behavior at a boundary; it is not a synonym for every Zod schema. A distinct wire protocol or browser-safe boundary may justify a named contract module. Avoid duplicate DTO/type/schema/model hierarchies. Keep a Zod validator and its `z.infer` type together where appropriate; pure feature-local types need no central folder. Database table schemas are distinct from runtime input/output validation.

## Public API and dependency boundaries

Default to `src/index.ts` with curated explicit exports and the root `@offscreen/<name>` entrypoint in `package.json` `exports`. Expose the meaningful functions, types, schemas and services that consumers actually need, not all implementation modules. Additional explicit subpaths may exist for a specific consumer/runtime boundary: e.g. `/schemas` (browser-safe where required), `/workflows` (Temporal-safe), `/activities` (worker), `/db-schema` (migration tooling). These names are proposed conventions, not mandatory exports or a change to any current ABI. A restricted package can omit a root entrypoint when exposing it would blur incompatible runtime boundaries.

```ts
// src/index.ts (illustrative)
export { readDocument } from './documents/read-document.js';
export { openWorkbench } from './workbench/open-workbench.js';
export type { Library } from './schemas/library.js';
```

Consumers import through declared package entrypoints and declare dependencies. No private source deep imports via workspace paths, aliases or relative cross-package paths. Avoid wildcard export-all surfaces and internal barrel cycles; follow existing dependency/runtime restrictions and avoid new package cycles. Node `exports` is module encapsulation, not an authorization or filesystem security boundary. Existing module graph and lint checks should enforce real import restrictions; review their coverage before extending them. Do not create a custom linter for subjective folder aesthetics. Public entrypoints never replace permission checks, input parsing, concurrency or durable-state safeguards.

## Persistence and execution

Domain packages own the business tables and queries that represent their data. Use ordinary Drizzle/SQL and existing managed database execution; no generic repository framework merely for layering. The business operation owns its transaction boundary and lock/order invariants, not a folder convention. Keep transaction-critical SQL together when extraction would obscure correctness. Explicit cross-package transactional interfaces must allow one PostgreSQL transaction when the invariant requires it, without exposing arbitrary privileged writes. Retain the current shared migration generation (`tools/db-migrations`) and ordered deployment history (`packages/foundation/db/migrations`); table moves, migration registration and data lifecycle need separate mapped work. Never rewrite historical SQL or infer authorization to drop data from removing code.

Temporal workflows coordinate durable steps; Activities adapt side-effecting execution to ordinary domain functions; domain functions generally remain usable without Temporal. Workflow imports must stay sandbox-compatible, not pull in Node/SQL/provider code. Register workers and compose execution environments in their proper application/runtime owners. No business logic duplication, generic retry framework or provider accounting inside a workflow adapter. Folder placement alone does not select ownership of Campaign workflows or permit live execution.

## Illustrative package shapes

```text
library/src/          storyteller/src/       campaign/src/           cache/src/
  index.ts              index.ts              index.ts                index.ts
  collections/          missions/             campaigns/              memory/
  documents/            context/              scenes/                 redis/
  references/           agents/               decisions/              strategies/
  workbench/            tools/                settings/               codecs/
  schemas/              prompts/              schemas/
  db/                   schemas/              db/
```

Feature names describe behavior, not an instruction to create all these directories. `scenes/publish-scene.ts` can directly orchestrate a transaction and use shared `db/` queries and `schemas/` validation; no obligatory handler/service/repository/mapper chain. Choose functions or a cohesive service factory where useful, not classes or interfaces by reflex. The Storyteller should not gain a database just to match Campaign. Workflow and activity folders appear only after actual ownership is settled. These examples do not select a schema, public signatures, import graph, implementation size or removal set.

## Adoption and review

- Use this vocabulary when designing the replacements; review existing packages individually, not via a mass folder migration. Small packages stay small.
- A human should be able to follow a public operation to its feature, authority checks, persistence and failure path without a file maze. Keep related changes together and challenge both giant mixed-responsibility files and gratuitous fragmentation. Inspect representative executable code before expanding construction.
- Preserve runtime schemas, public ABI, migration history, test behavior, permissions, privacy, concurrency, idempotency, financial integrity and recovery unless a separately reviewed change explicitly supersedes them. No broad mechanical renames or speculative new abstractions in this checkpoint.
- Next map actual domain packages, dependencies, consumers, data and in-flight work to the three visions; decide the precise demolition scope before separate authorization. After adopting the convention at the appropriate decision boundary, promote it once into the existing permanent package/code-quality owners and retire this working design rather than maintain competing rules.

## Basis

Inspected main `cf66a82e3e42c13c3963d47e0c9aada585adfc3a`: representative trees and manifests for Library, Campaign Authority, Storyteller, Usage, Agents, Cache, DB and identity persistence. The current Library uses `contracts/`, `internal/`, `persistence/` and `server/`; Usage separates `schema/` and `persistence/`; Agents, Cache and DB already group meaningful capabilities. Existing layouts vary; this is a design convention, not a claim of repository-wide conformance.

Established references: [Node package exports (Node 24)](https://nodejs.org/download/release/v24.22.1/docs/api/packages.html), [Drizzle schema declarations](https://orm.drizzle.team/docs/sql-schema-declaration), [Temporal TypeScript guide](https://docs.temporal.io/develop/typescript), [vertical slice architecture](https://www.jimmybogard.com/vertical-slice-architecture/). No universal TypeScript monorepo internal tree is claimed. No source changes or runtime proof performed; local dirty state unobserved.
