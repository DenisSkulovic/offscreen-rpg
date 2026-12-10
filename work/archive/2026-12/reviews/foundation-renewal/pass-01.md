# Foundation renewal | independent architecture committee, pass 01

**Custody record (not part of the verdict):** persisted by the reviewer under owner authorization of 2026-12-03 for documentation-only persistence. The verdict below is the complete report delivered in the review conversation, reproduced unchanged. It remains bound to its reviewed baseline `cde94792fe230ef98a98a73919fa576a9990454a`; it is not rebound to the later integration revision at which it was committed, and it does not record subsequent coordinator adjudication. Scope: joint review of WEB-D01, API-D01, WRK-D01, TMP-D01, AUTHN-D01, OBS-D01, DB-D01 and INFRA-D01 as one proposal. Role: independent reviewer (non-author). Verdict state: analysis completed, verdict delivered, verdict persisted; owner ratification separate; no implementation commissioned. Because no single dossier owns this cross-design review, it is stored under the design catalog using the committee `pass-NN.md` naming rather than inside one dossier.

---

# Foundation renewal: architecture committee report

**Baseline:** `main` = `origin/main` = `cde94792fe230ef98a98a73919fa576a9990454a`, clean working tree, read on 2026-12-03. I made no changes. Sibling worktrees were left alone.
**Scope:** the eight open dossiers under `work/designs/open/` (WEB, API, WRK, TMP, AUTHN, OBS, DB, INFRA), their counterpart offers and construction registers, `.agents/rules/architecture-boundaries.md`, and the surviving source they rely on.
**Standing:** this is an independent reviewer's verdict. It is not ratification and it grants no permission to build. To make it a formal record, a custodian has to save it unchanged.

---

## Part I: Executive verdict

**Is the combined architecture sound? Yes in substance, no in execution.**

- **What is right.** The technology choices and the app/package boundaries are mainstream and correct. Three thin apps act as composition roots. AuthN, DB and OBS live in packages. Better Auth is used natively with the Drizzle adapter, `transaction:true`, GitHub only and no plugins. There is one pg Pool per process, migrations run as a Job, and telemetry is Pino + native OTel → Collector → Loki/Tempo/Prometheus. The deletion choices are also right:
  - Temporal's restartable host
  - the DB admission/transaction/telemetry engines
  - `edge-transition.mjs` (2,076 lines)
  - `game-authority`, response-marker routes and the production probe workflow
  - OBS's event catalog and custom span processor
- **What is wrong.** Having removed the first generation of invented machinery, most designs add a second generation of smaller bespoke defences:
  - an API "auth-operation gate" plus a startup watchdog plus a shared stopping predicate
  - a hand-written Worker lifecycle that switches off Temporal's own signal handling and rebuilds it
  - a "parked" Worker state that dev tooling has to detect
  - an adversarial URL-normalisation matrix for a dev-only forwarder
  - a sign-out pre-hook and a home-made client-IP header
  - a pnpm patch to Drizzle's internals
  - a custom stdout destination with a 4 KiB record cap
  - a second Collector lane added next to a synthetic probe lane

  Each item is small and argued in good faith. Taken together, the result would still look AI-built.
- **What nobody owns.** The biggest inherited mass is not challenged by any design:

  | Tree | Lines |
  | --- | --- |
  | `tools/dev-environments` | ~59.9k |
  | `scripts/repo-tools` | ~37.7k |
  | `infra/verification` | ~36.0k |
  | `tools/verification` | ~20.3k |
  | **The three apps together** | **~1.85k** |

  WEB, API and WRK all plan edits to `tools/dev-environments`, but every one of them declares it out of scope.
- **The documents work against human ownership.** The eight dossiers come to ~68,000 words, plus ~17,000 words of construction proposals, to rebuild ~1,850 lines of app code. The prose is dense and qualified in nearly every sentence. Most decisions are held on counterpart acknowledgements that are themselves held. As written, the programme will not converge.

