# Foundation renewal | independent architecture assessment pass 04

**Standing:** independent professional architecture assessment, 2026-12-03. Read-only. Bound to `DenisSkulovic/offscreen-rpg` main `fd15ceb616333ce7470de52963939d801e5bfbc6` (equal to `origin/main`, clean tree). Reviewer: Claude Code (Opus 5.5) with three read-only investigation subagents. This is a review verdict, not ratification, readiness, commission or live authority.

**Independence:** no previous committee pass, closure, `REVIEW.md`, session entry or evidence receipt was opened by the reviewer or subagents. Design READMEs that mention earlier grades in passing were read for their selected contracts only; those judgments were ignored.

**Scope:** the nine foundation designs under `work/designs/open/` (web-app-foundation, api-app-foundation, worker-pod, temporal-runtime, authn, observability, database-foundation, application-deployment, development-environments) and their integration with source, manifests, tooling and infrastructure.

## Summary

The selected **application** stack is conventional and correct: Next.js standalone, NestJS, Better Auth, pg + Drizzle, direct Temporal SDK use, Pino + OTel, one Helm chart with Gateway prefix routing. Most of the nine designs are retirement-first, and what they retire deserves retirement.

The disproportion is in what they keep and what is outside their scope. Product source (`apps/` + `packages/`) is about 84k lines; hand-written platform and tooling (`infra/` excluding vendored YAML, `tools/`, `scripts/`) is about 273k lines; design and process prose (`work/`, `docs/`, `.agents/`) is about 3.8 MB. INFRA E1 states "Keep existing Kind clusters and platform Helm releases"; DEV states "Preserve SQL executor/live adapter/reconciler, S3 tenant…" and "No unrelated tooling audit". The remaining designs surround ordinary steps with custody, fencing and proof ritual.

**Overall:** recommend building the application layer, simplified. Do not approve INFRA-D01 or DEV-D01 as designed.

## 1. Independently derived conventional baseline

From official documentation fetched during this review (see Research):

| Concern | Conventional baseline |
| --- | --- |
| Web | Next.js `output:"standalone"`, official 3-stage Dockerfile, `turbo prune`; dev-only `rewrites()` to the API; Gateway/Ingress routes `/api` in production |
| API | `main.ts` + `AppModule`, `ConfigModule` with Zod, `enableShutdownHooks`, `@nestjs/terminus`, `nestjs-pino`, helmet, `@nestjs/swagger` |
| Auth | One Better Auth instance in a package with the Drizzle adapter; Nest via the Better Auth–referenced community module `@thallesp/nestjs-better-auth` or a plain `toNodeHandler` mount; `auth.api.getSession`; `trustedOrigins` / `trustedProxies` |
| DB | `new Pool()` → `drizzle()`; committed `drizzle-kit generate` SQL; one migration Job per release (Helm pre-upgrade hook or CI step) |
| Temporal | `NativeConnection` + `Worker.create` + `worker.run()` (SDK handles signals); self-hosted server via the official chart only with a reason, Temporal Cloud usual for small teams |
| Observability | OTel SDK per process → OTLP → one Collector → Grafana/Loki/Tempo/Prometheus; `instrumentation-pino` for correlation |
| Deploy | One application chart plus third-party charts; CI-built images; GitOps when there are several environments |
| Local dev | Compose (Postgres, `temporal server start-dev`, Collector) with host `pnpm dev` (Next docs advise native `next dev` on Windows/macOS); per-worktree Compose project name or namespace plus port offsets; Kind + Tilt only when Kubernetes parity matters |
| Typically absent | Bespoke deploy/dev/bootstrap CLIs, custom migration runners, custody/lease systems, per-service readiness frameworks, infrastructure without consumers |

## 2. Comparison with the selected architecture

