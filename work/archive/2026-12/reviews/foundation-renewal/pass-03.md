**Custody record (not part of the verdict):** persisted by the reviewer at owner request of 2026-12-03 for documentation-only persistence. The verdict below is the complete report delivered in the review conversation, reproduced unchanged. It is bound to its reviewed candidate `93000a81e16d6d8d471a345c70aeaf942fa718de`. It is committed on top of `db629c6ccf8e11585a1db8f330cd3cced8eed37b`, which changed only agent policy and rules (no design dossier, source or manifest). It is not rebound to that or any later revision. Verdict state: analysis completed, verdict delivered, verdict persisted; owner ratification separate; no implementation commissioned.

---

# Foundation renewal | independent architecture committee, pass 03

**Candidate:** `DenisSkulovic/offscreen-rpg` `main` = `origin/main` = `93000a81e16d6d8d471a345c70aeaf942fa718de`. The worktree was clean when read on 2026-12-03. The previous committee baseline was `40dd4c6d49c17ef2221b31e429077a9dc23fca0f`. The convergence and Worker clarification landed through `aee84903a`, followed by the join-order correction `93000a81e`.
**Role:** independent reviewer (did not author the candidate). **Scope:** WEB-D01, API-D01, WRK-D01, TMP-D01, AUTHN-D01, OBS-D01, DB-D01, INFRA-D01, DEV-D01, plus their integration contracts, the retirement order (DB CONSUMERS §3a), and the affected source, manifests, tests and infrastructure.

**Method:**
- I loaded the current `AGENTS.md`, the architecture laws, the review policy and the committee protocol.
- Three independent read-only sub-reviewers had no access to `committee/**`. They were each given only the scope and the central question, and covered WEB+AUTHN, API+DB and WRK+TMP. I reviewed INFRA, OBS and DEV myself, along with the cross-design seams.
- Pass 01 and pass 02 were read only after the independent judgments had been formed (section 7).
- I verified the key anchors myself: the `story-persistence` and `lab-support` imports of `identity-persistence/auth`, `workspace-graph.test.mjs:101-104`, the INFRA E1 slot-count text, and the line counts of the custom tooling.

**Limits:**
- Nothing was built, installed, rendered, tested, deployed or migrated. All native, installed, cluster and SQL behaviour is **NOT RUN**.
- External baselines come from the official Better Auth Express/NestJS pages that were fetched, and otherwise from reviewer knowledge of the Next.js, NestJS, Temporal TS, Drizzle/pg, Helm, Kubernetes, Tilt and OpenTelemetry documentation.
- No source or design was edited.

---

## 1. Executive verdict

**The architecture is defended, with evidence gates.** There are no Critical or High findings in any of the nine selected scopes.

All three blocking findings from pass 02 are resolved in the designs:
- N-01: DEV now uses native `docker_build`, `live_update` and `tilt down`, with a destroy verb and no digest or park.
- N-02: INFRA now does a repeatable `helm upgrade --install` from N to N+1 against the same database.
- N-03: TMP now deletes the package outright.

The application tier is what an experienced team would build:
- three thin apps;
- capability packages;
- Better Auth with the Drizzle adapter;
- one pg Pool per process, native Drizzle and Kit;
- a separate migration Job with distinct DDL and DML roles;
- Pino and the OTel Node SDK sending to one Collector on the standard 4317 port;
- a Gateway `PathPrefix` route;
- a dev-only Next rewrite;
- a standalone Web image;
- no Worker until there is a real workload.

What is still custom is small and has evidence behind it:
- the AuthN edge corrections;
- the conditional Drizzle transaction patch;
- the AuthOperations settlement tracking;
- the guarded stdout destination;
- the DEV slot registry and per-slot tenant provisioning.

**The largest remaining maintainability risk lies outside the selected scopes (X-05).** About 254k lines of custom infra and tooling scripts exist. For example, `infra/platform` has 78k lines (16k of them non-test lines of observability "custody/receipt/identity" installer), `infra/verification` has 38k and `tools/dev-environments` has 60k. The application code they serve is about 2k lines. The nine designs retire a meaningful part of this, but they keep the platform installers. The owner should expect a separate, explicitly scoped demolition design. Ordinary product development does not wait on it.

The remaining findings are Medium or Low. Three are established sequencing or documentation inconsistencies (X-01 to X-03) that must be corrected in text before the affected construction packets are made Ready. None needs architectural rework.

## 2. Scorecard (1–5; reviewer judgments)

