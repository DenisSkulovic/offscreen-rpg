# Repository engineering | Professional engineering conventions renewal

2026-12-03 Europe/Vilnius. Claude Code (Opus 5.5), documentation/policy only. Baseline `main` `48c8ff1b5a7a2d82f33fd2b0882b82c9b93b8b5c`, clean primary checkout; other worktrees untouched. Published after the frozen independent foundation review ([pass 04](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/reviews/foundation-renewal/pass-04.md), bound to `fd15ceb61`) had completed and been persisted; no design dossier, committee record or source file was edited.

## Owner input

**Owner direction** (assignment relayed from ChatGPT, accepted by the owner in chat): make the repository immediately recognizable to experienced engineers with concrete conventions — where code belongs, how it looks, which native mechanisms and established dependencies to use, what is prohibited. Distinguish binding invariants, selected defaults and advisory patterns; use existing rule owners and route by work type; no huge handbook; no source refactor, dependency installation, Change commission, live operation or reopening of the nine foundation designs. Challenge: the two-consumer abstraction rule, blanket duplicate-helper prohibition, fixed same-image Worker model, prohibition on cross-capability UI composition, rigid folder vocabulary and page-size guidance. Do not treat the current cache package as a Redis reference. ChatGPT's recommendations were inputs to verify, not facts.

## What changed (Agreed by owner request; applied)

| File                                       | Change                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `.agents/rules/stack-web.md` (new)         | Route files, JIT web package shape, components, a11y, loading/error/empty, styling (proposed), state ownership table, TanStack Query keys/SSR (proposed), forms, effects, tests, anti-patterns                                                                                                                                                         |
| `.agents/rules/stack-data.md` (new)        | Ownership, naming table, types/constraints, bounded keyset queries, N+1, transaction ownership and concurrency, migrations, Redis/cache-aside conventions                                                                                                                                                                                              |
| `.agents/rules/stack-server.md` (new)      | Nest shape and controller form, HTTP status/error (RFC 9457 proposed), authorization, async/timeouts/SDK use, Temporal, messaging, object storage, configuration, observability, infra baseline, anti-patterns                                                                                                                                         |
| `.agents/rules/code-quality.md`            | B/D/A convention tiers; TypeScript naming/exports/errors/unions/absence/time-money; dependencies; test conventions and real-boundary testing; removed stale `packages/application` reference                                                                                                                                                           |
| `.agents/rules/architecture-boundaries.md` | Clarified laws 4 and 6 (framework-native seams are not abstractions; duplicate _owners_ vs incidental similarity, matching standard-first step 3); route files may compose several `-web` packages (resolves page-only-mounts vs no-cross-import contradiction; length is not the test); framework vocabulary allowed; checklist routes to stack files |
| `AGENTS.md`, `.agents/README.md`, 5 skills | Route to code-quality plus only the matching stack file; fixed stale `apps/web/src/features/` route and `data-and-persistence.md` links (7 files)                                                                                                                                                                                                      |

## Domain coverage map

| Domain                                                                                                    | Owner after change                 | Tier mix                         |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------- | -------------------------------- |
| Placement, apps, packages, families                                                                       | architecture-boundaries            | B (laws)                         |
| TypeScript, naming, errors, dependencies, tests                                                           | code-quality                       | B/D                              |
| Next.js routes, web packages, components, a11y, styling, client state, forms, query keys                  | stack-web                          | B/D, styling + TanStack proposed |
| PostgreSQL naming/types/constraints, Drizzle queries, transactions, migrations                            | stack-data                         | B/D                              |
| Redis/cache                                                                                               | stack-data                         | B/D/A                            |
| Nest, HTTP, errors, authz, async, SDKs, Temporal, messaging, object storage, config, observability, infra | stack-server                       | B/D                              |
| Design reasoning and trade-offs                                                                           | `.agents/knowledge/*` (unchanged)  | advisory                         |
| Comments/readability narration                                                                            | code-quality (unchanged, retained) | D                                |

## Decisions resolved in this pass

Singular snake_case tables with explicit Drizzle column names (matches existing and Better Auth schema; no global `casing`); `timestamptz`, uuid/identity keys, no `serial`/`money`/`varchar(n)`; keyset pagination with deterministic order; operation-owned transactions with `tx` passed down; node-redis client per process with `disableOfflineQueue`, cache-aside inline in the capability, errors as misses, versioned tenant-scoped keys, TTL+jitter; Nest `StandardSchemaValidationPipe` with Zod; Vitest default for new TS tests (existing `node:test` suites remain); named exports, unions over `enum`, kebab-case files; framework vocabulary (`components/`, `hooks/`, shadcn `lib/utils.ts` `cn()`) permitted.