| Design | Matches baseline | Departs from baseline |
| --- | --- | --- |
| WEB-D01 | Standalone output, dev-only rewrite, Gateway prefix, native health, deletes `proxy.ts` / `web-profile.ts` | Exact-equality URL validator; release rewrite verifier; separate `authn-web` package for one screen, needing wiki/affected-check tooling edits to activate |
| API-D01 | Native Nest bootstrap, `enableShutdownHooks`, `return503OnClosing`, Zod, helmet, generated OpenAPI | `AuthOperations` promise set with 10-per-pod 503 cap (RUNTIME.md:22-24); hand-written exact mount parser with HEAD/case/encoding negatives (HTTP.md:28); hand logger bridge rather than `nestjs-pino`; no Terminus although the architecture law names it |
| AUTHN-D01 | Keeps Better Auth, Drizzle adapter, GitHub-only, retires identity packages | ~116 KB of design for one OAuth provider; planned pnpm patch of `@better-auth/core` `dist/…/github.mjs` (E1-DRAFT:161); custom before-hooks for strict sign-out, `Location` validation, scope refusal; Host/proto rewrite; pins 1.7.29 while 1.7.5 is installed |
| WRK-D01 | Retires bespoke host (5-state bootstrap, health server, diagnostics, probe role) | Keeps an app whose `main` only refuses, with tests asserting the refusal |
| TMP-D01 | Deletes the wrapper; future consumers use the SDK directly | Deletion of an unused package gated on "no unsettled provider/spend obligation" confirmation |
| DB-D01 | Plain Pool + Drizzle; retires 614-line admission queue, transaction framework, `db-operations` (registry empty per its README), `db:baseline` | Migration wrapper (advisory lock, role/primary checks, ledger-prefix check, Git-base history guard); conditional Drizzle `session.cjs` patch; 30/50/20 connection envelope for a lab; drain for every upgrade including no-ops |
| OBS-D01 | One small Pino/OTel package, one Collector, standard ports, deletes `runtime-logging` | Custom guarded stdout destination from a blocked-pipe experiment; blanket refusal of auto-instrumentation; Kind NetworkPolicy enforcement proof; leaves 33.6k-line `infra/platform/observability` custody/readiness/artifact-history in place |
| INFRA-D01 | One chart, Gateway prefix routes, separate migration Job, nonroot pods | "Release" is a second Kind cluster on the same workstation; manual scale-to-zero, `kubectl create` Job, UID-fenced custody, stored-manifest five-object checks, operator recovery protocol (E1.md:47-54); retains all platform releases |
| DEV-D01 | Tilt Live Update, `tsc-watch`, Next HMR; retires session digest and per-edit image builds | Per-worktree slots with own namespace/DB/roles/bucket/Temporal namespace; registry + `flock` custody; two-slot connection budget; typed-confirmation destroy; Next/Nest dev servers inside Kind on WSL2; retains most of ~28.6k non-test tooling lines |

## 3. Unnecessary or disproportionate machinery

Hand-written line counts exclude vendored YAML; tests included unless stated.

- **Retained platform code:** `infra/platform/observability` 33,585; `object-storage` 12,971; `redis` 11,796; `postgres` 9,556; `rabbitmq` 4,695; `infra/verification` 39,557; `infra/environments` 17,943; `infra/monitoring` (Python host monitor) 13,730.
- **Infrastructure without product consumers:** no package or app depends on `amqplib`, yet RabbitMQ is installed with cert-manager and the Cluster Operator. Redis is consumed only by `tools/verification` (`@offscreen/cache` has no app consumer). SeaweedFS's consumer is `object-storage` via `document-versioning`, which has zero consumers. No design owns their retirement.
- **Dev tooling:** `tools/dev-environments` is 59,898 lines (28,596 non-test); `dev-lifecycle.mjs` alone is 4,090. The Tiltfile is 137 lines.
- **Prose versus governed code:** Web + API + AuthN dossiers and Changes are about 273 KB governing about 1,460 non-test TypeScript lines. The INFRA dossier alone is 190 KB.
- **Release procedure:** INFRA E1.md:47-54 for a single-workstation lab with no users, where `helm upgrade --install` with a pre-upgrade migration hook is the documented norm.
- **Patches:** the AuthN provider-timeout patch edits a vendor `dist` file. The Drizzle transaction faults rest on a fake injected client without real PostgreSQL (SDK-SEAMS.md:27-38): confirmed code paths, not reproduced failures. No `patchedDependencies` exist today.
- **Proof obligations out of proportion:** WRK "exact static stderr and empty stdout" for a refusal-only `main`; DEV's four-step two-slot acceptance scenario including destroy flows.