| Design | Conventionality | Maintainability | Proportionality | Correctness | Note |
|---|---|---|---|---|---|
| WEB-D01 | 4 | 4 | 3 | 4 | Native dev-phase rewrite, standalone, Gateway prefix. The exact-literal URL validator and routes-manifest guard are a little more than needed. |
| API-D01 | 4 | 3 | 3 | 4 | Native Nest/Express, `enableShutdownHooks`, `return503OnClosing`, plain health. AuthOperations and the exact SDK mounts are custom but small. The dossier prose is dense. |
| WRK-D01 | 4 | 4 | 3 | 4 | Retirement-first is right. Keeping a native SDK drain test without any workload is speculative. |
| TMP-D01 | 5 | 5 | 4 | 4 | Delete the wrapper and use the native SDK where needed. The caller census is complete apart from X-02 and the docs gap. |
| AUTHN-D01 | 3 | 3 | 2–3 | 4 | The native core is correct. About eight local corrections sit around the SDK, including a dist patch for the GitHub timeout. |
| OBS-D01 | 4 | 4 | 4 | 4 | Ratified, and unchanged by the convergence. One package, native Pino and OTel, no auto-instrumentation, guarded stdout (Low). |
| DB-D01 | 4 | 4 | 3 | 4 runtime / 3 retirement | Native pg, Drizzle and Kit. The transaction defect is real (BEGIN runs before `try` in the installed `session.js`). The §3a order has defects X-01 and X-02. |
| INFRA-D01 | 4 | 2 | 3 | 4 | Chart, Helm upgrade, Job, Gateway and OTLP are mainstream. The release custody checks are heavy for a single-operator Kind lab. The platform estate is kept. The documents are very hard to read. |
| DEV-D01 | 3 | 3 | 3 | 4 | Native Tilt, tsc-watch and Next HMR. It keeps a registry, flock, slot allocation and tenant tooling with no size target for what survives. |

## 3. Integrated target architecture

```text
Browser ─► Gateway lab-edge (PathPrefix /api ─► game-api:3001, / ─► game-web:3000)
  game-web  Next 16 standalone (release) / next dev + one /api/:path* rewrite (dev only)
            pages mount screens from packages/web/authn (@offscreen/authn-web); SSR /api/me via fixed API_INTERNAL_URL
  game-api  Nest/Express; toNodeHandler at exact Better Auth mounts; /healthz/{live,ready} outside /api;
            enableShutdownHooks → closing admission → auth settlement → pool.end → telemetry shutdown
            packages/platform/authn (Better Auth + drizzleAdapter, transaction:true)
            packages/foundation/db (createDatabase → native drizzle(pool), checkConnection, close)
  migration Job  same API image, game_migrate role, advisory lock + exact-prefix ledger, before helm upgrade
  worker    source stays, no Deployment (worker.enabled=false) until a real composition
  telemetry packages/foundation/observability (createLogger, startTelemetry) ─► obs-collector:4317 (disabled until qualified)
Dev: per-worktree slot (namespace, DB/role, bucket, Temporal namespace) ─ Tilt docker_build + live_update; pnpm dev / dev:migrate / dev:stop / dev:destroy
Release: build → kind load → scale 0 → migration Job → helm upgrade --install --wait → verify
```

Ownership is coherent: one owner per concern, apps are composition roots, and dependency edges point downward. Credible future scenarios do not require breaking the selected boundaries:
- a second capability package with its own tables;
- a first Temporal workload through native `Worker.create` in `apps/worker/roles/<role>`;
- a RabbitMQ consumer;
- public exposure, which needs XFF/`trust proxy`, TLS OTLP and auth rate-limit redesign, all already called out as gates;
- a second API replica;
- expand/contract online migrations.

The design commits to only one costly lock-in, the exact SDK path mounts, which have to be re-verified on every Better Auth upgrade. That is acceptable.

## 4. Native versus custom register

