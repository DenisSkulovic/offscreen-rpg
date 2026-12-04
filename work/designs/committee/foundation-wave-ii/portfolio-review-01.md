# Foundation Wave II | independent portfolio architecture review 01

**Reviewer:** Claude Opus 5.5 (Anthropic), independent, read-only; not the author of any reviewed candidate. **Date:** 2026-12-04. **Repository:** `DenisSkulovic/offscreen-rpg`, integration branch `main`. **Reviewed revision:** `efb40038b7bca6f0c9195b2dccc557af10cda547` (local HEAD = origin/main, clean tree at review start).

**Standing of this document:** supplemental cross-design portfolio review for owner and coordinator adjudication. It does **not** replace any candidate-bound committee or readiness verdict, does not change owner ratifications, and grants no commission, spend, mutation or deployment permission. Findings below are recommendations with proposed owners; no owner has yet accepted them.

**Post-review drift (recorded at persistence, `5d2c249931e2683551e411eb8806a05663d005e8`):** two documentation-only commits followed the reviewed revision. `4eeb14514` records the MONO A/B packet readiness verdict (MONO-D01-01/-02 PLANNER-BLOCKED by R01-H01/H02, -03 READY dependency-gated, -04 held), which this review had already read in its final form. `5d2c24993` records OBJ-D01-01 independent readiness: **READY**, subject to G01 precommission confirmation, not commissioned. No source, manifest or lockfile changed. Findings are unaffected; the OBJ standing row below is updated accordingly, and the PR-14 note about `work/changes/open/README.md` now applies to the MONO and DOC lines only.

Scope: CACHE-D01, OBJ-D01, DOC-D01, AI-D01, WIKI-D01, MONO-D01 and their current packets under `work/changes/open/`.

## 1. Baseline, scope, standing and limits

No newer published work existed on these six Designs at review time. 122 worktrees are present; none carries newer work on these Designs. The four `hor-*` branches are "ahead=1" only because they were squash-merged onto main (`0e068a1ab`, `5b1e19735`).

**Actual standing**, taken from the packet files rather than summaries:

| Design | Architecture | Packet | Held or gated |
|---|---|---|---|
| CACHE-D01 | Ratified `35c2b38e` | CACHE-D01-01 **READY**, not commissioned | G2 DEV, G3 INFRA, G4 native, G5 consumer |
| OBJ-D01 | Ratified `0f989a3a` | OBJ-D01-01 PROPOSED at review; **READY** (G01 precommission) at `5d2c24993` | G02–G04, DOC-H02 |
| DOC-D01 | Ratified `b289dd5c` | DOC-D01-01 **READY (dependency-gated)** on OBJ-D01-01 being on main | H02 native |
| AI-D01 | OpenRouter E1 ratified `8cc16ef7` | AI-D01-01 **READY** subject to precommission checks | C01 (Critical), H01, H02 |
| WIKI-D01 | Ratified | -01 and -02 **READY** | Broad reconciliation and tooling |
| MONO-D01 | A1/A2/B1/B2 ratified; **C/D held** | -01 and -02 **PLANNER-BLOCKED** (R01-H01/H02); -03 READY, waiting on A1; -04 PROPOSED and planner-held | C, D |

**Method:** read the rules (architecture boundaries, review policy, target-driven renewal, code quality, stack data/server, git lifecycle/commits), all six dossiers, the key packet files, canonical stack rules and the source: OBJ and DOC create/revise paths, the cache tree, Models and Agents trees, Worker, API composition, Compose and the manifests. Checked the pinned `@temporalio/vercel-ai-sdk@2.0.0` plugin in `node_modules`. Two read-only discriminating checks:

- `node scripts/repo-tools/module-graph.mjs` (verified side-effect-free: no writes, spawns or network) exits 1 on the untouched baseline.
- An unprivileged `unshare --user --map-root-user --net` probe succeeds on this WSL host (only `lo` visible, uid 0 inside).

**Not done:** no installs, tests, provider calls or reads of `.env` contents; upstream documentation not re-fetched; lockfile not audited in depth; not every packet line read. Prior verdicts were read only after forming independent conclusions.