**Risk of rebuilding vibecode: moderate to high** if construction follows the text literally. It drops to low if the native-default simplifications in Part V are adopted.

**Ready to move toward ratification (once the noted simplifications are made):** DB-D01's runtime direction, OBS-D01's package, AUTHN-D01's core configuration, INFRA-D01's deletions and chart direction, WEB-D01's host H1/H2, and TMP-D01's retirement of the restartable host.

**Need correction before construction:**
- The routing/edge contract (WEB H3E/A1, API A1, AUTHN, INFRA Gateway)
- API runtime R1-01
- WRK-01, WRK-03 and TMP-01
- Any work that touches dev-slot tooling
- Release-acceptance claims, until the DB credential split exists

---

## Part II: Design scorecard (reviewer judgments, not measurements)

| Design | Mainstream usage | Source org | Simplicity | Ownership | Cross-design fit | Correctness / safety | Verdict |
|---|---|---|---|---|---|---|---|
| WEB-D01 | Good | Good | Fair (profile + proxy machinery) | Good | **Weak** (routing) | Good | H1/H2 can proceed; correct H3E/A1 |
| API-D01 | Fair | Good | **Weak** (gate, watchdog, predicate) | Good | Fair | Good | Correct R1-01 before construction |
| WRK-D01 | **Weak** (rebuilds SDK lifecycle) | Good | **Weak** | **Weak** (dev tooling) | Fair | Good | Rework to a minimal native Worker; defer activation |
| TMP-D01 | Fair | Good | Fair | Good | Good | Good | Ratify host retirement; drop the new `worker.ts` wrapper |
| AUTHN-D01 | Good | Good | Fair | Good | Fair | Good | Proceed after simplifying transport and sign-out |
| OBS-D01 | Good | Good | Fair | Fair | Good | Good | Proceed; simplify destination and Collector lane |
| DB-D01 | Good | Good | Good direction | Good | Fair | Good | Proceed with native runtime; defer the patch; owner decides on dormant consumers |
| INFRA-D01 | Good | Fair (1,089-line `_helpers.tpl`) | Fair | Fair (dev gap) | Fair | Good | Proceed with deletions; use `helm install` |

---

## Part III: Findings

Severities follow `.agents/rules/review-policy.md`. Where a binding architecture law is breached, that is High under the law's own rule.

### F-01 · HIGH · Routing contract is contradictory and spread over four writers
**Designs:** WEB D3, API HTTP §2, AUTHN §4 / §6a.2, INFRA GATEWAY §1–4.

**Evidence:**
- AUTHN asks for "exact method/path admission in Next/Gateway and API" (`authn/E1-DRAFT.md` §6a.2; `web-app-foundation/FROM-AUTHN-D01-CHATGPT.md`).
- WEB, API (`FROM-API-D01-HTTP-CHATGPT.md`) and INFRA (`E1-DRAFT.md` §4) select path-only forwarding.
- WEB itself records this as "a material seam disagreement to settle… before A1".
- The same exact-path list is duplicated in four places, each of which must change together for every new endpoint:
  - Next rewrites
  - `apps/web/proxy.ts`
  - Gateway `HTTPRoute`
  - the release artifact witness, which deliberately holds its own literal list

  There is also a two-stage transition (H3E, then A1).

**Problem:** the method contradiction is unresolved. Worse, the exact-path model makes every future API endpoint a coordinated Web + Infra + API change, the opposite of a conventional edge.

**Underlying requirement:** the browser reaches the API same-origin; unknown and unwanted auth endpoints are refused.

**Correction:**
- The Gateway gets one `PathPrefix /api` → `game-api` and `/` → `game-web`.
- Local/dev gets one Next rewrite `/api/:path*` → the fixed API origin.
- The API is the single authority for paths and methods. Nest routing handles its own routes.
- Better Auth is mounted natively at `/api/auth/*` with `disabledPaths` for every endpoint you don't want. Verified in installed `better-auth/dist/api/index.mjs:166-168`, which returns 404 for disabled paths.
- Delete the artifact-witness path list, the H3E transitional stage and the encoded-path matrix.

