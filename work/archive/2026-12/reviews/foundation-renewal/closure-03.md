# Foundation renewal | review-cycle closure after pass 03

**Custody record.** Documentation-only closure written 2026-12-03 on top of `2ef59c055`. Pass 03 ([pass-03.md](pass-03.md), reviewed `93000a81e16d6d8d471a345c70aeaf942fa718de`) is preserved unchanged and its verdict is not rebound. This record corrects the text findings, assigns the rest durable owners, and prepares the owner briefing. It does not reopen architecture, start another committee, ratify, commission or construct anything. Evidence: source anchors re-read at `2ef59c055`; nothing built, run, installed or migrated (all native/SQL/cluster behaviour **NOT RUN**).

## 1. Corrections made in this closure

| Finding | Verified at `2ef59c055` | Correction (owner file) |
| --- | --- | --- |
| X-01 | Seven files import `user` from `@offscreen/identity-persistence/auth`: `story-persistence/src/{campaign,drafts,generations,launch,stories,storyteller/policy}.ts` and `lab-support/src/persistence/schema.ts` | [CONSUMERS](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/database-foundation-renewal/CONSUMERS.md) §3 and §3a: A1's removal of that export requires R5 (`lab-support`) and R7 (`story-persistence`); the contradictory "not blocked" sentence is replaced. R1–R7 never depend on A1 |
| X-02 | `workspace-graph.test.mjs:101-104` and `sync-plan.test.mjs:30-37,147-150` assert the `temporal-runtime` → `worker` edge that R3 removes | CONSUMERS R3 now owns these assertions in its atomic join; R4 row and [TMP DESIGN](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/temporal-runtime/DESIGN.md) line 23 aligned |
| X-03 | `tools/db-operations` `enroll` can create `offscreen_ops`; it shares advisory lock 683291351 with `packages/foundation/db/src/migrations/migrate.ts` | CONSUMERS R5 gains an inactive-custody gate for the `db-operations` part; if held, only the `lab-support` removal lands (R5a). R6/R7 prerequisites read "R5 or R5a". No record or schema deletion |
| X-11 | [INFRA E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/application-deployment/E1.md) line 42 said three slots (2304Mi/7680Mi) against line 60's two | Line 42 now states two slots: 1536Mi requests, 5120Mi limits (arithmetic checked against the 384Mi/1536Mi/1024Mi per-slot figures) |
| X-12 | WEB assigned `dev-status.mjs` smoke to DEV, but DEV retires `dev:status` (Tilt UI is status) | WEB [E1-DRAFT](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/web-app-foundation/E1-DRAFT.md) and [README](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/designs/archive/web-app-foundation/README.md) reworded; the `/` and `/healthz/ready` exact-200 assertions stay as activation proof |

## 2. Remaining findings and durable owners (no further design work)

| Finding | Severity | Durable owner / destination | Lands at |
| --- | --- | --- | --- |
| X-04 DEV surviving-tool scale | Medium | DEV README and `tools/dev-environments/README.md`: expected scale + reviewer checkpoint | DEV construction packet |
| X-05 platform estate | Medium | [Backlog candidate](../../../../backlog/platform-estate-simplification/PROPOSAL.md); owner/coordinator | Separate; not designed |
| X-06 dossier readability | Medium | Coordinator: 1–2 page decision records, banners on superseded advisory files | Promotion |
| X-07 GitHub provider dist patch; SDK-correction register | Medium | `packages/platform/authn` README | AUTHN construction |
| X-08 AuthOperations cap vs `/api/me`; X-14 readiness timings | Medium/Low | `apps/api` README / RUNTIME | API R1 / measurement |
| X-09 Worker native drain test and Temporal devDeps | Medium | WRK `FIRST-WORKER.md` | First real worker role |
| X-10 release custody ceremony; X-17 notes | Medium/Low | INFRA E1 / RELEASE | INFRA scope B packet |
| X-13 WEB URL validator and manifest guard | Low | WEB E1-DRAFT | WEB H2 packet |
| X-15 TMP docs census (`docs/technical/README.md:28`, `platform/persistence-and-caching.md:13`, `platform/topology.md:61`) | Low | TMP-04 packet | R4 |
| X-16 factual drift (probe still in `Tiltfile:114,136` and `profiles/development.yaml:21-42`; web export count; stale "TERM30s"; 4318 wording) | Low | Respective dossiers | Packet readiness |
| Recorded risks: no replay test for Agents `executeMission` after R2 (AGT, at activation); shared IP rate-limit bucket behind the Gateway (AUTHN, gates public exposure) | Risk | AGT; AUTHN | Activation |

None blocks the architecture. Only X-01 to X-03, now corrected, gated packet readiness.

## 3. Owner ratification briefing (compact)

**Decision header.** Foundation renewal, nine designs (WEB, API, WRK, TMP, AUTHN, OBS, DB, INFRA, DEV), repository `DenisSkulovic/offscreen-rpg`, `main`. Reviewed candidate `93000a81e`; corrected closure on top of `2ef59c055`. Independent verdict: **DEFENDED, no Critical/High**; AUTHN and DEV activation and INFRA scope B are **evidence-gated**.