## 2. Executive verdict

The portfolio is coherent and conventional. Across six Designs there are no duplicated owners, no circular dependencies and no contradictory persisted semantics. The repository has moved from bespoke machinery to native mechanisms:

- **Cache:** 28 production files become 4 on native node-redis.
- **Object storage:** stays on the native AWS SDK, with real defects corrected.
- **Text versioning:** a justified, falsifiable custom delta codec.
- **AI:** the AI SDK and the Temporal plugin, with no agent framework.

**No new Critical or High findings** within the selected scopes. Existing gates stay as they are (AI C01/H01/H02, DOC H02, OBJ G02–G04, CACHE G2–G5, MONO R01-H01/H02).

The main weakness is at programme level. After this wave the foundations are built offline but cannot be run locally:

- No Redis, S3 or Temporal service exists in development, and nobody currently owns adding one.
- AI delivers a test, not a reusable runtime surface.
- Spend custody, authorization and the Worker host are still stubs.

The wave is enough to start designing domains and building them offline. It is not enough for the first playable experience.

## 3. Combined architecture and dependency graph

```text
apps/web ──▶ authn-web ──▶ authn/schemas        (browser; must never reach the boxes below)
apps/api ──▶ authn, db, observability   [future: domain packages, cache client, S3 client]
apps/worker (2-line fail-closed stub)   [future: domain workflows/activities + AiSdkPlugin(modelProvider)]

domain/library (stub) ──▶ text-versioning ──▶ object-storage ──▶ @aws-sdk/client-s3 → SeaweedFS | S3
        │                 (DOC: refs, codec)   (OBJ: putIfAbsent/get)
        └──▶ db (PostgreSQL: heads, views, metadata, publication)
domain/campaign (stub) ──▶ db, library
domain/storyteller (stub) ──▶ ai SDK, models, library(read)        workflow side: ai + @temporalio/vercel-ai-sdk/workflow
ai/models ──▶ ai, @openrouter/ai-sdk-provider (dev-only in E1), [future: Usage authority via composition]
ai/agents (legacy, H01) ◀── platform/storyteller-developer (legacy)
commerce/usage, entitlements, platform/authz: stubs        foundation/cache: optional, consumer-owned keys
```

- **Authority:** PostgreSQL owns mutable state and heads; object storage holds immutable bytes; Redis is a disposable acceleration layer only. These never overlap.
- **Settled seams:** OBJ to DOC; cache to its consumers.
- **Seams with no owner yet:** spend custody, authorization, Worker activation and optional local services.

## 4. Individual Design verdicts

**CACHE-D01: DEFENDED; PROCEED.**

- Replaces a custom executor, breaker, envelope, tiers and single-flight with `createClient`, native queue bounds, a ~20-line deadline race and capability-owned cache-aside.
- Deviations from defaults are evidence-backed: explicit `reconnectStrategy` because the default stops on `SocketTimeoutError`; `destroy()` because of the 6.4.0 shutdown fix. The packet reconciles `.agents/rules/stack-data.md`, which still says `quit()` and "default reconnect".
- Authority boundary is right: never locks, permissions, money or source of truth.

**OBJ-D01: DEFENDED; PROCEED (now READY subject to G01).**

- The two-operation port is justified by a real consumer (DOC) and by conditional-create and bounded-read semantics, not vendor abstraction.
- Source defects it fixes are confirmed: `isNotFound` conflates missing bucket with missing key; no destroy path; reads retain chunk lists (`packages/foundation/object-storage/src/object-storage.ts`, `s3-object-storage.ts`).
- Future media needs are additive (streaming/multipart, presigned URLs), not a rewrite.

**DOC-D01: DEFENDED; PROCEED once OBJ is on main.**

- Fixed-tuple header removes the hand-written JCS machinery; exact UTF-8 bytes preserved; SHA-256 identity.
- Single-hop delta anchor is the right compromise between Git pack chains and object-store request cost.
- The custom codec meets the burden of proof: existing tested code, measured savings and an explicit falsifier (≥35% savings, or return to design).
- `ref.format` is the correct seam for later format evolution.

**AI-D01: DEFENDED as direction; the packet is an offline SDK experiment.**