**Owners:** INFRA (Gateway) and WEB (rewrites). API and AUTHN confirm.

**Blocks:** WEB H3E/A1, API A1, INFRA Gateway. Does not block WEB H1/H2 or API host work.

### F-02 · HIGH · Process lifecycle is rebuilt around Nest and Temporal (architecture law 3)
**Designs:** API RUNTIME §1–4, WRK FIRST-WORKER §3, TMP SDK-LIFECYCLE §3 / specimen.

**API evidence.** RUNTIME §2–4 specifies:
- one in-process 30 s startup watchdog and a 25 s shutdown watchdog
- a `main.ts`-owned stopping predicate passed into the app, health and auth code
- an auth-only `Set` of in-flight promises capped at 10, with `allSettled` before `db.close()`
- explicit refusal to use `enableShutdownHooks()`

**Worker evidence:**
- `Runtime.install({shutdownSignals: []})` turns off the SDK's own handling.
- Then the design rebuilds it: an AbortController, two watchdogs, a hard-deadline race and abort-during-`Worker.create` custody, in a 142-line specimen plus a ~200-line bootstrap.
- Installed `@temporalio/worker@1.24.0/lib/runtime-options.js:14` defaults `shutdownSignals` to `['SIGINT','SIGTERM','SIGQUIT','SIGUSR2']`.
- `runtime.js:318-339` registers those signals and shuts down registered Workers when one arrives.

**Shortfalls the designs cite, and why they don't hold:**
- **API.** A handler whose client disconnected could still be running when `pool.end()` is called. The real consequence is that one in-progress sign-in fails during pod termination. OAuth user creation is already atomic (`transaction:true`), so no durable state is at risk.
- **Worker.** A Worker created late during shutdown might briefly poll. There is no workload, so there is nothing to protect.

The committee judges that neither meets the law's "concrete shortfall, with evidence" bar.

**Correction:**
- **API:** `app.enableShutdownHooks()`, Express `return503OnClosing`, and `onApplicationShutdown` closing the pool then OBS. Rely on Kubernetes `startupProbe` and `terminationGracePeriodSeconds`; no in-process watchdogs.
- **Worker:** `NativeConnection.connect` → `Worker.create` → `await worker.run()` → `connection.close()`, with SDK default signals, native `shutdownGraceTime` and a tiny health server. About 40 lines.
- **TMP:** keep `client.ts` and the namespace check. Retire `host.ts`. Do not add a `worker.ts` wrapper: there is one real consumer, and qualification harnesses can call the SDK directly (law 4).

**Owners:** API-D01, WRK-D01, TMP-D01. **Blocks:** API R1-01, WRK-01, TMP-01.

### F-03 · HIGH · Dev-environment tooling has no owner but is edited by three designs
**Evidence:**
- `tools/dev-environments`: 108 files, ~59.9k lines. Largest files:
  - `application/dev-lifecycle.mjs` (4,090)
  - `domain/dev-environment-session.mjs` (2,237)
  - `application/d08-zero-barrier.mjs` (1,787)
  - `application/dev-api-foundation-journal.mjs` (1,198)
  - `runtime/compile-watch.mjs` (467), a custom `tsc-watch` supervisor that parses compiler log lines; it is used by `apps/api/package.json:26`
- `d08-*` and `dev-api-foundation-*` belong to retired Change programmes. Their consumers are mostly their own tests and `tools/api-integration/scripts/d08-*`.
- Planned edits from three designs:
  - WEB H3D edits `dev-status.mjs`
  - API R1-02 edits `compile-watch.mjs`
  - WRK-03 edits `dev-status.mjs`, `dev-slot-app-graph.mjs` and `dev-slot-topology.mjs`
