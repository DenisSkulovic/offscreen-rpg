# Foundation renewal | independent architecture committee, pass 02

**Custody record (not part of the verdict):** persisted by the reviewer under owner authorization of 2026-12-03 for documentation-only persistence. The verdict below is the complete report delivered in the review conversation, reproduced unchanged. It remains bound to its reviewed baseline `40dd4c6d49c17ef2221b31e429077a9dc23fca0f`; it is not rebound to any later revision at which it is committed, and it does not record subsequent coordinator adjudication. Scope: joint final sanity review of WEB-D01, API-D01, WRK-D01, TMP-D01, AUTHN-D01, OBS-D01, DB-D01, INFRA-D01 and DEV-D01 as one proposal. Role: independent reviewer (non-author). Conclusions were formed before reading [pass 01](pass-01.md), then reconciled against it in section F. Verdict state: analysis completed, verdict delivered, verdict persisted; owner ratification separate; no implementation commissioned.

---

# Foundation architecture committee: final sanity review

**Reviewed revision:** `main` = `origin/main` = `40dd4c6d49c17ef2221b31e429077a9dc23fca0f`, clean working tree, read 2026-12-03. Other worktrees were not touched.

**Scope:** the nine designs WEB, API, WRK, TMP, AUTHN, OBS, DB, INFRA and DEV, as currently selected: WEB `E1-DRAFT`, API `RUNTIME`/`HTTP`, WRK `FIRST-WORKER`, TMP `DESIGN`, AUTHN `E1-DRAFT`, OBS `E1-DRAFT`, DB `E1-DRAFT` (iteration 07/08), INFRA `E1`, DEV `README`. I also read the construction registers, the surviving source and manifests, and the architecture laws and severity policy.

**Method:** I formed my conclusions first. Three read-only subagents took source inventories with no access to the previous verdict. Only after that did I read `pass-01.md`.

**Nothing was changed.** No source, design or Change records were edited; no installs, builds, tests, renders, deployments or commits. Runtime behaviour is **NOT RUN**: every statement about installed or native behaviour below comes from the designs or from reading source.

---

## A. Executive verdict

| Question | Answer |
|---|---|
| Is the combined architecture fundamentally sound? | **Yes, for the application tier.** Three thin apps, capability packages, Better Auth with the Drizzle adapter, one pg Pool, a migration Job, Pino + OTel → Collector, and Gateway prefix routing are all correct and mainstream. |
| Is it recognizably mainstream? | **App code: mostly. Development and release tooling: no.** |
| Maintainable by experienced engineers? | The apps and packages would be. The dev/release platform would not: it is about 105k lines of custom orchestration code, and the designs keep and re-specify it. |
| Is the risk of another generation of vibecode acceptably low? | **Low for apps and packages. High for DEV and release.** Moderate for the AuthN edge, which adds three dependency patches and several transport add-ons. |
| Could the owner start ordinary product development comfortably? | **Not yet.** A feature itself is ordinary to write. Running it locally is not: each API edit means a full image rebuild and a Recreate, schema changes need a stop/migrate/restart under slot locks plus a migration digest baked into the image, and E1 has no cleanup verb. |
| Ready to move toward ratification | WEB, API (host), AUTHN (core), OBS, DB (runtime direction), INFRA (chart, Collector and deletions), WRK as retirement only. |
| Needs correction | **DEV-D01** (whole scope), the **INFRA release lifecycle**, and **TMP retirement** (blocked on one owner decision about legacy harnesses). |

**Bottom line:** the application architecture is good enough to build. The obstacle is not in the nine apps-and-packages designs. It is that DEV and INFRA still treat roughly 100k lines of inherited custom orchestration as something to keep, rather than something to replace with plain Tilt, Helm and Kind.

---

## B. Design scorecard

**Measured facts:**
- **Designs:** about 860 KB of prose across the nine dossiers; 18 Change records; 180 commits since 2026-12-02.
- **Current apps (source lines):** API 561, Web about 650, Worker 711.
- **Current foundation packages and tools:** `@offscreen/db` about 2.7k; `runtime-logging` about 855; `temporal-runtime` 466 source plus 3.2k test/verification.
- **Custom orchestration:** `tools/dev-environments` 59.9k (28.6k source); non-test `.mjs` in `infra/` 76.6k; `scripts/repo-tools` 38.9k; `tools/verification` 20.3k; `infra/verification` 41.2k.
- **Dependency patches:** none today; the designs would add three.