- Boundaries are correct: no agent engine, domain-owned workflows, the plugin instead of a custom runtime, spend custody outside AI.
- AI-D01-01 adds only dev dependencies and one test; after it lands nothing reusable exists in Models (PR-03).

**WIKI-D01: PASS.** Proportionate editorial corrections; plain Markdown annotations, no registry.

**MONO-D01 A/B: PASS; correct the two planner blocks.**

- Keeps pnpm and Turbo, native catalogs, a smaller `^build` graph; rejects Nx and new frameworks. Right call at 19 workspaces.
- The C/D hold is legitimate but leaves a boundary-enforcement gap (PR-06).

## 5. Unjustified complexity, with conventional alternatives

**PR-01 · Medium · DOC.** DOC reads the winner back even after a confirmed `written`.

- **Evidence:** `packages/foundation/document-versioning/src/document-versioning.ts:116-130` (`doCreate`) and the matching `doRevise` path; `work/designs/open/text-versioning/E1-DRAFT.md` §5 ("Every create/changed revise … then reads actual persisted winner").
- **Why redundant:** on `written`, the bytes were just encoded and their delta round trip verified. Readback cannot detect another writer's overwrite (it would read our own bytes); it only re-checks storage integrity, which S3 checksums cover (OBJ M04 checksum proof). A changed revise costs up to five S3 calls.
- **Correction:** keep readback for `already-exists` and `unavailable`; skip it for `written` once OBJ's checksum interoperability proof passes.
- **Deferral:** first consumer or after H02 native qualification; persisted format unchanged.
- **Closure:** a test asserts zero winner GETs after `written`, exactly one after `already-exists` or uncertain.

**PR-02 · Medium · AI-D01-01.** The offline test lane needs a Linux user-and-network namespace, `env -i`, a pre-import `/proc/net/dev` guard and a sentinel error, and is explicitly outside CI.

- **Evidence:** `work/changes/open/ai-d01-01-openrouter-offline/PROOF.md:10,30,70`; `SOURCE-MAP.md:14`.
- **Conventional alternative:** MSW `setupServer({ onUnhandledRequest: 'error' })` plus an explicit fixture `apiKey` and the provider's `fetch` injection. MSW is already in the repository (`pnpm-workspace.yaml` `allowBuilds: msw`, used by web). With Vitest — the default in `.agents/rules/code-quality.md:122-123` — this runs in ordinary CI.
- **Consequence:** proof runs only when the owner runs it, so it will not catch SDK-upgrade regressions, and it is Linux-only. It does work on this host (probe passed); not a blocker.
- **Disposition:** a focused impact review may swap the mechanism; otherwise defer to AI-D01's next evolution.
- **Closure:** the adapter contract suite runs in default CI, with unexpected egress failing the test.

**PR-03 · Medium (programme) · AI-D01, LLM-D01.** After AI-D01-01, Models still holds about 3,000 protected lines of retired paid-path wire and routing code (`src/requests/*`, `src/routing/*`) plus a dev-only adapter test, with no production composition.

- LLM-D01 (opened at `f15be51e5`) studies attempts, semantic validity and cumulative expense for the same package — risk of a second owner of retry and expense policy, against AI-D01's `maxRetries: 0` with every attempt separately admitted.
- **Correction:** treat LLM-D01 explicitly as AI-D01's next evolution, or limit it to consumer policy whose outputs land in `docs/technical/platform/inference.md` and the Models README.
- **Next AI evolution should cover:** an alias catalog via the AI SDK `customProvider`; authorized middleware plus a final `fetch` check before every physical send; H01 legacy retirement.
- **Closure:** one recorded owner for attempt and expense policy; a named next AI evolution.

**PR-04 · Medium · CACHE, OBJ, DOC, AI; owner MONO / code-quality.** Four sibling packages renewed together use three test mechanisms:

- Cache: TypeScript compiled through a second tsconfig, `node:test`, then a separate declarations `tsc` (five-step `test` script).
- OBJ and DOC: `.mjs` against `dist`.
- AI: `.ts` run directly by `node --test` inside a namespace.