- Yet WEB D5 says "No changes to the dev-slot allocator, watch supervisor… or shared lifecycle", and INFRA §5 says "No broad dev lifecycle redesign".

**Problem:** there is no owner for shared files, the same file is edited from several Changes, and the largest legacy estate is left unchallenged.

**Correction:** give one owner explicit dev-slot scope, either a new small DEV-D01 or an extension of INFRA-D01, with these goals:
- Replace `compile-watch` with standard watch tooling (`nest start --watch` / `tsc -w` + `node --watch`, `next dev`).
- Retire `d08-*`, `dev-api-foundation-*` and `dev-agent-*` after a caller census.
- Reduce dev readiness to "the rendered Deployments are Ready".

**Blocks:** WEB H3D, API R1-02, WRK-03.

### F-04 · HIGH (release acceptance only) · Runtime and migrations share one DB credential
**Evidence:** `infra/workloads/chart/templates/_helpers.tpl` binds `release.dbSecret` key `uri` for both the migrate Job and the API (DB-D01 SDK-SEAMS §3). The committee endorses DB-D01's finding: use a DDL migrator role and a DML-only runtime role.

**Owners:** INFRA + DB. Does not block source construction. Blocks any release-acceptance claim.

### F-05 · MEDIUM · The "parked" Worker is an invented state
**Evidence:** WRK FIRST-WORKER §6:
- `WORKER_ROLE=inactive`, replicas 0
- an executable that refuses to start
- a dev-status "parked predicate" (desired replicas exactly 0, no terminating pods, full observation)
- a dedicated `section: worker` admission

**Correction:** don't render a Worker Deployment until the first real workload exists (a chart `worker.enabled: false`). Dev readiness then covers only rendered workloads. Delete the probe role and its fixtures, or move them to test-only.

**Owners:** WRK + INFRA.

### F-06 · MEDIUM · Web profile and proxy machinery for a dev-only forwarder
**Evidence:**
- `apps/web/proxy.ts`: `safeSegment`, `admittedApiPath`, `rawPathname`, a family set.
- `src/server/web-profile.ts`: 115 lines, three profiles, eight refusal codes, phase constants, artifact marker.
- WEB D3 requires a raw-wire adversarial matrix (encoded dots, backslashes, double encoding…) before deleting the proxy.

Release has zero rewrites, so this protects only local/dev.

**Correction:** delete `proxy.ts`. Keep one rewrite in dev. Replace the profile parser with a validated `API_INTERNAL_URL` environment variable through ordinary Zod. Keep the release "no rewrites" build check only if it stays cheap.

**Owner:** WEB.

### F-07 · MEDIUM · AuthN transport add-ons beyond native Better Auth
**Evidence:**
- AUTHN §5a: a `hooks.before` sign-out pre-revocation step that works around native `signOut` swallowing DB errors, and a sign-in hook that refuses extra scopes and parameters.
- §6a.1: Host and forwarded-proto rewriting from `APP_ORIGIN`.
- §6a.2: a private `x-offscreen-client-ip` header.

**Correction:**
- Set native `baseURL` and `trustedOrigins` and leave `trust proxy` off.
- Use native `advanced.ipAddress` configuration rather than a home-made header.
- Accept native sign-out for E1 and record the narrow limitation: if the DB fails during sign-out, the cookie is cleared but the session row survives until expiry.
- Keep the scope-refusal hook only if the owner wants it. It is about 10 lines and defensible.

**Keep as designed:** GitHub only, `transaction:true`, no account linking, `encryptOAuthTokens`, database rate limiter, fixed expiry, `currentUserSchema` in `./schemas`.

**Owners:** AUTHN + API.

### F-08 · MEDIUM · Dormant consumers kept compiling for demolished features
**Evidence:** DB CONSUMERS lists seven importers. Only the API is active. DB-D01 plans a careful Usage adapter: timeout profiles, a commit-unknown classifier, advisory lock 714092631. But "Existing Usage schema is absent from active E1 journal."