**Three different claims, not to be conflated**

| Claim | Status | What a yes means |
| --- | --- | --- |
| Architectural acceptance | Ready to ratify, per design | Accept the defended selected architecture and its trade-offs; permit promotion and implementation planning |
| Construction readiness | Not yet. No packets are Ready, no Change commissioned | Each Change still needs its own planning, readiness review and named commission |
| Live qualification | **NOT RUN** everywhere | Nothing here proves installed PostgreSQL, native SDK, cluster, Tilt or provider behaviour |

**Before → after.** Today: about 2k lines of application code carried by roughly 254k lines of custom infra, tooling and verification scripts, a Worker probe, a Temporal wrapper package and dormant paid-path packages. Target: three thin apps over capability packages; Better Auth with the Drizzle adapter; native `pg`, Drizzle and Kit with a separate migration Job; Pino and OTel to one Collector; a Gateway `PathPrefix` route; native Tilt and Helm; no Worker deployment until a real workload exists.

```text
Browser -> Gateway (/api -> game-api:3001, / -> game-web:3000)
  game-web  Next standalone (release) / next dev + one rewrite (dev only)
  game-api  Nest/Express; Better Auth at exact mounts; /healthz outside /api
  migration Job (game_migrate) before helm upgrade
  worker    source kept, no Deployment
  telemetry obs-collector:4317, export disabled until qualified
```

**Physical footprint (design resolution).** Mostly deletions and moves: `packages/foundation/temporal-runtime/`, `tools/db-operations`, `tools/inference-custody`, `packages/commerce/usage`, `packages/platform/{outbox,lab-support}`, `packages/domain/story-persistence`, the Worker probe and its chart/image/Tilt bindings, and `tools/verification/suites/packages/inference/`. Additions: `packages/platform/authn`, `packages/web/authn` (`@offscreen/authn-web`), `packages/foundation/observability`, the migration Job and Gateway route in the chart. Preserved: `storyteller-developer`, Agents `./workflow`, pure Models utilities, durable records. Exact file maps belong to each commission briefing.

**Delivery and dependencies**

*Independent first Changes (after commission; no predecessor):*
- WEB H2 (neutral shell)
- API R1 (host lifecycle and health; INFRA probe paths switch in the same join)
- OBS package, export disabled
- DB SDK regression and conditional transaction-patch packaging
- INFRA scope A (chart simplification, Worker disabled) and scope C (Collector, export disabled)
- Retirement R1 (inference suite with smoke runner), R3 (Worker probe, atomic across WRK/INFRA/DEV, now including the graph/sync assertions) and R5a (`lab-support`)

Coordinator serializes shared writers: INFRA A and R3 both touch the chart; `pnpm-lock.yaml`, the root `package.json` and the module-graph lists have one writer per join.

*Dependency-gated (a dependency or evidence gate, not a planner blocker):*

| Change | Waits on |
| --- | --- |
| R2 | R1 |
| R4 (delete TMP package) | R1, R2, R3 |
| R5 `db-operations` part | Inactive-custody check under separate custody authority |
| R6 (paid path, custody, usage) | R1, R5/R5a, and the §2 inactive-custody gate; held while any real financial obligation exists |
| R7 (outbox, story-persistence) | R5/R5a, R6 |
| A1 (single AuthN cutover) | DB runtime cutover and transaction proof on installed CJS/ESM; AUTHN schema and baseline; API admission; WEB authn-web; INFRA Gateway prefix; DEV `next dev` slot binding; R5 and R7 before removing `identity-persistence/auth` |
| DEV cutover | Retained-state inventory and SeaweedFS reader reconciliation; `dev:destroy` stays refusing until exact deletion capability exists |
| INFRA scope B (release) | Complete executable caller census, DB and AUTHN agreement, native N to N+1 proof |

**Evidence and risks.** Independent pass 03 read-only review; source anchors re-verified here. Everything native, installed, cluster and SQL is **NOT RUN**. Activation proofs still required: installed PostgreSQL transaction, header, privacy and sign-out behaviour (AUTHN); tsc-watch signal chain, two-slot isolation and deletion capability (DEV); the 30/50/20 connection envelope, Temporal role limit and WSL memory headroom (capacity). Highest risks: the Drizzle transaction defect until the patch is proven; recovery capability if `db-operations` is removed before the custody check (now gated); paid-path removal while a financial obligation exists (gated). Medium and Low findings above are recorded with owners and do not block.

**Not established or authorized by ratification:** construction commission, any retirement join, activation, live or paid operation, deletion of a durable record, or the platform-estate successor (recorded only).

**Decision options.** (a) Ratify all nine architectures as defended, with the stated evidence gates (recommended). (b) Ratify a subset and defer others. (c) Revise a named trade-off. Ratification is separate from, and does not imply, commission of the independent first Changes; commission is the next decision, per Change or batch.