Each is locally defensible; together they complicate B2's task graph (cache special-cased) and contradict the (D) default. **Deferral:** do not reopen Ready packets; converge on one mechanism the next time each package is touched. **Closure:** foundation packages share one documented test mechanism.

## 6. Extensibility gaps and future lock-in

**PR-05 · Medium · AI-D01; future owner USG-D01.** Durable model execution uses string model IDs, conflicting with AI-D01's "explicit V4 object, no string ID" principle (AI-D01-IR-M01).

- **Evidence (pinned `@temporalio/vercel-ai-sdk@2.0.0`):** `TemporalLanguageModel(modelId: string)`; `AiSdkPlugin({ modelProvider: ProviderV4 })`, one per Worker; the activity calls `model.doGenerate({ ...args.options })` with workflow-supplied options (`lib/activities.js:250`); `download` defaults to `createDownload()`; `imageModel` throws "Not implemented".
- **Consequences:** alias strings become identifiers recorded permanently in workflow history, so they must be stable or versioned; the trusted alias map is naturally a `customProvider` shared by direct and durable paths (no custom registry); workflow-supplied provider options reach OpenRouter 3.1.0, which lets call-level options override configuration, so the C01 pre-send check must strip or reject them inside the Activity.
- **Correction:** record in `inference.md` before H02. **Closure:** a stated alias stability/versioning rule and a C01 test rejecting a workflow-supplied option override.

**PR-06 · Medium · MONO C/A2; laws apply to all.** Law 2 says dependency direction is "enforced by lint and `pnpm repo:module-graph`".

- **Observed:** `module-graph` exits 1 on `efb40038b` with a false `@offscreen/web → @offscreen/authn` closure error and 87+ false unresolved-relative warnings (flagged files such as `scripts/repo-tools/process.mjs` exist).
- The browser deny list in `eslint.config.mjs:13-36,129` names legacy identities and does not cover `@offscreen/cache`, `models`, `agents` or the future `text-versioning`.
- This wave adds exports, a `./testing` subpath and a rename while enforcement is effectively missing.
- **Conventional fix ahead of the rest of C:** an allowlist for web packages via ESLint `no-restricted-imports`: only `@offscreen/*-web`, `design-system` and `@offscreen/*/schemas`. A2's parity correction (MONO-R01-H02) is the natural vehicle.
- **Closure:** a negative fixture where web importing `@offscreen/models` fails, and the law cites a gate that actually passes.

**PR-07 · Medium · future owner USG-D01; AI.** AI-D01 calls the "one justified custom abstraction" a `LanguageModel` middleware, but image and video spending cannot pass through it, and the Temporal plugin does not implement `imageModel`.

- If Usage's reservation and settlement API is shaped around text-model middleware, adding media means redesigning money custody.
- **Correction:** state now in USG-D01's brief that reserve, authorize and settle is modality-neutral, keyed by operation and physical send, with modality-specific enforcement points.
- **Closure:** USG E1 includes an image-generation scenario trace.

**PR-08 · Low · CACHE.** `@offscreen/cache` and `REDIS_URL` point at an evictable `allkeys-lru` instance, while `.agents/rules/stack-data.md:91` says Redis will also serve rate limiting and live fan-out, which need a non-evicting instance. **Correction:** decide now between `CACHE_REDIS_URL` and accepting a later rename (cheap: 4 files, no consumers).

## 7. Cross-design incompatibilities, missing owners, integration risks

**PR-09 · Medium (programme-critical) · CACHE, OBJ, DOC, AI.** Nobody owns optional local services.

- CACHE G2 and OBJ G02 wait on "counterpart agreement" from DEV and INFRA, which are archived.
- CACHE proposes a service started with `up redis`; OBJ proposes a separate `compose.object-storage.yaml` because `:?required` interpolation applies even to inactive profiles; Temporal (needed for H02) has no proposal.
- Without these services, OBJ G03, DOC H02 and CACHE G4 cannot be qualified locally.
- **Correction:** one small DEV evolution owning the convention for Redis, SeaweedFS and the Temporal dev server, via native Compose `profiles` or `include`, with database-only defaults unchanged.
- **Closure:** database-only start works with no new variables; each service starts independently in two isolated worktrees.