Outbox, `lab-support`, `inference-custody`, `story-persistence` and `identity-interface`/`identity-persistence` are in the same position: compiled, but not running.

**Correction:** owner decision: retire the dormant packages now (Git keeps them) rather than adapt them to a new DB seam. If Usage must survive, freeze it and adapt it later, when it is reactivated.

**Owner:** the owner, with USG/MDL.

### F-09 · MEDIUM · Drizzle dependency patch for E1
**Evidence:** DB SDK-SEAMS §2 proposes a pnpm patch of `NodePgSession.transaction` in both CJS and ESM. It notes the patch must be added to the dev and release Docker install contexts.

The observed faults are real but narrow:
- a BEGIN failure leaks a checkout
- a ROLLBACK-tag COMMIT is reported as success, which happens only when SQL errors are swallowed inside the transaction, something the design already forbids

**Correction:** defer for E1, where the only consumer is Better Auth. Record it as a known limitation, report it upstream, and upgrade when fixed. If a financial consumer is ever reactivated, have it use `pool.connect()` with explicit BEGIN/COMMIT itself.

**Owner:** DB.

### F-10 · MEDIUM · OBS: custom destination and a parallel Collector lane
**Evidence:**
- OBS E1 "Signals" specifies a custom destination backed by `process.stdout.write`, with a 64 KiB `writableNeedDrain` admission check and a 4,096-byte `hooks.streamWrite` cap.
- The Collector currently admits only the synthetic `obs-e04-probe` (`infra/platform/observability/values/collector.yaml:41-59`). OBS proposes a new 4337 lane, keeps the synthetic lanes, and adds sender authorisation "by effective network boundary".

**Correction:**
- Use Pino's default destination.
- Drop the byte cap, or keep it only as an explicit owner choice.
- Make standard 4317/4318 the application lane and retire the synthetic admission filter once its verification consumer is retired.
- An in-cluster ClusterIP receiver is enough for a private lab.

**Owners:** OBS + INFRA.

### F-11 · MEDIUM · Construction is over-sliced and the prose doesn't converge
**Evidence:**
- 22 Change records: WEB 7 + `web-d01-h1-config-admission`, API 7, WRK 3, TMP 4.
- About 85k words across designs and registers.
- Typical sentences stack 5–10 conditions and "NOT RUN / not ratified" disclaimers.
- `AGENTS.md` requires owner briefings to be visual and understandable; these documents can't be ratified on that standard.

**Correction:**
- Rewrite each design as a 1–2 page decision record: decision, tree, contracts, deletions, proof.
- Collapse construction into about 7 Changes (see Part VI).

**Owner:** the design coordinator.

### F-12 · MEDIUM · Timing values multiply
**Evidence:**

| Layer | Values |
| --- | --- |
| API process | 30 s startup / 25 s shutdown |
| Worker process | 90 s / 35 s, env-configurable within ranges |
| SDK | grace = shutdown/2, force = 0.8 × shutdown |
| Dev supervisor | 30 + 5 s (API), 40 + 5 s (worker) |
| Pod grace | 30 / 45 / 60 s |

There are also two DB readiness budgets: API "≤5 s, probe timeout 6 s" against DB "2 s acquire + 1 s probe".

**Correction:** Kubernetes probes and grace are the only outer deadlines, plus the SDK's native grace. Pick one DB readiness budget (DB-D01's) and have the API copy it.

**Owners:** API, WRK, DB, INFRA.

### F-13 · MEDIUM · Release install avoids Helm releases
**Evidence:** INFRA RELEASE §Decision renders with Helm, then runs `kubectl create`, and defers Helm release ownership. A bespoke install, status and teardown flow (`stack-lifecycle.mjs`, `rollout.mjs` 849 lines, `credentials.mjs` 649 lines) remains.

**Correction:** for a fresh release, use `helm install` (later `helm upgrade --install --wait`) and `helm uninstall`. Keep only the context guard and the credential provisioning that has a real job.