All grades below are my judgments.

| Design | Convention | Native use | Dependencies | Simplicity | Readability | Ownership | Coherence | Correctness | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| WEB | Good | Good | Good | Fair (rewrite marker + manifest guard) | Good | Good | Good | Good | **Ratify**, Medium simplification |
| API | Good | Good (`enableShutdownHooks`, `setGlobalPrefix`, `toNodeHandler`) | Good | Fair (`AuthOperations`, literal-path admission) | Good | Good | Good | Good | **Ratify host**; Medium items |
| WRK | Good direction | Good (native signals) | Good | Fair (signal-latch and late-create proof with no workload) | Good | Good | Good | Good | **Ratify as retirement-only** |
| TMP | Good direction | Good | Good | Fair: keeps a package with zero production consumers | Fair | Blocked on Agents/Models/verification owners | Fair | Good | **Correction** (owner decision) |
| AUTHN | Core good | Core good | **Three new patches** | Fair | Fair (48 KB) | Good | Good | Good; strict sign-out justified | **Ratify core**; Medium items |
| OBS | Good | Good | Good | Good (one small custom destination) | Good | Good | Good | Good | **Ratify** |
| DB | Runtime good; migrations heavy | Good | Patch (owner-settled) | Fair | Fair | Good | Fair (DEV schema gate) | Good | **Ratify runtime**; migration Medium |
| INFRA | Chart good; release custom | Fair | Good | Poor for release lifecycle | Poor (30 KB) | Good | Good | Release upgrade undefined | **Ratify chart/Collector; correct release** |
| DEV | Poor | Poor (Tilt wrapped, `tilt down` forbidden) | n/a | Poor | Poor | Clear but huge | Couples DB/INFRA/API builds | Isolation goal valid | **Correction** |

---

## C. Remaining findings

### N-01 · HIGH · DEV-D01 keeps a custom dev-orchestration platform instead of ordinary Tilt
**Designs:** DEV (primary), DB iteration 08, INFRA (shared image/schema gate).

**What DEV-D01 still requires:**
- a host-local `owners.json` registry under flock
- PID plus Linux start-tick process identity, pending-admission records and namespace-UID verification
- a 1536 MiB memory preflight and a three-slot connection-admission scheme
- "park" by scaling Deployments to zero, with `tilt down` forbidden
- a SHA-256 migration-input digest passed as a Docker build ARG, so the API image build fails when the schema has changed
- a `mkdtemp` snapshot of the migration tree with before/after inventory comparison
- status built from UIResource/ImageMap queries
- no destroy verb in E1

It explicitly keeps the v2 `lease`/`processIdentity`/`resourceUids` compatibility fields. Under the inherited code base this remains a 59.9k-line subsystem; for example, `dev-lifecycle.mjs` is 4,090 lines and `dev-environment-session.mjs` is 2,237. The Tiltfile currently refuses to run directly ("do not run tilt up directly").

**Consequences:**
- **A slow edit loop.** Every API edit is a clean image build, a Kind load and a Recreate. The last recorded run took 254.7 s to start, 212.5 s of it on build and distribution. That is with the old loader, but nothing in the design measures the new path.
- **A heavy schema change.** It means stop, then a guarded host migration under the slot lock, then a fresh digest, then a rebuild.
- **Coupling.** DB, INFRA and DEV are tied together through the digest ARG.
- **Circular gates.** Two-slot native qualification, Temporal capacity evidence and SeaweedFS reader reconciliation sit before any simplification, so the old path remains in place indefinitely.
- **Law conflict.** This breaks law 3 (Tilt already provides resource lifecycle, `tilt down`, live update and status) and law 4.

**The real requirement:** two or three worktrees each get an isolated namespace, database and role, bucket and Temporal namespace. Starting must never mutate another slot. Isolation is legitimate.

**Conventional alternative:**
- One Kind cluster. A small `pnpm dev` script (a few hundred lines) derives `dev-N` from a tiny lockfile map, idempotently provisions the tenant (`CREATE DATABASE`/role, bucket, `temporal operator namespace create`) and runs `tilt up --namespace`.
- The Tiltfile uses `helm()` for the app chart and `docker_build` with `live_update`:
  - Web: `next dev` with HMR.
  - API: `nest start --watch` or `tsc -w` plus `node --watch` inside the container, with source sync. If graceful-child behaviour worries the owner, an API restart on edit is acceptable, but not a full image rebuild.