**PR-10 · Medium · OBJ; consistency with DB and CACHE.** `@offscreen/db` exports `readDatabaseConfig` and CACHE exports `readRedisConfig`; OBJ leaves its subtle config rules to each composition root: no fallthrough to the host's ambient AWS credentials for a local endpoint; plain HTTP only on loopback; rejection of half credential pairs; preservation of historical prefix normalization. API and Worker would both duplicate these (law 6). OBJ pass-01's "config in composition" remains correct for lifecycle; this concerns only where the parser lives. **Correction:** at G02 or first consumer, OBJ exports `readObjectStorageConfig`. **Closure:** one parser with negative tests, imported by every app.

**PR-11 · Medium · OBS; CACHE, OBJ, DOC.** Three telemetry seams are being invented separately: CACHE's `report` callback, OBJ's "operation/outcome" and DOC's "diagnostics". **Convention:** libraries depend only on `@opentelemetry/api` (no-op until an app starts the SDK through `@offscreen/observability/startup`). **Correction:** one line in `.agents/rules/stack-server.md`, adopted at each package's first consumer. **Closure:** no package-specific telemetry callback types.

**PR-12 · Medium · AI, DEV; credential isolation.** `apps/api/package.json:20` runs `node --env-file-if-exists=../../.env`. The owner reports the OpenRouter key is in root `.env` (`work/designs/open/ai-foundation/OPENROUTER-E1.md`); this review did not read that file. The provider resolves its key from the environment when none is passed, so the first API composition omitting `apiKey` would silently use the funded key. DEV already uses role-specific `.env.api` files. **Correction:** remove the root `.env` load or move the key out of root `.env`, and add "no ambient provider credential in any app process" to C01 closure.

**PR-13 · Medium · CACHE, OBJ, DOC, AI, MONO.** Shared files and the lockfile cross separate `implementation/*` branches (join order in §9). Combined-tree breakage paths:

- B1's source map names `packages/foundation/document-versioning/package.json`, which disappears after the DOC rename.
- B2 removes `pnpm run build &&` from OBJ and DOC test scripts, but their packets and READMEs assume self-building tests; DOC's portability test needs OBJ's built `dist/testing.js`.
- B2's cache baseline predates CACHE-D01-01.

MONO already says "refresh"; make it an explicit precondition. **Closure:** a recorded join order, with the lockfile regenerated and frozen-installed at each join to main.

**PR-14 · Low · records.** `work/changes/open/README.md` has stale MONO and DOC standing; the `hor-*` Changes say "integration pending" although they are on main; DOC's PROOF lacks the baseline-equal `module-graph` clause that OBJ's PROOF has (`work/changes/open/obj-d01-01-native-storage/PROOF.md:35`), although the gate is red on baseline.

**PR-15 · Low · MONO B1.** Zod 4.6.5 (nine manifests) versus 4.6.7 (AI), and `@types/node` 22.20.3 with a Node 24 engine. Converge before the first domain package using both AI and API schemas.

## 8. Future-change analysis

| Scenario | Path of change | Cost class |
|---|---|---|
| Second LLM provider | Add an `@ai-sdk/*` adapter to the `customProvider` catalog; provider-specific receipt extraction; the `fetch`-level check is generic | Localized: Models and Usage price catalog |
| Image generation | Domain activity calls the image model directly (no plugin support); bytes to OBJ `putIfAbsent` under a content-addressed key ≤32 MiB; metadata in DB; presigned GET added later | Localized, **if** PR-07 is settled now |
| Async video jobs | Temporal workflow polls the provider job ID (stored before polling); objects >32 MiB via streaming/multipart (`@aws-sdk/lib-storage`) in OBJ or called directly | Additive; needs the Worker host (PR-09) |
| Exact stories with forks | DOC fork = child under the same `textId`, no copying; heads in PostgreSQL. Forks shared across campaigns couple retention and erasure; fork-by-copy (new genesis) is the cheap escape | Domain decision (LIB/CAM); DOC unchanged |
| Large versioned collections | One object per revision; 2–5 S3 calls per write (PR-01); packing later is a new format and namespace selected by `ref.format` | Coordinated, no rewrite |
| Long-running Storyteller with write tools | Domain workflow, tools as activities, idempotent operation IDs, Campaign admission; Temporal history limits will need `continueAsNew` or payload references | Coordinated; no AI framework needed |
| Rate limiting and fan-out | Separate non-evicting Redis instance and client | Cheap if PR-08 decided |
| Many dev environments | Compose project per checkout; API port fixed at 3001 | Blocked on PR-09 for optional services |