**Owner:** INFRA.

### F-14 · LOW · Three health-path conventions
Web uses `/healthz/{live,ready}`, API uses `/api/health/{live,ready}`, Worker uses `/livez`, `/readyz`, `/startupz`. Choose one convention when the files are next touched.

### F-15 · LOW · Worker `/metrics` law amendment
Approve the OBS/WRK amendment as worded: OTLP or `/metrics`, never both for the same signal. It is the obvious answer.

**Positive findings, no action needed:**
- INFRA I01–I03 and I07 (authority, transition engine, markers, indirect chart)
- DB removal of `connection/`, `transaction/` and `telemetry/` (2,781 → ~10–20 KB estimated), plus the advisory-locked public migrator
- TMP retirement of the 7-state restartable host
- OBS rejection of the event catalog, auto-instrumentation and custom span processor
- No startup migrations
- Web standalone `node server.js` as non-root

---

## Part IV: Integrated target architecture

```text
                Browser
                   │  (HTTP lab now; public HTTPS later, separately gated)
                   ▼
        Traefik Gateway ─ HTTPRoute:  /api ──► game-api:3001
                   │                  /    ──► game-web:3000
                   │      (dev slot: Next rewrite /api/:path* → game-api)
     ┌─────────────┴──────────────┐
     ▼                            ▼
 game-web (Next standalone)   game-api (Nest + Express)
  SSR: GET /api/me ──cookie──►  /api/auth/*  → toNodeHandler(auth)  [disabledPaths]
  pages mount @offscreen/       /api/me      → AuthGuard → resolveSession
  authn-web screens             /api/health/{live,ready}
                                   │ @offscreen/authn (Better Auth + drizzleAdapter)
                                   ▼
                          @offscreen/db: one pg.Pool + drizzle ──► PostgreSQL (CNPG)
                                                                    ▲ runtime role (DML)
 migrate Job ── @offscreen/db migrate (advisory lock, public migrator) ┘ migrator role (DDL)

 game-worker ── not deployed until first real workload ──► Temporal (separate DB)

 web/api/(worker) ── @offscreen/observability (Pino + NodeSDK) ── OTLP 4317 ──► Collector
                                                       ──► Loki / Tempo / Prometheus
```

**Ownership: one authority per concern**

| Concern | Owner |
|---|---|
| Edge routing | INFRA (one prefix route); dev rewrite: WEB |
| Path and method admission | API (Nest routes + Better Auth `disabledPaths`) |
| Identity and session | `@offscreen/authn` (native Better Auth) |
| Pool, readiness query, migrations | `@offscreen/db`; schema per owning package via `tools/db-migrations` |
| Process lifecycle | Each framework natively (Next, Nest shutdown hooks, Temporal Runtime); outer deadline from Kubernetes |
| Telemetry SDK | `@offscreen/observability`; Collector lane: INFRA |
| Credentials and Job ordering | INFRA |
| Dev slots | **Unassigned today (F-03)** |

**Target trees**

```text
apps/api/src/  main.ts  app.module.ts  config/env.schema.ts  health/
               http/{http-exception.filter,zod-validation.pipe}.ts  modules/auth/{auth.module,auth.guard,me.controller}.ts
apps/web/      app/{layout,page,error,not-found}.tsx  app/healthz/*  app/sign-in/page.tsx  app/(authenticated)/account/page.tsx
               src/server/session.ts  next.config.ts  instrumentation.ts
apps/worker/src/ main.ts  config.ts  health.ts            (roles/<role>.ts when real work exists)
packages/platform/authn/src/{index,auth,config,session,schemas}.ts  db/tables.ts
packages/web/authn/src/{index,sign-in-screen,account-screen,auth-client}.tsx
packages/foundation/db/src/{index,config,database}.ts  migrations/{migrate,journal,cli}.ts
packages/foundation/observability/src/{index,startup,logger}.ts
packages/foundation/temporal-runtime/src/{index,client}.ts
infra/workloads/chart/templates/{web,api,worker}-deployment.yaml {web,api}-service.yaml migration-job.yaml httproute.yaml
```