- Migrations are a Tilt `local_resource('db-migrate', 'pnpm db:migrate', deps=[migrations dir])`, with `resource_deps` making the API wait on it.
- `tilt down` stops. `pnpm dev:destroy` drops the tenant after confirmation.
- Status is the Tilt UI.

**Why this is better:** every step is documented Tilt, Helm or Postgres behaviour. It removes about 25k source lines plus their tests. Within one developer's own Kind cluster the residual risk is low: the worst case of a lost lock is one slot restarting another slot's Tilt. Per-slot credentials keep data isolation.

**Remove:** the digest gate, process-identity custody, pending admission, park semantics, the `compile-watch`/`generation`/`launch-loaded` runtime, the D08 zero-barrier and journals, and the image fingerprint loader.

**Retain:** per-slot tenant isolation and credentials, the context assertion, and a simple refusal when the database connection budget is exhausted (let Postgres refuse).

**Owner:** DEV (with DB and INFRA dropping iteration 08 and the digest ARG).

**Blocks:** DEV construction, and any Change that edits `tools/dev-environments`, the Tiltfile or the dev Dockerfile. It **does not block** app and package source construction, which can be qualified with host `pnpm --filter … dev` and integration tests.

### N-02 · HIGH (release lab only) · INFRA release lifecycle cannot deliver a second version
**Design:** INFRA E1 "Native Helm release" steps 1–5 and RELEASE.

**What it selects:**
- `helm install` only: no `upgrade`, no `--atomic`.
- Exclusive operator custody, with recorded UIDs checked before uninstall.
- A separate `kubectl create` migration Job with a 330 s observation, kept after success.
- "A subsequent fresh install requires separately authorized retirement of the retained successful Job and fresh DB admission".

The custom release tooling it keeps (`stack.mjs`, `edge-route-lock.sh`, `ensureReleaseGenerationImage`, `kind-image-loader.mjs` at 1,257 lines, `infra/environments` at about 18k lines) is not scoped for deletion beyond the named transition files.

**Consequence:** the contract for delivering release N+1 against the same database is undefined. Every deployment becomes an authorized uninstall/reinstall ceremony. That is not release-shaped and leaves an essential contract undetermined (policy: HIGH).

**Requirement:** repeatable, migration-first, verifiable deployment to a private lab.

**Conventional alternative:**
- `helm upgrade --install offscreen-app … --wait --timeout 5m`.
- The migration Job runs as a Helm `pre-install,pre-upgrade` hook with `hook-delete-policy: before-hook-creation` and `backoffLimit: 0`, or as a CI step before the upgrade (`kubectl apply` of a Job named per revision, then `kubectl wait --for=condition=complete`).
- `kind load docker-image` with immutable tags.
- Helm history plus `helm rollback` for app objects. Database rollback stays forward-only.

**Retain:** the context guard, separate DDL and DML credentials (an improvement since pass-01), the DB advisory lock and digest-pinned images.

**Delete:** the UID-fenced custody protocol, install-only policy and the custom image loader, after the plain path is proven.

**Owner:** INFRA. **Blocks:** the release-lab activation scope only. Chart, Collector and deletion work proceed.

### N-03 · HIGH · TMP retirement is held hostage by dormant AI verification harnesses
**Designs:** TMP §3 and §5, WRK §1, DB CONSUMERS.

**Facts:**
- `@offscreen/temporal-runtime/client` has **no consumers** outside its own package.
- `host.ts` is used only by the probe role, `packages/ai/agents/verification/qualification.mjs`, `tools/verification/suites/packages/inference/native-cases.mjs` and the smoke runner `infra/verification/smoke/temporal/qualify.mjs`.
- TMP states that "AGT and Models … owner dispositions are the remaining material blockers", and proposes keeping `createCustody`/`verifyEndpointNamespace` in a new test-only module.

**Consequences:**
- A foundation retirement cannot become Ready while dormant AI packages' qualification harnesses remain undecided.
- The proposed result keeps a package with zero production consumers (laws 4 and 5).

**Requirement:** the foundation needs only the native SDK. When the API first starts a workflow, it needs a `Client` provider.