| Mechanism | Verdict | Standard alternative / note |
|---|---|---|
| Next dev-phase-only rewrite; Gateway prefix in release | Native | — |
| WEB exact-literal `API_INTERNAL_URL` allowlist | Custom, partly justified | Validate scheme/host/port shape with no path or credentials, and let INFRA inject the value (Medium) |
| WEB release `routes-manifest.json` zero-rewrite guard | Custom, weakly justified | A unit test of `nextConfig(phase)` (Low) |
| Nest `enableShutdownHooks` + `return503OnClosing` + one ordering provider | Native | — |
| AuthOperations settlement tracking (~20 lines) | Justified | Node HTTP close does not wait for in-flight handler promises after a disconnect |
| AuthOperations cap of 10 with immediate 503, also covering `/api/me` | Unmeasured | Let the pg acquire timeout bound it, or exempt `/api/me`. Measure (Medium) |
| Exact three Better Auth mounts, pre-parse JSON, exact Origin, Host/proto from `APP_ORIGIN`, socket-IP header | Justified for the private lab | The Host overwrite fixes a real routing-divergence risk. The IP bucket is shared behind the Gateway (gates public exposure) |
| Strict sign-out hook | Justified (defect reproduced) | Most teams accept best-effort sign-out; the owner rejected that |
| `@better-auth/core` GitHub provider dist patch (5 s) | Doubtful | Native undici dispatcher timeouts, or accept the 300 s default for E1 (Medium) |
| `better-call` header patch | Deferred, correctly | — |
| Drizzle 0.45.2 node-postgres transaction patch (conditional, stable-first) | Justified | Report upstream. Remove when fixed |
| Migration advisory lock + exact-prefix ledger check | Justified | The Drizzle migrator only compares the last timestamp and takes no lock |
| Migration Job via `helm template --show-only` + `kubectl create` | Defensible | Helm pre-upgrade hook. Chosen for failure visibility and no automatic replay |
| Scale-to-zero maintenance window on every upgrade | Conservative, acceptable for E1 | Expand/contract later (Low) |
| Release UID-precondition / stored-manifest / per-node `crictl` checks, flock | Heavier than ordinary | For a single-operator Kind lab, a short script (build, load, Job, upgrade, rollout status) is usual (Medium) |
| Guarded stdout Pino destination (~20 lines) | Evidence-backed, low value | Pino default destination (Low) |
| Standard OTLP 4317, plaintext in the trusted lab, NetworkPolicy | Native | TLS/auth is required for untrusted deployment (gated) |
| Tilt `docker_build` + `live_update`, `next dev` HMR, `tsc-watch` | Native | `nest start --watch` is equivalent. tsc-watch is justified by the pinned toolchain |
| DEV host registry + `owners.lock.flock` + exec handoff + static two-slot ceiling | Custom, justified by concurrent worktrees | Should stay small (Medium X-04) |
| Explicit stopped-slot `dev:migrate` | Conservative | Tilt `local_resource` with `resource_deps` (Low) |
| Worker native-drain test + Temporal devDependencies without a workload | Speculative | Add together with the first real role (Medium) |
| `worker.yaml` template kept with refuse-if-enabled | Unusual | Delete the template until needed (Low) |
| Platform installers (`infra/platform/*`, ~78k lines), `infra/verification` (~38k) | Not justified at this scale | Upstream Helm charts with values files (helmfile or plain Helm). Outside the nine scopes (X-05) |

## 5. Findings

No Critical or High findings.

**X-01 · MEDIUM · established · DB CONSUMERS §3a: the AuthN A1 dependency on R5/R7 is contradicted.**
- **Anchors:** `database-foundation/CONSUMERS.md` line 49 says "AUTHN A1 follows obsolete identity consumers removal". The §3a text after the table says "AUTHN A1 is not blocked by R1–R7 and does not block them".
- **Source:** `packages/domain/story-persistence/src/{campaign,drafts,generations,launch,stories,storyteller/policy}.ts` and `packages/platform/lab-support/src/persistence/schema.ts` import `@offscreen/identity-persistence/auth`.
- **Consequence:** if A1 moves or removes that export before R5 and R7, the join does not build. That breaks the "independently publishable" claim. CI would catch it, so there is no data risk.
- **Correction (text, before the A1, R5 and R7 packets are Ready):** add the edge "A1 removal of `identity-persistence/auth` requires R5 and R7", or have A1 keep the export until R7. Owner: DB, with AUTHN.

**X-02 · MEDIUM · established · DB CONSUMERS §3a R3 is not independently publishable.**
- **Anchors:** `infra/images/common/workspace-graph.test.mjs:101-104` (temporal-runtime `host.ts` → `['worker']`) and `infra/images/development/sync-plan.test.mjs:30-37,147-150`. These assertions are assigned to R4 (CONSUMERS R4 row; TMP `DESIGN.md:23`), but they fail as soon as R3 removes the Worker → TMP edge.
- **Correction (text):** move these INFRA/DEV assertions into the atomic R3 join. Owner: DB §3a author, with INFRA and DEV.