## Owner decisions requested (Open, owner)

1. **Styling stack** — recommend Tailwind CSS v4 + shadcn/ui (Base UI primitives, shadcn's default since 2026-07) in `packages/web/design-system`. Written as _proposed_; nothing installed.
2. **Client server-state** — recommend TanStack Query v5 for interactive remote state (lint plugin already present). _Proposed_.
3. **Error body** — recommend RFC 9457 Problem Details as the API-D01 error model (open in API-D01 GUIDANCE). _Proposed_.
4. **`@offscreen/cache` and Redis platform** — recommend retiring the package together with the Redis platform per pass-04 H-2 (no app consumer; strategy/tier/bulkhead framework contradicts laws 4–5) and updating `docs/technical/platform/persistence-and-caching.md`, which still names it as owner. Not changed here.
5. **Worker same-image/faceless law** — recommend keeping "worker is a composition host that never owns business logic" but relaxing "the same image serves every role" to a default, allowing a separate image when dependency closure or credentials differ (pass-04 M-6/L-1). Law unchanged pending decision.
6. **Mandatory `-web` packages** — recommend keeping (owner-ratified today; matches Turborepo JIT practice), now with route-level composition allowed. No change requested unless the owner wants to accept pass-04 M-6.
7. **Lint follow-up Change** — `eslint.config.mjs` targets ~8 deleted packages (`packages/game`, `workflows`, `storyteller`, `story-interface`, `admin-interface`, `lab-interface`, `application`, `game-authority-protocol`) and enforces a stale `/api/web/v1` browser prefix; no type-aware linting. Recommend one small build Change: delete dead blocks, drop or re-point the stale transport rule, add `recommendedTypeChecked` with `projectService` (gains `no-floating-promises`, `no-misused-promises`) and `switch-exhaustiveness-check`, and extend web rules to `packages/web/*` at activation. Not commissioned.

## Findings recorded (not fixed here)

- `apps/api/package.json` exports `./app`, `./auth`, `./auth-config`, `./config` — an app acting as a library (tools import it); conflicts with law 2's spirit; belongs to API-D01/AUTHN A1 cutover. Low.
- API-D01 plans a hand-written `zod-validation.pipe.ts`; Nest now ships `StandardSchemaValidationPipe`. Low, for API-D01 owner.
- Server packages test compiled `dist` with `.mjs` tests; web uses Vitest. Convention set for new tests; migration is optional debt.
- `docs/technical/platform/http-api-and-client-contracts.md` still describes the `/api/web/v1` protocol whose source is gone from `apps/api/src`; reconcile with WEB-D01 when that design closes.

## Remaining uncertainties

Drizzle docs default to v1 beta; 0.45 APIs (`.for('update')`, `numeric` modes, `relations()`) were confirmed via release notes, not a 0.45-pinned page. Whether Next 16 needs `transpilePackages` for linked workspace packages under Turbopack is unclear (WEB-D01 keeps it; harmless). Docs consulted are "latest", not version-pinned, for Next 16.3, Nest 12, node-redis 5.8, Vitest 3. Singular vs plural table names has no authoritative source; chosen for consistency with existing schema.

## External references (fetched 2026-12-03 by a read-only research subagent)

Next.js project structure, server/client components, data security, authentication, proxy, transpilePackages; Turborepo internal packages; Tailwind theme; shadcn monorepo and Base UI changelog; TanStack Query defaults, queryOptions, advanced SSR, ESLint plugin; TkDodo query keys; `@hookform/resolvers` README; React `useActionState`; Drizzle column types, transactions, cursor pagination, v0→v1 changes; PostgreSQL constraints and wiki Don't Do This; Redis node-redis overview, production usage, connect, pool, cache-aside; NestJS modules, validation, pipes, Terminus, exception filters; RFC 9457; Testing Library priority; Playwright best practices; typescript-eslint configs, typed linting and rules; Google TypeScript style guide; Temporal workflows basics, worker process, activity definition. Links are in each stack file's References.

## Evidence

Documentation links checked with the repository link tools (see commit). No build, typecheck, lint, test, database, cluster or network operation against project resources. Runtime NOT RUN.

## Next handoff

Present the seven owner decisions. If approved, record selections in the stack files (drop "proposed"), and commission the lint follow-up as one small build Change. Do not install Tailwind/shadcn/TanStack before a real screen needs them.