**Conventional alternative:**
- Make the owner decision now: retire the historical Agents/Models qualification harnesses and inference native cases together with the host. Git keeps them.
- Delete `packages/foundation/temporal-runtime` entirely.
- When the first workflow starter appears, add a Nest provider of about 10 lines: `Connection.connect({address})` → `new Client({connection, namespace})`, closed in `onApplicationShutdown`.
- Drop the namespace-REGISTERED assertion unless a real consumer needs it; a misconfigured namespace fails on first call anyway.

**Owner:** the owner (decision), then TMP and WRK. **Blocks:** TMP-04 only.

### N-04 · MEDIUM · Auth HTTP edge rebuilds what Better Auth and Express already provide
**Designs:** API HTTP §3, RUNTIME §3; AUTHN §6a.

**What is proposed:**
- three positively mounted SDK routes with literal raw-path, method, media-type and encoding checks before the parser
- an API-side exact-Origin check duplicating Better Auth's origin/CSRF middleware
- Host and forwarded-proto rewriting from `APP_ORIGIN`
- a private `x-offscreen-client-ip` header
- `AuthOperations`, a pending-promise set with a cap of 10 per pod and 503 when full
- a statement that "future real DB/provider routes require explicit intake/settlement at their owning operation before activation", which puts an obligation on every future feature

**Facts:**
- Better Auth 1.7.5 natively supports `disabledPaths` (checked in installed `dist/api/index.mjs:166`), `trustedOrigins`, a static `baseURL`, `advanced.ipAddress.ipAddressHeaders` and database rate limiting.
- `pg` `Pool.end()` waits for checked-out clients to be released.

**Consequence:** none of this is unsafe, but it is the main remaining custom surface in the apps, and it creates a recurring obligation for every new endpoint.

**Conventional alternative:**
- `app.use('/api/auth', toNodeHandler(auth))` mounted before the body parser, with email/password off, GitHub only, `disabledPaths` for anything not wanted and `trustedOrigins: [APP_ORIGIN]`.
- `advanced.ipAddress` set to the gateway-set `x-forwarded-for` with Express `trust proxy` set to the single Traefik hop. A shared bucket in the private lab is acceptable.
- Pool `max` plus `connectionTimeoutMillis` provides bounded intake.
- Delete `AuthOperations` and the "future routes need intake accounting" rule.

**Retain:** the strict sign-out hook (owner-settled, about 20 lines, native APIs), the scope-refusal hook (about 10 lines), `onAPIError.throw` with a safe 500, and `logger.disabled`.

**Owner:** API and AUTHN. **Nonblocking.**

### N-05 · MEDIUM · Three dependency patches introduced into a patch-free repository
**Designs:** DB §3; AUTHN §6a.1, §6a.3 and §7.

| Patch | Fixes | Evidence |
|---|---|---|
| `drizzle-orm@0.45.2` session CJS/ESM | BEGIN-failure leak, masked errors, ROLLBACK-tag commit | Real but narrow |
| `better-call@1.4.6` request adapter | Raw error from a header-setter fault | Artificial fault; "external reachability NOT demonstrated" |
| `@better-auth/core` GitHub provider | 5 s `AbortSignal` per provider fetch | Real stall scenario |

**Consequences:**
- Patch assets must appear in every frozen-install context: dev Dockerfile, pruned release context, CI.
- They are pinned to exact versions, which blocks routine upgrades.
- The image-closure tests that DEV and INFRA cite exist partly because of them.

**Recommendation:**
- Drop the better-call patch (speculative).
- For drizzle: the owner chose "stable-first patch", so I do not reopen it on taste. I raise it again only because, counted across all designs, the cost is now three patches plus closure machinery. Prefer: report upstream, accept for E1 where Better Auth is the only transactional consumer, and revisit when a financial consumer returns.
- Keep the GitHub timeout patch only if the owner wants it. Otherwise accept that a stalled GitHub ties up one request until TCP timeout. No pool connection is held, because no transaction spans provider I/O.

**Owner:** owner decision with DB and AUTHN. **Nonblocking.**

### N-06 · MEDIUM · Worker reconstruction with no workload, plus a signal-race proof programme
**Design:** WRK §2, §3 and §6.

**What is proposed:** a stop-intent signal observer; late-connect and late-create checkpoint instrumentation in a test-only subprocess SDK factory; a three-endpoint health server; native options fixed at 17.5 s and 28 s; `main.ts` that refuses by design.

**Fact:** a SIGTERM before `Runtime.install` uses default process termination. No durable resource exists at that point, so dying is correct behaviour.