**X-03 · MEDIUM · established · R5 (retire `tools/db-operations`) has no protected-state gate in the canonical order.**
- **Anchors:** CONSUMERS R5 lists "Must already be true: none". `DEPLOYMENT.md:11` and `E1-DRAFT.md:64` require "exact caller/history/protected-state closure".
- **Why it matters:** `enroll` can create the `offscreen_ops` schema, and `db-operations` shares advisory lock 683291351 with the migrator.
- **Consequence:** the only tool that reads or recovers enrolled operation state could be deleted before anyone checks whether a live target is enrolled. Git can restore the source, so this is a recovery-capability risk, not data loss.
- **Correction (text):** add an R6-style inactive-custody gate to R5. Owner: DB.

**X-04 · MEDIUM · proportionality · DEV-D01 sets no simplicity target for the surviving tool.**
- **Anchors:** DEV README "Physical scope": "No LOC quota". It preserves the SQL executor, live adapter, reconciler, S3 and Temporal tenant adapters, and the preflight.
- **Context:** the target is far better than the current 60k lines, but nothing bounds what survives. The requirement itself (two isolated slots, each with a DB/role, bucket and Temporal namespace) is ordinarily met by a few hundred to a couple of thousand lines around documented Tilt, Helm, psql and `temporal operator` commands.
- **Disposition:** record an expected scale and a reviewer checkpoint in the DEV construction packet. A quota is not required. Owner: DEV.

**X-05 · MEDIUM · strategic · a large custom platform and verification estate sits outside every selected scope.**
- **Anchors:**
  - INFRA E1 §Selected topology: "Keep existing … platform Helm releases".
  - `infra/platform/observability/{custody,readiness,artifacts,inventory,identity,kubelet-trust,receipt}.mjs`: about 16k non-test lines that install a local observability stack.
  - `infra/platform/{redis,rabbitmq}`: about 16k lines with no application consumer.
  - `infra/verification`: about 38k lines.
  - INFRA scope C changes `artifacts.mjs` and `artifact-history.mjs` inside this machinery.
- **Consequence:** this does not prevent the selected scopes. It is the main obstacle to the owner's goal that ordinary work should not require learning AI-invented frameworks.
- **Disposition:** after foundation construction, open one platform-estate design that replaces the installers with upstream charts and values, and retires unconsumed platforms. Owner: owner/coordinator. This is pass-02 N-09, now with sizes measured.

**X-06 · MEDIUM · persisting · dossier readability (pass-01 F-11, pass-02 N-10).**
- **Anchors:**
  - INFRA E1 and RELEASE are paragraph-length, single-sentence contracts of hundreds of words; INFRA E1 line 22 is an example.
  - AUTHN E1-DRAFT is 56 KB.
  - About 20 `FROM-*-CHATGPT.md` notes remain.
  - Several superseded advisory files carry no banner: WRK `REVIEW.md:27-40` and `GUIDANCE.md:96-102`, TMP `GUIDANCE.md:16-18` and `specimens/worker.ts`.
- **Consequence:** an executor can miss a decision, and the owner-briefing rule cannot be met from these texts.
- **Disposition:** at ratification or promotion, distil each design into a 1–2 page decision record and the code-adjacent READMEs, and archive the rest. Owner: coordinator.

**X-07 · MEDIUM · AUTHN:** the GitHub provider dist patch. Prefer native dispatcher timeouts, or accept the default for E1 (AUTHN E1 around L161/L223). Also list every SDK correction with its removal trigger and test in the authn README. Owner: AUTHN.

**X-08 · MEDIUM · API/AUTHN:** the cap of 10 operations, with immediate 503, includes `/api/me`, which SSR calls on every private render. Exempt the read-only `/api/me` or size the cap from measurement. Owner: API.

**X-09 · MEDIUM · WRK:** drop the native SDK drain test, its fixture and the Temporal devDependencies from E1, and add them with the first real role (`FIRST-WORKER.md:44-57`). Owner: WRK.

**X-10 · MEDIUM · INFRA:** the release custody ceremony is heavy for a single-operator Kind lab: accepted-UID inventory, per-node `crictl` identity, UID-precondition deletion of the prior Job. Implement it as one short ordinary script, and prune checks that only protect against concurrent foreign writers which the flock already excludes. Owner: INFRA.

**X-11 · LOW · INFRA E1 internal contradiction:** line 42 says "Three SQL-admissible slots reserve 2304Mi … 7680Mi", while line 60 and DEV select two slots (1536Mi / 5120Mi). Correct line 42.