## 4. Genuinely justified custom mechanisms

- Separate migrate and runtime database roles; per-workload Secret injection.
- A PostgreSQL advisory lock around migrations (cheap, common). Ledger-prefix verification is defensible but optional.
- Client IP from the socket rather than trusting `X-Forwarded-For`; exact `trustedOrigins`.
- Not exposing unused Better Auth endpoints, preferably through native configuration (likely `disabledPaths`; existence in the installed version not verified) or a small allowlist, not a hand-written path parser.
- Server-side session revocation on sign-out, if native `signOut` really clears cookies while swallowing deletion failures; report upstream rather than maintain a local hook indefinitely.
- Log redaction and source privacy for player content and provider payloads.
- Idempotency and spend fences around paid provider calls, and existing transactional commit/publication fences (outside the nine designs, real).
- Worktree isolation if concurrent agents are a real requirement, via Compose project name or per-worktree database.

## 5. Findings

Classified under [review policy](../../../../../.agents/rules/review-policy.md#finding-severity-and-blocking). The binding [architecture law](../../../../../.agents/rules/architecture-boundaries.md) (prime laws 3–5, standard-first procedure) makes an undemonstrated bespoke mechanism around native tooling a High finding.

### High

- **H-1 (INFRA-D01, DEV-D01):** retain a bespoke local platform (~165k hand-written infra lines plus ~28.6k non-test dev tooling lines) and add custody protocols on top, with no demonstrated shortfall in Helm hooks, Compose or plain Tilt. The real driver (concurrent agent worktrees) can be met with simpler native isolation.
- **H-2 (programme scope):** RabbitMQ + cert-manager, Redis and SeaweedFS are installed, maintained and verified with no product consumer. INFRA keeps them; no design owns their retirement. Conflicts with laws 4–5. The "no unrelated tooling audit" boundary conceals it.
- **H-3 (INFRA-D01 release model):** a second "release" Kind cluster with manual drain, UID fencing and an operator recovery protocol substitutes for a real deployment target, building release machinery for an environment that does not yet exist.

### Medium

- **M-1 (API):** `AuthOperations` accounting and cap; hand-written mount parser; logger bridge instead of `nestjs-pino`; no Terminus.
- **M-2 (AUTHN):** vendor `dist` patch and four custom hooks; prefer upstream fixes, documented options or an HTTP-level timeout.
- **M-3 (DB):** conditional Drizzle patch on fake-client evidence; reproduce against real PostgreSQL or drop.
- **M-4 (OBS):** guarded stdout destination, blanket refusal of auto-instrumentation, Kind NetworkPolicy proof obligation.
- **M-5 (DB/INFRA):** 30/50/20 connection envelope and drain-for-every-upgrade, sized for a lab without load.
- **M-6 (requirements):** heavier than convention for a 1–3 person team: screens mandatory in capability `-web` packages with ~30-line pages; role-switched faceless worker host; Web reading session only via `/api/me` rather than Better Auth's Next integration.
- **M-7 (documentation):** designs are dense and cross-gated to the point of impeding human comprehension; e.g. Web A1 PLANNER-BLOCKED on DB, AuthN, DEV and INFRA proofs.

### Low

- **L-1 (WRK):** refusal-only `apps/worker` skeleton; delete until a real workload exists.
- **L-2 (TMP):** spend-obligation gate on deleting an unused package.
- **L-3 (AUTHN):** 1.7.5 → 1.7.29 version jump not planned as a distinct step.

## 6. Verdicts

| Design | Verdict |
| --- | --- |
| WEB-D01 | Accept with simplifications (M-6; validator/verifier excess) |
| API-D01 | Accept core; simplify (M-1) |
| AUTHN-D01 | Accept library and package; reduce patches and hooks to evidenced minimum (M-2, L-3) |
| WRK-D01 | Accept (L-1) |
| TMP-D01 | Accept |
| DB-D01 | Accept native runtime; trim migration ceremony and patch (M-3, M-5) |
| OBS-D01 | Accept app-side package; INFRA must retire collector machinery (M-4; part of H-1) |
| INFRA-D01 | **Not acceptable as designed.** Chart and Gateway acceptable; release model and platform retention not (H-1, H-2, H-3) |
| DEV-D01 | **Not acceptable as designed.** Replace slot tenancy with Compose/host dev or plain namespace-per-worktree Tilt (H-1) |
| **Overall** | Application layer conventional: recommend. Foundation programme disproportionate: do not approve. |

## 7. Recommendation

Construct the application architecture, reduced to the baseline in section 1; a professional reviewer would recognize it immediately.

Do not construct the surrounding platform as designed. For a 1–3 person project with no deployed users:

- delete RabbitMQ, Redis, SeaweedFS and their operators until a feature needs them;
- move local development to Compose plus host `pnpm dev`, with one project name or database per worktree;
- use the Temporal dev server locally;
- make "release" an ordinary chart with a pre-upgrade migration hook, deployed to a real (even small) target when one exists;
- retire most of `infra/verification`, `infra/monitoring` and `tools/dev-environments` rather than reconciling them.

The designs' retirement-first direction is right; it stops short at the platform layer, where most of the cost is.

## Research, evidence and limitations

- **External research** (fetched by a subagent): Next.js deploying, self-hosting, rewrites, OpenTelemetry, `with-docker` example; Turborepo Docker guide; NestJS lifecycle, Terminus, configuration, OpenAPI, helmet; `nestjs-pino`; Better Auth Next.js, NestJS, Drizzle adapter, security, database docs; Temporal worker process, TypeScript observability, samples-typescript, helm-charts, self-hosted deployment and production checklist; Drizzle get-started and migrations; Helm chart hooks; Argo CD Helm; OTel Collector Helm chart and zero-code JS; Grafana Collector docs; Tilt choosing clusters, Node example, CLI/API; Docker Compose project names; CloudNativePG; RabbitMQ operator; cert-manager Helm.
- **Not verified externally:** Temporal self-hosting prevalence; Helm/GitOps prevalence; CNPG backup/PITR; kube-prometheus-stack; `pino-opentelemetry-transport`; Better Auth transaction enrolment; Better Auth `disabledPaths` in the installed version.
- **Direct reading:** all nine design READMEs, INFRA `E1.md`, DEV `README.md`, OBS `E1-DRAFT.md`, architecture law, review-policy severity table, root `README.md`, `package.json`, `pnpm-workspace.yaml`, apps/api source listing.
- **Via investigation subagents with reviewer spot-checks:** Web, API, AuthN, Worker, Temporal and DB dossiers and source. Spot-checked: RUNTIME.md:22-24, authn E1-DRAFT:111 and :161, `packages/foundation/db/src/connection/admission.ts` (614 lines, `maxQueued`), `tools/db-operations/README.md` empty registry.
- **Line counts:** `git ls-files` + `wc -l`, including comments and blank lines; production/test split by path heuristic.
- **NOT RUN:** no builds, tests, renders, cluster, database or network operations against project resources. Runtime behavior unobserved.