**Recommendation:**
- WRK-01 becomes deletion of the probe role, `bootstrap.ts` state machine, diagnostics and the TMP dependency.
- Keep a native `main.ts` of about 40 lines (`NativeConnection.connect` → `Worker.create` → `run` → `close`) plus one fixture integration test (complete, SIGTERM drain).
- Defer the late-create probes and the health server until the first real role.

**Owner:** WRK. **Nonblocking.**

### N-07 · MEDIUM · Web rewrite configuration carries artifact-marker machinery
**Design:** WEB D2 and D3.

**What is proposed:** a `WEB_API_REWRITES` switch, a baked `WEB_REWRITE_ORIGIN` marker that must equal the runtime URL, phase-matrix validation, and a manifest guard over `routes-manifest.json`/`required-server-files.json` (`verify-production-rewrite.mjs`, keeping the old `local-compat`/`release-edge` names). It is a big improvement on `web-profile.ts` and `proxy.ts`, but still more than needed.

**Conventional alternative:**
- `rewrites` returns the `/api/:path*` rule only when `phase === PHASE_DEVELOPMENT_SERVER`, or when an explicit `API_DEV_PROXY_URL` is set.
- `API_INTERNAL_URL` is Zod-validated as a URL for SSR.
- The release build never sets the dev variable.
- One unit test asserts that the release config has no rewrites.

**Owner:** WEB. **Nonblocking.**

### N-08 · MEDIUM · Migration tooling exceeds Drizzle Kit for a single-migration history
**Design:** DB §5. **Source:** `migrations/{journal,applied-ledger,runner,diagnostics}` about 480 lines; `review-change.mjs` 613; `check-schema`/`check-history`; `tools/db-operations` 7.7k with empty registries. The migrations folder lives in `packages/foundation/db` while `drizzle.config.ts` lives in `tools/db-migrations`.

**Conventional alternative:**
- One `drizzle.config.ts` next to the migrations folder.
- `drizzle-kit generate` and `drizzle-kit check` in CI.
- The Job runs `migrate(db, {migrationsFolder})` inside `pg_try_advisory_lock`, about 30 lines.
- Delete `tools/db-operations` (no registered operations) and `review-change.mjs`.
- An append-only history check against the merge base is a reasonable small CI guard.

**Owner:** DB. **Nonblocking.**

### N-09 · MEDIUM · Legacy estate outside the nine designs
**What remains:**
- `commerce/usage` (17.2k source lines, tables not in the migration registry), `outbox` (0 consumers), `lab-support`, `story-persistence`, `storyteller-developer` (0 importers), `tools/inference-custody`
- D08 scripts (12.5k), `identity-interface` (0 importers), `identity-persistence/terminal-auth`
- `infra/monitoring` (13.7k), the RabbitMQ and Redis installers and smoke tests with no app consumer
- broken root scripts (`test:longform`, `admin:bootstrap-staff`)
- `Dockerfile.services` referencing the nonexistent `apps/game-authority`
- a release env-shim allowlist that is out of step with the current configuration

DB-D01 already selects dormant-consumer retirement, which is correct. The rest needs one separate demolition Change, not a design.

**Owner:** the owner, then a coordinator. **Not a foundation blocker**, except where N-03 depends on it.

### N-10 · MEDIUM · Design documents do not converge (pass-01 F-11, now worse)
- 860 KB of designs, against about 85k words at pass-01.
- About 20 `FROM-*-CHATGPT.md` counterpart files.
- Most paragraphs carry their own "not ratified / NOT RUN" disclaimers.
- The owner-briefing rule in `AGENTS.md` cannot be met on these texts.

**Recommendation:** after ratification, replace each dossier with a 1–2 page decision record (decision, tree, contracts, deletions, proof) and move the rest to history.

**Owner:** the coordinator. **Nonblocking.**

### N-11 · LOW · Timing values and health conventions
**Timing values:**
- Worker 17.5 s/28 s
- API 25 s drain target
- pod grace 30/45/60 s
- dev TERM 30+5 s and 40+5 s
- API readiness 10 s/6 s/1 against Web 5 s/2 s/2

**Health paths:** `/healthz/*` for API and Web, `/livez`/`/readyz`/`/startupz` for Worker.

**Recommendation:** Kubernetes probes and grace are the only outer bounds; use one health convention.