**X-12 · LOW · WEB references to retired DEV status:** WEB `E1-DRAFT.md` D4 and its README assign `dev-status.mjs` smoke to DEV, but DEV retires `dev:status` ("Tilt UI is status"). Align the wording.

**X-13 · LOW · WEB:** the exact-literal URL validator (D2) and the routes-manifest guard (D3) could be simplified as described in section 4.

**X-14 · LOW · API readiness:** `10s/6s/1` on a single replica that shares the pool with auth work. Use a failureThreshold of 2–3 unless measurement supports 1. Decide the preStop question from rollout evidence.

**X-15 · LOW · TMP docs census:** the census pathspec excludes `docs/`. `docs/technical/README.md:28`, `platform/persistence-and-caching.md:13` and `platform/topology.md:61` still name `@offscreen/temporal-runtime`. Add them to the TMP-04 reconciliation.

**X-16 · LOW · factual drift and dossier details:**
- WRK `FIRST-WORKER.md:68` says dev "already excludes Worker". At HEAD, `Tiltfile:114,136` and `profiles/development.yaml:21-42` still run the probe. R3 does list those files.
- AUTHN names three web exports; WEB names two.
- DB `FROM-API-D01` keeps a stale "TERM30s".
- The OBS (4318 off) and INFRA (4318 on for a test sender) wording diverges but is compatible.

**X-17 · LOW · proportionality notes:**
- TMP §4's live-custody precondition for the provider-free R1–R4 could be limited to R6.
- The `worker.yaml` template could be deleted.
- A fixed 7-day session with no refresh is a product choice to record.
- Every-upgrade scale-to-zero has expand/contract as its recorded successor.

**Recorded risks (not defects):**
- After R2, the Agents `executeMission` workflows have no replay test. Owner: AGT, at activation.
- The shared IP rate-limit bucket behind the Gateway gates public exposure. Owner: AUTHN.

## 6. Construction dependencies and sequencing

1. **Independent now (after commission):**
   - WEB H2 (neutral shell);
   - API R1 (host lifecycle and health on the existing topology, with INFRA switching probe paths in the same join);
   - OBS package construction with export disabled;
   - DB SDK regression and conditional patch packaging;
   - INFRA scope A (chart simplification, disabled Worker).
2. **Retirement chain:** R1 → R2 → R4, with R3 independent but atomic across WRK, INFRA and DEV. R5, then R6 (gated, atomic custody and paid path), then R7. These are sound once X-01 to X-03 are corrected. R6 is correctly held while any real financial obligation exists, and no step deletes durable records.
3. **A1 (one atomic AuthN cutover):** requires:
   - the DB runtime cutover and the transaction correction proven on installed CJS and ESM;
   - the AUTHN schema and baseline comparison;
   - API admission and the safe error boundary;
   - the WEB authn-web package and first web-family activation, as one shared writer of workspace, lint and module-graph lists;
   - the INFRA Gateway prefix and direct probes;
   - DEV `next dev` slot binding;
   - R5 and R7 for the identity export (X-01).
4. **DEV cutover:** one coherent replacement, after retained-state inventory and SeaweedFS reader reconciliation (INFRA). `dev:destroy` stays refusing until exact deletion capabilities exist.
5. **INFRA scope B (release):** evidence-gated on the author-acknowledged incomplete executable caller census (`RELEASE.md` "has not been completed … blocked"), on DB and AUTHN agreement, and on native N → N+1 proof. Scope C (Collector) is independent, with export disabled.
6. **Capacity:** the 30/50/20 connection envelope, the Temporal role limit and WSL memory headroom are activation proofs, not design work.

No cycles were found. One writer per lockfile and shared list per join is correctly specified.

## 7. Reconciliation with pass 01 and pass 02