---

## Part V: Simplification register

| Mechanism | Disposition | Note |
|---|---|---|
| Better Auth native + Drizzle adapter, `transaction:true`, GitHub only | Retained | Correct |
| One pg Pool per process; `checkConnection`; `close` | Retained | |
| Advisory-locked public Drizzle migrator, migrate Job | Retained | Small and justified |
| Separate migrator and runtime DB roles | Retained (add) | F-04 |
| DB `connection/admission.ts` (614 lines), managed client, transaction engine, telemetry | Deleted | Per DB-D01 |
| Temporal `host.ts` (364 lines), restartable generations | Deleted | Per TMP-D01 |
| Proposed TMP `startTemporalWorker` wrapper | Native replacement | Direct SDK calls (F-02) |
| Worker bootstrap state machine, watchdogs, `shutdownSignals: []` | Native replacement | SDK defaults + k8s grace |
| API auth-operation gate, watchdogs, stopping predicate | Native replacement | `enableShutdownHooks` (F-02) |
| `bootstrap/bootstrap.ts`, `DatabaseLifecycle`, double DB binding | Deleted | Per API-D01 |
| `apps/web/proxy.ts`, three-profile parser, artifact marker | Simplified / deleted | F-06 |
| Exact-path lists in Next, Gateway and witness; H3E stage | Deleted | F-01 |
| AuthN sign-out pre-hook, IP header, Host rewriting | Simplified | F-07 |
| Drizzle pnpm patch | Deferred | F-09 |
| Usage adapter / Outbox / inference-custody / identity-* | Deleted (owner decision) | F-08 |
| OBS custom stdout destination, 4 KiB cap | Native replacement | Pino default (F-10) |
| New 4337 lane + synthetic `obs-e04` lane | Simplified | One standard lane |
| `edge-transition.mjs` + tests (~3.4k lines), markers, authority | Deleted | Per INFRA |
| `_helpers.tpl` (1,089 lines) full resource bodies | Simplified | Direct templates |
| `kubectl create` installer + bespoke rollout/teardown | Native replacement | `helm install` (F-13) |
| Parked Worker + parked predicate | Deleted | `worker.enabled: false` (F-05) |
| `compile-watch.mjs` supervisor | Native replacement | Standard watch (F-03) |
| `d08-*`, `dev-api-foundation-*`, `dev-agent-*` dev tooling | Investigated → likely deleted | Needs an owner and a caller census |
| `scripts/repo-tools` (37.7k), `infra/verification` (36k), `tools/verification` (20.3k) | Investigated | Outside these eight designs; separate audit |

Plausible app/foundation footprint after these changes:

| | Lines |
| --- | --- |
| API | ≈250 |
| Worker | ≈80 |
| Web (excluding UI package) | ≈250 |
| DB | ≈400 |
| Temporal | ≈100 |
| OBS | ≈150 |

These are illustrations, not acceptance criteria.

---

## Part VI: Construction implications

**Real dependency order (about 7 Changes instead of 22):**

1. **INFRA-1: deletions and chart.** Remove authority, transition engine, markers and probe artifacts; switch to direct templates and one prefix `HTTPRoute`; Worker disabled. Independent; start now.
2. **DB-1: native runtime.** Delete the engines; adapt the API caller; move dormant consumers per the owner decision. Independent.
3. **API-1: host.** Merge R1, H1 and R1-03: native shutdown, filter/pipe, Helmet, env shim removal. Independent of DB-1, because it only needs `.db`.
4. **WEB-1: host.** Merge H1, H2 and H3D: env URL, neutral root, headers, probes, proxy deleted.
5. **AUTH-1: one coordinated Change.** New `@offscreen/authn`, `@offscreen/authn-web`, API mount and guard, Web screens, `tools/db-migrations` registry rebinding, deletion of `identity-*`. Depends on 3 and 4; does **not** depend on DB-1 (AuthN uses only `database.db`, which exists today).
6. **OBS-1: package + three bindings + Collector lane.** After 3 and 4; independent of 5.
7. **TMP/WRK-1: retire host and probe role; minimal native Worker; Worker not deployed.** Independent.