### N-12 · LOW · OBS guarded stdout destination
About 20 lines, backed by a comparison, but a blocked stdout pipe is not a realistic Kubernetes condition. Pino's default destination would do. Acceptable to keep.

---

## D. Native versus custom register

| Mechanism | Disposition | Native or mainstream replacement |
|---|---|---|
| `@offscreen/db` admission queue and transaction engine | **Delete** (already selected) | `pg.Pool` `max`/`connectionTimeoutMillis`; Drizzle `db.transaction` |
| Drizzle transaction patch | **Defer** (owner) | Upstream fix; accept for E1 |
| Migration journal/ledger checks, review tool, `db-operations` | **Simplify / delete** | Drizzle Kit `generate`/`check`; `migrate()` under an advisory lock |
| `runtime-logging` event catalog | **Delete** (selected) | Pino |
| Guarded stdout destination | **Retain** (small) or simplify | `pino.destination` |
| API `startApi` stages and watchdogs | **Delete** (selected) | `enableShutdownHooks`, `return503OnClosing` |
| `AuthOperations` set and cap | **Delete** | Pool bounds; HTTP server close; Kubernetes grace |
| Literal-path SDK admission, Host rewrite, IP header | **Simplify** | `toNodeHandler` + `disabledPaths`, `baseURL`, `trustedOrigins`, `advanced.ipAddress` |
| Strict sign-out hook | **Retain** (owner-settled; native APIs) | — |
| better-call header patch | **Delete** | — |
| GitHub provider timeout patch | **Owner choice** | Upstream request |
| Web profile/proxy | **Delete** (selected) | — |
| Web rewrite marker and manifest guard | **Simplify** | Phase-gated rewrite plus one config test |
| Temporal restartable host | **Delete** (selected) | Native `Worker` |
| `temporal-runtime` client and namespace check | **Delete; defer until a consumer** | `Connection.connect` + `Client` in a Nest provider |
| Worker bootstrap state machine and signal latch | **Delete** | SDK `Runtime` signals |
| Worker health server | **Defer** until a real role | Plain `node:http`, when needed |
| Dev registry, session, PID custody, admission, park | **Replace** | Small tenant script, `tilt up`/`tilt down` |
| Migration digest ARG, schema gate in image build | **Delete** | Tilt `local_resource` migrate + `resource_deps` |
| `compile-watch` supervisor | **Delete** (selected) | `next dev`; `nest start --watch` / `tsc -w` + `node --watch` |
| Kind image loader and fingerprint aliases | **Replace** | Tilt `docker_build` (dev); `kind load` (release) |
| Install-only Helm plus UID custody | **Replace** | `helm upgrade --install --wait` plus a migration hook or CI Job |
| `_helpers.tpl` JSON-document emitter (1,089 lines) and `render.mjs` | **Delete** (selected direction) | Plain templates |
| Collector synthetic and 4337 lanes | **Delete** (selected) | Standard 4317 |

---

## E. Integrated target

```text
                 ┌──────────────── Kind (dev: ns per worktree │ release: lab-edge) ─────────────┐
 Browser ──► Traefik Gateway ─┬─ /api/* ─► game-api :3001 (Nest/Express)                       │
                              │            ├─ /api/auth/* → toNodeHandler(Better Auth)         │
                              │            ├─ /api/me, /api/v1/* → Nest modules → packages     │
                              │            ├─ /healthz/{live,ready} (internal only)            │
                              │            └─ pg Pool ─► PostgreSQL (runtime DML role)         │
                              └─ /     ─► game-web :3000 (Next standalone)                     │
                                           └─ SSR: GET http://game-api:3001/api/me (cookie)     │
   migrate Job (DDL role) ─► PostgreSQL     [pre-upgrade hook or CI step]                       │
   game-worker (later) ─► Temporal (own namespace) ; activities → packages                      │
   api/web/worker ─OTLP gRPC 4317─► obs-collector ─► Loki / Tempo / Prometheus ─► Grafana        │
 dev: next dev rewrite /api/:path* → http://game-api:3001 ; release: no rewrites               │
                 └──────────────────────────────────────────────────────────────────────────────┘
```

