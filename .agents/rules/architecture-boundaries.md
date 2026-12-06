# Architecture boundaries | binding laws for apps and packages

**Standing:** binding, owner directive 2026-12-03. Promotes the advisory [app and monorepo guidance](../../work/undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md), [package architecture](../../work/undertakings/open/human-ownership-renewal/PACKAGE-ARCHITECTURE.md) and the [worker](../../work/designs/archive/worker-pod/GUIDANCE.md), [API](../../work/designs/archive/api-app-foundation/GUIDANCE.md) and [web](../../work/designs/archive/web-app-foundation/GUIDANCE.md) design guidance into rules. Those dossiers keep rationale, sketches and references; **this file owns the laws**. Code-level craft: [code quality](code-quality.md). Package inventory and activation: [packages/README](../../packages/README.md).

**Applies to every role that writes, plans, reviews or commissions code**: new files, new packages, new folders, new dependencies, new abstractions, and any edit that adds logic to an app. Load it before choosing where code lives. If a plan or diff conflicts with a law below, stop and report; do not rationalize.

**Severity:** a violation of a law below is a **High** finding that blocks the affected scope ([review policy](review-policy.md#finding-severity-and-blocking)). Existing code that already deviates is debt, not precedent: it never licenses a new violation, and touched code moves toward the law only when that is within the assigned scope.

## The prime laws

1. **Apps are composition roots, never the product.** An app knows how to *run*, *route*, *host* and *assemble*. Packages know what the product *does*. Business logic, domain rules, SQL, workflows, activities, provider calls, prompts, billing and authorization decisions are never written in `apps/*`.
2. **Dependencies point one way.** `apps → packages`, never the reverse. Packages never import an app. Domain packages never import Next.js, Nest, Express, Kubernetes client code or React unless they are explicitly a UI package. Browser-side packages live in the `web` family and never import server packages. Allowed direction between families is owned by [packages/README](../../packages/README.md) and enforced by lint and `pnpm repo:module-graph`; a new edge needs a reason, not a convenience.
3. **Industry convention first; no reinvented wheels.** Default to the recognizable, mainstream solution for the actual workload and scale: the framework's and SDK's native mechanisms, maintained dependencies, normal application composition, ordinary package/file shapes and native operational tooling. A material bespoke replacement, wrapper, state machine, framework or protocol around something Next.js, NestJS, Temporal, Drizzle, Zod, Kubernetes, messaging clients, OpenTelemetry or pnpm/Turborepo already provides is forbidden without a demonstrated requirement the conventional solution cannot satisfy. Establish that shortfall with version-matched evidence and compare the smallest alternatives. The written Design must justify the minimum exception and obtain the applicable owner ratification; no blanket exception for reliability, flexibility, testability or theoretical future use. A simple domain-specific function or thin composition adapter is not a forbidden framework. Apply the standard-first procedure below.
4. **No speculative abstraction.** Do not add a framework, base class, registry, plugin system, generic "engine", "manager", "orchestrator", "coordinator", "envelope", "bus" or "core" layer for a hypothetical future. An abstraction needs a present reason: two real consumers today, a named industry standard it implements, or a real boundary it enforces (trust, process, transaction or spend). One implementation behind an interface created only for mocking or "flexibility" is noise. *Clarification (2026-12-03 conventions renewal):* this law targets invented layers. A framework-native seam (a Nest provider token, a React context or prop, a function parameter typed by its shape) and a well-named function extracted for readability are ordinary code, not abstractions that need two consumers.
5. **No empty scaffolding.** Create a folder, package, file or interface only when it contains real code now. README-only package candidates stay README-only until their activation is ratified.
6. **One owner per concern.** Each responsibility has exactly one home. Before creating something, search for the existing owner and extend it. Duplicate *owners* are defects: two schemas for one payload, two clients/pools/loggers for one resource, two implementations of one business rule. *Clarification (2026-12-03):* incidental similarity is not duplication. A few similar lines in two features are acceptable and preferable to a premature shared helper ([standard-first step 3](#standard-first-procedure-before-writing-any-new-structure)); extract when the code expresses the same rule and must change together.
7. **Public surfaces are intentional.** Packages expose a curated entrypoint through `package.json` `exports`. Deep imports into another package's source, path aliases around `exports`, and relative cross-package paths are forbidden.
8. **Safety is never traded for thinness.** Thin apps do not mean thin guarantees: authorization, idempotency, transactions, spend limits, tenant isolation and recovery live in the owning package and are never skipped because the app "just delegates".

## `apps/web` | a conventional Next.js foundation

Build it as a serious company would build a Next.js App Router app, and nothing more.

**The app owns:** the route tree (`app/` or `src/app/` with `layout.tsx`, `page.tsx`, `loading.tsx`, `error.tsx`, `not-found.tsx`, route groups, `route.ts` handlers), route params, rendering and caching policy, metadata, access boundary (`proxy.ts`/middleware), root providers, the navigation shell, `instrumentation.ts`, health endpoints, `next.config.ts`, environment validation, Dockerfile.

**A page file mounts; it does not implement.** A route is URL + params + rendering policy + metadata + access. A **screen** (editor, forms, lists, interaction, feature state, data loading, hooks, client API usage) lives in a package and is imported by the page. *Clarification (2026-12-03):* a route file may **compose** public components from more than one `-web` package (for example a story screen beside a library picker), read `params`/`searchParams`, prefetch the screen's data and pass values down as props. That composition is the app's job, because capability packages do not import each other. Length is not the test (pages are usually short); the test is that the file holds no business rule, no fetching logic beyond calling a package's exported loader, and no feature state.

**Forbidden in `apps/web`:** business rules, database access, SQL or Drizzle, provider or AI calls, billing or entitlement calculation, domain state machines, workflow code, a general-purpose component library or design system, hand-rolled data-fetching or caching layers, a custom server, a homemade auth or session framework, generic `lib/`/`utils/`/`helpers/` dumping grounds, and server-only code reachable from a client bundle through a barrel.

**Use the platform:** Server Components by default, `'use client'` only at leaves that need it, Server Actions or route handlers only as thin adapters that authorize, parse and call a package, `next/font`, `next/image`, `next/navigation`, native `fetch` caching semantics. Do not rebuild routing, data loading, forms or caching.

**Where UI content lives:** feature screens and design-system components live in the **`web` package family** (next section), never in the app and never in the capability's server package.

## `apps/api` | a conventional NestJS foundation

**The app owns:** `main.ts` (bootstrap and nothing else), `app.module.ts` (composition root), `bootstrap/` (HTTP configuration, global pipes/filters/interceptors, OpenAPI), validated `config/`, `health/` (Terminus-style liveness/readiness/startup), HTTP cross-cutting (`guards`, `filters`, `interceptors`, `pipes`, `middleware`), per-capability **Nest modules** with controllers and request/response DTOs and mappers, graceful shutdown hooks.

**A controller reads as authorize → parse → delegate → map result.** It never contains business rules, SQL, transaction control, retries or provider calls. It calls a domain package function or injected package service and maps the outcome to HTTP.

**Forbidden in `apps/api`:** domain services, repositories, Drizzle table definitions or queries, workflow or activity implementations, provider SDK calls, billing/usage/entitlement logic, a second DI container or service locator, reflection-based or dynamic module discovery, custom decorators that re-implement Nest features, hand-rolled validation where `zod`/Nest pipes already apply, API-local database pools, and any capability another process (worker, CLI) could not reuse without importing the app.

**Use Nest properly:** modules per capability (capability first, technical type second), constructor DI, `ConfigModule`-style validated configuration, standard lifecycle hooks, standard exception filters, standard health checks. Package capabilities are bound into Nest through thin providers; Nest decorators do not leak into domain packages.

## `apps/worker` | the generic, faceless, configurable worker pod

**What it is.** A deployable execution host that knows *how to perform work well* and has **no idea what the work is**. Kubernetes configuration alone selects its role, the work source(s) it listens to (Temporal task queues, RabbitMQ, Kafka, or any later source) and which injected logic it activates. One image serving every role is the **default**, not a law (owner decision 2026-12-03, conventions renewal): a role may ship its own image when its dependency closure, size or credentials genuinely differ. What stays binding is that the worker never owns business logic.

**It owns, and invests engineering in:**

- role selection by an explicit, validated `WORKER_ROLE` over compiled composition functions (a `switch` or typed map, never dynamic discovery);
- hosting each transport **natively**: Temporal Worker/task queue options, RabbitMQ channel/prefetch, Kafka consumer groups and commit control; transports are not flattened behind a fake common engine;
- **bounded intake**: it accepts as much work as it can handle and no more. Concurrency is capped by explicit limits (Temporal activity/workflow slots and tuners, RabbitMQ prefetch, Kafka bounded batches and pause/resume); excess work stays upstream, never in an unbounded in-memory buffer. Start with conservative fixed limits; prefer SDK-native resource-based slot suppliers over custom adaptive algorithms, and only adopt a limit that was measured or deliberately chosen. Memory, CPU and event-loop pressure are first-class design inputs; an OOM kill, event-loop starvation or drowning in work is a worker defect;
- failure handling: timeouts, cancellation, heartbeats, retry policy *hosting*, poison-message handling per transport, crash-safe behavior, backpressure when dependencies fail;
- lifecycle: validated startup, readiness, ordered graceful drain (stop accepting → finish in-flight within a deadline → cancel remainder → close resources → flush telemetry → exit), shutdown deadlines reconciled with `terminationGracePeriodSeconds`;
- an operational-only HTTP surface (`/livez`, `/readyz`, `/startupz`); metrics use the selected native collection mechanism (OTLP or an internal `/metrics` endpoint, never both for the same signal); liveness never depends on remote services;
- structured logging, metrics and tracing for the above.

**Owner decision (2026-12-03, OBS-D01):** the Worker metrics transport is no longer tied to an HTTP scrape endpoint. Native OTLP and internal native scrape are alternative collection mechanisms, not duplicate requirements. See [OBS-D01 E1 rationale](../../work/designs/archive/observability/E1-DRAFT.md#worker-rule-and-counterparts). This amendment authorizes neither a deployment nor central export.

**It never owns:** activities, workflows' business meaning, message handlers' business logic, domain rules, tables, SQL, provider calls, prompts, spend decisions or idempotency semantics. Workflows, activities, consumers and handlers are **written in packages** and are **registered/injected** by an explicit composition file in the app. Business idempotency belongs to the operation owner, because exactly-once external effects do not exist at the transport level.

**Refused outright** (each needs a ratified Design to reverse): universal job/queue/envelope/receipt/settlement abstractions, a custom scheduler, a custom autoscaler, a worker registry or heartbeat system in PostgreSQL or Redis, a common retry engine across transports, plugin or dynamic module loading, loading handler names from environment variables, a speculative `worker-core`/`worker-framework` package, worker-owned business tables, and RabbitMQ/Kafka adapters before a first real use case. Pod count and scaling signals are Kubernetes/KEDA, not worker code. An environment variable selecting a role is not a security boundary: each deployment gets only the credentials and network access it needs.

**Shape:** `main.ts`, `bootstrap.ts`, `config/`, `roles/<role>` (composition only), `health/`, `lifecycle/` when real, `test/`. No `services/`, `repositories/`, `entities/` or `business-logic/` directories.

## Packages | standard internal shape

Workspaces live at `packages/<family>/<leaf>/` in one of six families (domain, ai, commerce, platform, foundation, **web**) with a unique `@offscreen/<name>` identity; a family directory is navigation and never a workspace. Start as one cohesive package; split only for a concrete dependency, runtime, security or ownership reason, never for symmetry (no automatic core/server/contracts/web quartet).

Every package uses this **fixed vocabulary**. Pick the name that matches what the code *is*; create a directory only when it holds real code (a few files may sit directly in `src/`).

| Kind of thing | Where it lives |
| --- | --- |
| Curated public API | `src/index.ts` (explicit named exports; no `export *` of internals) and declared `exports` subpaths |
| Behavior: rules, operations, calculations | `src/<feature>/`, named by domain meaning (`scenes/`, `documents/`, `reservations/`) |
| Runtime validators and inferred types | `src/schemas/` or beside their feature; a Zod schema and its `z.infer` type stay together |
| Table declarations | `src/db/tables/` (or `db/tables.ts` while small) |
| Queries and transactions | `src/db/queries/` (or `db/queries.ts`), colocated with the operation when the transaction is the invariant |
| Temporal workflows | `src/workflows/`: deterministic, sandbox-safe, no Node/SQL/provider imports; exported through a dedicated `./workflows` subpath |
| Temporal activities | `src/activities/`: thin adapters that call ordinary domain functions; exported through `./activities`; registered by the worker app |
| External integrations | `src/adapters/<named-integration>/` or a clearly named integration folder |
| Tests | `test/` (`unit/`, `integration/`, `fixtures/` as needed) or colocated `*.test.ts`, named for the behavior proven |

**Rules:**

- **No dumping grounds.** `utils/`, `helpers/`, `common/`, `shared/`, `misc/`, `lib/`, `core/`, `base/`, `manager/`, `logic/`, `services/`, `types/`, `internal/` and `contracts/` are not default folders. A name is allowed only when it states one coherent responsibility, and `types.ts`/`utils.ts` files follow the same rule.
- **Framework vocabulary is part of the vocabulary.** The table above is the default for Node packages, not an exhaustive whitelist. Names a framework or its mainstream community defines are allowed where that framework is used: `components/`, `hooks/`, `screens/`, `queries/` in `web/*` packages ([stack web](stack-web.md#web-package-shape)); `*.module.ts`, `*.controller.ts`, `*.guard.ts` in Nest; `app/` route files in Next. Pick the name a professional using that stack would expect.
- **Packages own their data and operations.** The domain package owns its tables, queries, transactions and migrations registration; apps never do. No generic repository layer; ordinary Drizzle/SQL with the business operation owning the transaction. Do not split transaction-critical SQL across folders for aesthetics.
- **Domain functions do not depend on Temporal.** Workflows coordinate; activities adapt; domain functions stay callable without a workflow engine. A workflow adapter never duplicates business logic, retries or provider accounting.
- **Browser safety.** A package imported by `apps/web` must not pull database drivers, secrets or server-only modules through any entrypoint or barrel; split server and browser-safe entrypoints through `exports` when a package serves both.
- **Barrels are navigation.** `index.ts` re-exports; it never hosts implementation, and barrel cycles are forbidden.
- **A package README** states purpose, public entrypoints, real navigation paths (2–5 starting symbols) and what the package refuses to own. Update it when owners, exports or boundaries change.
- **Existing layouts vary.** New code and materially edited areas follow this shape; do not mass-relocate working code without a mapped Change.

## The `web` family | browser-side packages (owner decision 2026-12-03)

Screens and UI live in `packages/web/<leaf>/`, as packages **separate from the server package of the same capability**. Server packages stay free of React, JSX, CSS and `'use client'`; the worker, Nest and Temporal bundles never inherit a UI toolchain.

| Package | Identity | Holds |
| --- | --- | --- |
| `web/design-system` | `@offscreen/design-system` | Primitives and tokens (buttons, dialogs, form controls, theme). No business meaning, no capability knowledge. |
| `web/<capability>` | `@offscreen/<capability>-web` | That capability's screens, components, hooks, client state and typed API client usage (e.g. `authn-web`: sign-in, register, reset; `library-web`: library list, document editor, version history). |

**Rules:**

- **Direction:** `apps/web → <capability>-web → design-system`, plus the browser-safe `./schemas` subpath of the capability's server package. A `*-web` package never imports server entrypoints, database drivers, secrets, workflows or activities. Capability `-web` packages do not import each other; shared pieces move down to `design-system` or a package both legitimately depend on, and cross-capability **composition** happens in the route file (see `apps/web` above), passing data by props or URL.
- **Talks to the backend over HTTP** through a typed client against the API contract. It never calls domain functions directly. Request/response schemas are defined once, in the server package's browser-safe `./schemas` export, and reused by the API and the UI.
- **The app only mounts.** `apps/web/.../page.tsx` imports a screen from `@offscreen/<capability>-web` and passes route params. Routes, layouts, metadata and access boundaries stay in the app.
- **Standard stack, no custom UI framework:** React and Next.js conventions, server components where the package is rendered on the server, client components only at interactive leaves, an established styling approach shared through `design-system`. No homemade component framework, state library, form library or data-fetching layer when a standard one exists. The concrete selected libraries, package shape and UI conventions are in [stack web](stack-web.md).
- **Create on demand.** A `-web` package is created when its first real screen exists. A small capability may start as one folder inside an existing `-web` package and split when a second consumer appears. No empty `web/*` placeholders.
- **Activation work** (not yet done, because no `web/*` package exists): add `packages/web/*` to `pnpm-workspace.yaml`, extend the family list in repo tooling (`scripts/repo-tools/affected-check.mjs`, `wiki-core/model.mjs`, the image-closure classifier) and the lint dependency-direction restrictions. Done in the Change that creates the first package.

Initial candidates (not commissioned): `authn-web` takes the sign-in/sign-out components and Better Auth browser client now in `apps/web/src/components` and `apps/web/src/lib/auth-client.ts`.

## Standard-first procedure (before writing any new structure)

1. Start with the actual required outcome and invariants, not existing AI-generated abstractions, hypothetical future use cases or a desire to build infrastructure. Ask whether the feature or mechanism is needed at all. Recommend deletion, no change or safe deferral rather than inventing a system for a nonexistent consumer. Raise identified complexity and obtain explicit owner approval before adopting a simplification under [simplification authority](../../AGENTS.md#simplification-authority-owner-decision-2026-12-05). Owner-expressed product requirements remain constraints even before architectural ratification. For material build-versus-adopt, replacement and necessity decisions, distinguish product outcomes, safety/correctness invariants, external constraints and implementation choices. Compare the simplest credible versions of each approach against the same required outcomes, not against one candidate's internal architecture. An existing package, protocol, lifecycle, runtime or abstraction is not itself an outcome; assess the actual consequence of changing it, including migration and operating cost.
2. Establish the ordinary professional baseline **before selecting a material mechanism or asking the owner to choose one**. Actively research current upstream documentation, supported releases, exact applicable version APIs/source, established standards and representative maintained real-world implementations where accessible. Identify actual ordinary usage, file/module organization, integration code and operational shape, not just a list of libraries or abstract patterns. Match the project's real requirements, scale and operating model, not an imaginary hyperscaler. For a material capability, search for credible maintained dependencies and their combinations, including native configuration and extension points of the selected stack. Do not reject them from memory, preference, an inherited decision or requirements copied from the incumbent's internals. Popularity alone is not fitness and native APIs do not automatically guarantee our application invariants. Compare incumbent and challenger on the same requirements and evidence basis. When several credible choices remain and their material suitability is not established by directly applicable evidence, perform bounded provider-free specimens with the real applicable versions, realistic integration and discriminating positive and adverse cases before recommending a selection. Reuse relevant qualified evidence rather than repeating experiments; document a concrete access/permission blocker and the smallest needed check if execution is unavailable. No claim of experimental proof without execution; no unsupported material selection or custom substitute to evade missing evidence.
3. Prefer ordinary native framework/SDK composition, then an established compatible maintained library or coherent combination of libraries, then the smallest sufficient local implementation for residual requirements. **Ordinary product/application code is not an exception**: pages, components, request handlers, domain rules, persistence queries and readable functions that express our actual product should be written in recognizable idiomatic patterns, using the existing owners and native extension points. A bespoke replacement for a general-purpose capability is a last resort, not the default starting point; justify it only after the credible maintained alternatives have been investigated and materially uncertain fit tested under step 2. Compare maintenance, support, security, license, dependency closure, integration/upgrade cost, readability and operational behavior, including the cost and shape of our own code. Prefer a few plain functions or modest duplication over premature packages, interfaces, generic abstractions and configuration systems. Do not install a library merely to replace trivial readable code. Show representative source/composition and target paths at material decisions so a practicing engineer can recognize how the system is built.
4. For a material departure or recommendation to retain custom machinery, state the specific residual requirement or material trade-off, the simplest credible conventional candidates considered, the concrete failure/shortfall and evidence, the smallest sufficient exception, its ownership and maintenance cost, and how to remove it when no longer needed. If decisive evidence is missing, keep the affected comparison unresolved and identify the smallest useful discriminator rather than assert necessity. Use the existing Design/decision or Change record and applicable owner authority; no new artifact or gate. A dependency patch is an exception: prefer supported configuration or a compatible maintained upstream fix, and justify exact scope and regression evidence before selecting a narrow correction. Do not work around a demonstrated safety gap by deleting the guarantee.
5. Apply the deletion test to each material custom mechanism: what required behavior fails if this is removed and native behavior is used? If nothing material fails, recommend removing the mechanism and obtain owner approval before adopting that change. Complexity created solely to support other unnecessary complexity is not a valid justification. Rejection of one alternative does not establish the necessity of the incumbent's individual mechanisms. If the conventional approach fits awkwardly because of our own plans, accepted architectural choices or existing internals, challenge those constraints and raise a simpler alternative rather than accumulate compatibility layers; do not change the direction without owner approval. Preserve real adopted contracts, safety and data; changes to accepted authority require their normal approval. A professional reviewer should recognize the resulting application without learning a project-specific framework.

## Checklist for planners, workers and reviewers

Answer each in the plan, handoff or review; any "no" is a finding.

- Does every changed app file only run, route, host, configure or compose, with the real logic in a package?
- Does each new directory/package/file contain real code now, under a name from the fixed vocabulary?
- Is each new dependency edge downward, declared and through a public `exports` entry?
- Is there an industry-standard or existing-owner path that was used instead of a bespoke mechanism?
- For the worker: is intake bounded, shutdown ordered, and business logic injected from a package rather than written in the app?
- For web/api: does a page only mount a screen from a `web/*` package, and a controller only authorize → parse → delegate → map?
- For UI: is the screen in a `*-web` package that reaches the backend over HTTP and imports only the browser-safe schemas of the server package?
- Does the code follow the binding (B) and default (D) conventions of the matching stack file ([web](stack-web.md), [data](stack-data.md), [server](stack-server.md)), with any D deviation explained?

Mechanical backstops: ESLint architectural restrictions, `pnpm repo:module-graph`, `pnpm repo:code-health --base <ref>`, the package `exports` map. Passing them is necessary, never sufficient; this checklist is a source-review obligation.

## Changing these laws

A law changes only by an explicit owner decision recorded here, with the dossier or Change that justified it. A design may *propose* an exception for a specific app or package; until ratified, the law holds. Unratified guidance in design dossiers never overrides this file.