Stable cores worth keeping: OBJ's outcome contract, DOC's ref/hash/header, the cache-aside rules, and spend custody outside AI.

## 9. Construction order, parallelism and custody

1. **Before commissioning:** correct MONO R01-H01/H02; confirm OBJ-D01-01 G01 (readiness now recorded); fix stale records (PR-14).
2. **Parallel and independent:** WIKI-01/-02 (sole `STATUS.md` writer); OBJ-D01-01 (no lockfile change; join to main first, DOC depends on it); CACHE-D01-01; AI-D01-01; MONO-01/-02 once corrected (writers of root `package.json`, `.github/workflows/code.yml`, `eslint*`).
3. **Lockfile joins to main, serialized:** CACHE → AI → DOC-D01-01 (branched from main containing OBJ; renames the importer) → MONO-03 B1 (refresh manifest matrix after the three above) → MONO-04 B2 (update OBJ/DOC/cache test-command docs).
4. **One writer at a time per file:** `packages/foundation/README.md` OBJ → CACHE → DOC; `docs/technical/platform/persistence-and-caching.md` OBJ → CACHE; `packages/README.md` OBJ → DOC; `tools/verification/package.json` CACHE, then B1; `code.yml` A1, then B2.
5. **Held:** CACHE G2–G5, OBJ G02–G04, DOC H02 and v1 physical retention, AI C01/H01/H02, MONO C/D (except the PR-06 allowlist slice).

## 10. Is this wave enough to advance toward domain development?

| Design | What exists after this wave |
|---|---|
| CACHE, OBJ, DOC | Reusable packages, built offline |
| AI | Offline SDK experiment only |
| MONO | Truthful CI, plus catalogs |
| WIKI | Corrected orientation documents |
| Any | No usable local service, no qualified native integration, no activated product capability |

**Enough for:** designing Library and Campaign, building them offline against `LocalObjectStorage` and PostgreSQL, designing Storyteller with `MockLanguageModelV4`.

**Missing before the first playable** (not commissioned here):

1. Local platform services: Redis, S3 and the Temporal dev server (PR-09).
2. USG-D01 money custody, modality-neutral (PR-07) — the actual closure path for C01.
3. Minimal AUTHZ-D01 ownership; every foundation assumes "authorized before".
4. The next AI evolution: production composition plus H01 retirement, absorbing LLM-D01 (PR-03, PR-05).
5. Worker activation with the first durable consumer (H02).

## Final verdict

| Scope | Verdict |
|---|---|
| CACHE-D01 / -01 | DEFENDED; **PROCEED** to commission |
| OBJ-D01 / -01 | DEFENDED; **PROCEED** (READY subject to G01 at `5d2c24993`) |
| DOC-D01 / -01 | DEFENDED; **PROCEED**, dependency-gated on OBJ on main; PR-01 deferred |
| AI-D01 / -01 | DEFENDED; **PROCEED** (PR-02 optional); funded, durable and retirement work **EVIDENCE-GATED** |
| WIKI-D01-01/-02 | **PASS**; proceed |
| MONO A1/A2 | **REQUIRES CORRECTION** (existing R01-H01/H02) |
| MONO B1/B2 | **PROCEED** after the join order; C/D **HELD** |
| Native qualification and activation (all) | **EVIDENCE-GATED**, programme-blocked on PR-09 |

**Overall:** **COHERENT and CONVENTIONAL**. No new Critical or High findings. Medium findings PR-01–PR-07 and PR-09–PR-13, and Low findings PR-08, PR-14 and PR-15, are recorded with proposed owners and do not start another review cycle. Highest-value follow-ups: PR-09, PR-07, PR-12, PR-06.