```text
apps/
  api/src/{main.ts, app.module.ts, config/, health/, http/, modules/<capability>/}
  web/{app/, src/config/, src/server/session.ts, next.config.ts, instrumentation.ts}
  worker/src/{main.ts, roles/<role>.ts}          # when a real role exists
packages/
  foundation/db            # createDatabase(.db/.checkConnection/.close), migrations/, drizzle.config.ts
  foundation/observability # createLogger, startTelemetry
  platform/authn           # auth.ts, config.ts, session.ts, schemas.ts, db/tables.ts
  web/authn                # sign-in/account screens, auth-client
  domain/<capability>      # db/tables, db/queries, <feature>/, schemas/, workflows/, activities/
  web/<capability>         # screens
infra/workloads/chart      # plain templates + profiles; migration Job
Tiltfile                   # helm(), docker_build+live_update, local_resource(db-migrate)
scripts/dev.mjs            # slot → tenant provisioning → tilt up   (target size: hundreds of lines)
```

### Walkthroughs under the selected designs

**Scenario A: a protected campaign feature.**

What changes:
- a new `packages/domain/campaign` (tables, queries, operations, `./schemas`)
- one line in the migration registry, then `drizzle-kit generate`
- `apps/api/src/modules/campaign` (module, controller, reuse of `AuthGuard`, a Zod pipe)
- `packages/web/campaign` and a page mount in Web
- package tests

No edits to Gateway or the Next proxy are needed, which is good.

Friction:
1. The API rule that new DB routes need their own "explicit intake/settlement" accounting (N-04).
2. Repository tooling family lists (`affected-check`, `wiki-core`, `workspace-graph`, ESLint/module-graph) for each new package family.
3. The DEV schema gate for the migration (N-01).

Without those, this is ordinary feature work.

**Scenario B: a narrative-scene workflow.**

What changes:
- workflow and activities in the capability package
- a role in `apps/worker`
- `worker.enabled: true` in the chart, plus a Tilt resource
- a Temporal `Client` provider in the API

The selected native SDK path is good.

Friction:
1. With `temporal-runtime` and the agents/models harnesses retained, the engineer faces three Temporal-related packages of unclear standing (N-03).
2. Enabling the Worker reopens DEV capacity admission (the 30/50/20 connection envelope) and the WRK late-poll acceptance gate.
3. The spend guard has no home once `usage` retires. That is correct: a new spend design is a real requirement and must exist before any paid activity. It is not foundation friction.

**Scenario C: run and debug locally (designs as selected).**

`pnpm dev` does:
1. registry/slot resolution
2. slot lock
3. capacity admission
4. tenant provisioning
5. snapshot and migrate
6. digest capture
7. Tilt

After that:
- **Web edit:** HMR. Good.
- **API edit:** full typed image build, Kind load, Recreate (N-01).
- **Schema edit:** the API build fails until stop, migrate, restart.
- **Logs:** the Tilt UI. Central export stays disabled until qualified.
- **Stop:** park; `tilt down` is forbidden.
- **Cleanup:** no verb exists.

This is the main friction surface. With N-01 adopted, the same steps would be: `pnpm dev` → Tilt; edits hot-reload; migrations rerun as a Tilt resource; `tilt down`; `pnpm dev:destroy`.

---

## F. Reconciliation with pass-01

| Pass-01 | Status now |
|---|---|
| F-01 routing over four writers | **Resolved.** One Gateway prefix, one dev rewrite, API owns admission. |
| F-02 lifecycle rebuilt (API watchdogs, Worker `shutdownSignals: []`) | **Mostly resolved.** Native hooks and native signals. **Survives in smaller form:** `AuthOperations` (N-04) and the Worker signal latch and late-create probes (N-06). |
| F-03 dev tooling unowned | **Ownership resolved** (DEV-D01). **Substance not resolved:** DEV keeps and re-specifies the machinery and adds a migration digest gate (N-01). The pass-01 advice to use standard watch tooling was rejected for lack of evidence. |
| F-04 shared DB credential | **Resolved** (`game_migrate`/`game_runtime`). |
| F-05 parked Worker | **Resolved** (`worker.enabled: false`, absent). |
| F-06 Web profile/proxy | **Mostly resolved.** A smaller marker and manifest guard remain (N-07). |
| F-07 AuthN add-ons | **Partly.** Accepting native sign-out was rejected by the owner (settled; I agree the hook is small). The IP header, Host rewrite and literal admission remain. **New:** two more SDK patches (N-05). |
| F-08 dormant consumers | **Resolved in direction** (DB selects retirement). TMP's equivalent is still open (N-03). |
| F-09 Drizzle patch | **Owner kept it** ("stable-first"). Not reopened alone; included in the aggregate N-05. |
| F-10 OBS destination and lane | **Lane resolved** (standard 4317). The 4 KiB cap was removed; the destination was kept with evidence (N-12, Low). |
| F-11 over-slicing and prose | **Worse.** 860 KB of designs (N-10); Change records down from 22 to 18. |
| F-12 timings | **Partly resolved** (N-11). |
| F-13 Helm release | **Partly resolved.** `helm install`/`uninstall` adopted, but no upgrade and UID custody (N-02, raised to High because delivering N+1 is now explicitly undefined). |
| F-14/F-15 | Health convention still split (Low); metrics law **resolved**. |