| Earlier finding | Status at `93000a81e` |
|---|---|
| p1 F-01 routing contract, F-03 dev-tooling ownership | Resolved. One prefix model; DEV owns the Tiltfile and tools, INFRA owns the chart and images |
| p1 F-02 lifecycle rebuilt around Nest/Temporal | Resolved (native hooks; TMP wrapper deleted) |
| p1 F-04 shared DB credential | Resolved (`game_migrate` / `game_runtime`) |
| p1 F-05 parked Worker, F-06 web profile/proxy | Resolved |
| p1 F-13 / p2 N-02 release avoids Helm / no second version | Resolved (`helm upgrade --install`, N → N+1 same DB). Residual proportionality in X-10 |
| p2 N-01 DEV custom platform | Resolved in direction (native `docker_build`/`live_update`/`tilt down`, destroy verb, no digest, park or per-edit image). Residual in X-04 |
| p2 N-03 TMP held by dormant harnesses | Resolved (retire harnesses R1/R2, delete package R4) |
| p2 N-04 auth edge add-ons | Partly. `better-call` patch deferred. Exact mounts, Origin, Host and IP are kept with evidence (I agree the Host overwrite is justified). AuthOperations cap in X-08 |
| p1 F-09 / p2 N-05 patches | Reduced from three to at most two, both conditional. GitHub patch in X-07 |
| p2 N-06 Worker reconstruction | Mostly resolved. Native test residue in X-09 |
| p2 N-07 web marker machinery | Resolved (no switch, no marker). Manifest guard in X-13 |
| p2 N-08 migration tooling | Partly. `tools/db-operations` retired at R5 (gate in X-03); lock and prefix runner justified |
| p2 N-09 legacy estate | Partly. Usage, outbox, lab-support, story-persistence and inference-custody retired by §3a; the platform estate remains (X-05) |
| p1 F-11 / p2 N-10 non-converging documents | Persists (X-06) |
| p1 F-12 / p2 N-11 timings | Mostly converged. Residual in X-14 |
| p2 N-12 guarded stdout | Unchanged, Low; I agree |

Where this pass differs from pass 02:
- I do not reopen the AuthN edge corrections as Medium. The Host overwrite and the socket IP are justified.
- I raise the platform estate more explicitly, with measured sizes, because the convergence did not touch it.

## 8. Verdict per design

| Design | Verdict | Ratification / construction implication |
|---|---|---|
| WEB-D01 | **DEFENDED** | Ratifiable. H2 is independent. A1 is evidence-gated with AuthN and API. No further architecture work. |
| API-D01 | **DEFENDED** | Ratifiable. R1 can proceed after commission. X-08 to be measured. No further architecture work. |
| WRK-D01 | **DEFENDED** | Ratifiable as retirement-only. X-09 deferred. Construction via atomic R3. |
| TMP-D01 | **DEFENDED** | Ratifiable. Fix X-02 and X-15 in text before the TMP-04 packet. |
| AUTHN-D01 | **DEFENDED (architecture); activation EVIDENCE-GATED** | Ratifiable. Installed PostgreSQL transaction, header, privacy and sign-out proofs are needed before activation. X-07 deferred. |
| OBS-D01 | **DEFENDED** (already ratified; convergence changed nothing) | Promote with its construction Change. Export disabled until INFRA Collector qualification. |
| DB-D01 | **DEFENDED** (§§1–2 already ratified; §§3–5 migration and retirement deltas defended) | Ratifiable after the X-01 to X-03 text corrections, which gate the A1, R3, R5 and R7 packets, not ratification of the architecture. |
| INFRA-D01 | **Scope A (chart) and C (Collector): DEFENDED. Scope B (release): EVIDENCE-GATED** | A and C ratifiable. B's architecture is sound but waits on the complete executable caller census and native N → N+1 proof. X-10 and X-11 deferred. |
| DEV-D01 | **DEFENDED; activation EVIDENCE-GATED** | Ratifiable. Needs native tsc-watch signal-chain, two-slot isolation and deletion-capability proof. X-04 recorded. |

**Overall: DEFENDED.** All nine designs can proceed toward informed owner ratification without further architectural work. The only pre-packet corrections are the text edits X-01 to X-03. No Critical or High finding blocks any scope. Evidence gates remain, and they are activation proofs, not design questions.

**State:**
- Analysis completed; verdict delivered.
- Persistence pending: delivered for custodian persistence as `work/designs/committee/foundation-renewal/pass-03.md`, bound to `93000a81e16d6d8d471a345c70aeaf942fa718de`.
- Owner ratification is separate. Implementation is not commissioned.

**Durable destinations for deferred items:**
- X-01 to X-03: DB `CONSUMERS.md` §3a.
- X-04: DEV README / `tools/dev-environments/README.md`.
- X-05: owner/coordinator, as a new platform-estate design candidate.
- X-06: coordinator, at promotion.
- X-07: `packages/platform/authn` README.
- X-08 and X-14: `apps/api` README / RUNTIME.
- X-09: WRK `FIRST-WORKER.md`.
- X-10 and X-11: INFRA E1 / RELEASE.
- X-12, X-13 and X-16: the respective dossiers.
- X-15: TMP-04 packet.
- X-17: the respective owners' READMEs.