Plus **DEV-1** (F-03), which must be assigned before any Change edits `tools/dev-environments`.

**Can run in parallel:** 1, 2, 3, 4, 7. Then 5 and 6.

**Shared files needing one writer each:**
- `pnpm-lock.yaml` and `pnpm-workspace.yaml` (AUTH-1 activates `packages/web/*`)
- `_helpers.tpl` and chart (INFRA only)
- `dev-status.mjs` (DEV owner)
- `Dockerfile.services` (INFRA)

**Obsolete or redundant proposals:** WEB H3E and H4's separate stage, API R1-02 (moves to DEV), API H1-02's separate OpenAPI Change (fold it in or defer), TMP-01 through TMP-03 as written, and WRK-02's held state (it ends once F-15 is ratified).

**Proof that matters:**
- AuthN against real PostgreSQL: first-login atomicity, unique provider identity, revoked/expired session → 401, DB outage → 503
- Migration on an empty DB, plus refusal of concurrent and altered-checksum runs
- Native SIGTERM drain for each app on the real image
- No secrets in logs
- Helm render
- One owned-cluster smoke test

The adversarial URL matrices, the late-create races and the "parked" predicates are not needed.

---

## Part VII: Recommendations

**1. Fix before the affected construction**
- F-01: switch to prefix routing with API-owned admission and native `disabledPaths`, which also settles the method dispute.
- F-02: use native Nest and Temporal lifecycle; remove the gate, the watchdogs and the TMP wrapper.
- F-03: assign dev-environment ownership; no dev-tooling edits until that's done.
- F-04: split DB credentials before any release-acceptance claim.

**2. Non-blocking improvements:** F-05 to F-13 as in Part V. Rewrite each dossier as a short plain-language decision record.

**3. Owner decisions**
1. Prefix edge routing (recommended) versus exact-path lists.
2. Native lifecycle without custom gates or watchdogs (recommended).
3. Retire dormant Usage, Outbox, inference-custody, `identity-*` and `story-persistence` now (recommended) versus adapting them.
4. Defer the Drizzle patch for E1 (recommended).
5. Don't deploy the Worker until real work exists (recommended) versus the "parked" Worker.
6. Approve the Worker metrics law amendment (F-15).
7. Assign dev-slot ownership and its simplification scope.
8. AuthN policy: confirm the 7-day fixed session and whether GitHub sign-up is open or closed (`disableSignUp` or an allowlist) before any public exposure.
9. Keep the Web exception for `/sign-in` and `/account`.

**4. Further investigation:** a caller census and retirement audit of `tools/dev-environments`, `scripts/repo-tools`, `infra/verification` and `tools/verification`, separate from these eight designs.

**5. Overall: proceed**, deletion-first and native by default. The foundation's direction is right and the technologies are ordinary. Most of the remaining risk is in the second-generation defensive mechanisms and the unowned tooling estate, not in the architecture itself.

---

**What this review did not cover:**
- **Partly read:** INFRA GATEWAY, RELEASE and WORKLOADS were skimmed by section rather than read line by line. The GUIDANCE files, the full Change registers and some FROM-* offers were not fully read.
- **Not run:** no tests, renders, builds or live operations.
- **Checked against installed packages only:** native SDK behaviour was confirmed against what is installed under `node_modules`. Better Auth `disabledPaths` was confirmed on the installed 1.7.5, not the proposed 1.7.29.
- **Possibly stale baseline:** I didn't fetch the remote, so other designers may have published newer revisions after `cde94792f`.

This report exists only in the conversation. I can publish it as a private page if you'd like something shareable.