**New since pass-01:**
- The DEV schema-digest gate coupling DB, DEV and INFRA (inside N-01).
- Three dependency patches (N-05).
- The 100-connection capacity-admission scheme for dev slots, an artefact of the multi-slot design (inside N-01).

**Not caught by pass-01:**
- The release lifecycle's undefined upgrade path.
- `temporal-runtime/client` having zero consumers.

---

## G. Construction recommendation

**Owner decisions needed (one sitting each):**
1. **Legacy retirement:** retire the Agents/Models qualification harnesses, the inference native cases, `storyteller-developer`, `outbox`, `usage`, `lab-support`, `story-persistence`, `identity-interface`, `tools/db-operations` and the D08 scripts. This unblocks TMP and simplifies DB.
2. **Dev target:** adopt the plain Tilt model in N-01 as DEV-D01's direction (multi-slot isolation kept; custody machinery dropped).
3. **Patches:** drop better-call; decide on the GitHub timeout patch; reconsider the Drizzle patch.
4. **Release:** `helm upgrade --install` plus a migration hook or CI Job as the E1 delivery contract.

**Can proceed toward ratification now** (Medium items recorded, not blocking): WEB, API host, AUTHN core, OBS, DB runtime, INFRA chart/Collector/deletions, WRK retirement.

**Blocking corrections:** N-01 (DEV), N-02 (release-lab scope only), N-03 (TMP retirement, via decision 1).

**Order and parallelism (about 7 Changes):**
1. **In parallel:**
   - **DB-1:** delete the engines and retire dormant consumers per decision 1.
   - **API-1:** native host; drop `AuthOperations` if N-04 is accepted.
   - **WEB-1:** H2 plus simplified config.
   - **INFRA-1:** plain templates, prefix HTTPRoute, Worker disabled, delete transition and authority code.
   - **TMP/WRK-1:** delete host, probe role, `temporal-runtime` and bootstrap; keep a minimal native `main.ts`.
2. **AUTH-1 (A1):** after API-1 and WEB-1; one coordinated Change that also activates `packages/web/*`.
3. **OBS-1:** after API-1 and WEB-1; independent of AUTH-1.
4. **DEV-1 (simplified):** can start after decision 2. It is the sole writer of the Tiltfile and the dev Dockerfile, and consumes the INFRA chart.
5. **INFRA-2 release path:** after AUTH-1.

**Single writer per shared file:** `pnpm-lock.yaml`/`pnpm-workspace.yaml` (AUTH-1), chart (INFRA), Tiltfile/dev Dockerfile (DEV), `Dockerfile.services` (INFRA).

**Proportionate proof:**
- AuthN against real PostgreSQL: first-login atomicity, provider uniqueness, revoked/expired → 401, DB outage → 503, sign-out revocation.
- Migration on an empty DB plus a concurrent-lock refusal.
- SIGTERM drain on the real API and Web images.
- No secrets in logs.
- `helm template` render tests.
- One owned-cluster smoke test.
- Two dev slots that are isolated.

Not needed: adversarial URL matrices, late-create signal races, capacity-admission fixtures or digest-race negatives.

**No further general review cycle is warranted.** The remaining work is four owner decisions and the N-01/N-02 corrections. N-01 and N-02 need a short revised DEV decision record and an INFRA release section, then a focused delta check, not another committee.

---

**Evidence limits:** nothing was installed, built, tested, rendered or run. Native behaviour claims rest on design text and source reading, apart from my one look at installed Better Auth source to confirm `disabledPaths`. Line counts come from `wc -l` on tracked files, collected by read-only subagents. The 254.7 s startup figure comes from the bootstrap runbook's historical record, not a new measurement.
