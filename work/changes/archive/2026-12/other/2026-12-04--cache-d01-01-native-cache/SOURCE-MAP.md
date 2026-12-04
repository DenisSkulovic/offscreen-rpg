# CACHE-D01-01 | Source map

**Inspected:** main `fc4c013ab2b8d8c11ea7bca22aef848a68912ba3`. Full tree was not truncated. Ratified target `35c2b38ed7c171ad0f18c607c877555c560a107c`; cache workspace, verifier, lockfile and relevant rules unchanged across the ratification/parallel DOC and MONO planning commits. Owner-run path-only census at this exact HEAD: 9 environment, 22 retired-export/command, 7 SDK/resource paths (groups overlap); earlier narrow manifest/source census at `ff0926bfe4facec90ec7a81f37f07a0ce3cbad18`. All 17 legacy unit test names and distributed harness test names reviewed, with selected assertion bodies and prior independent inspection. No observed current app/domain caller. These checks cover tracked references, not untracked files, local worktrees or actual runtime processes. Fresh material drift is a planner stop, not an assignment to an implementation worker.

## Exact write / deletion map

All paths relative to repository root. Counts are planned based on inspected tracked files, not a claimed diff. No removal of unlisted paths. Parent coordinates shared paths; no writes to another active Design.

| Owner | Files and intended action |
| --- | --- |
| T01 | `packages/foundation/cache/package.json`, `src/index.ts` modify; `src/{config,client,deadline}.ts` add; retire exactly 27 source files listed below. Keep `tsconfig.json`. |
| T02 | `packages/foundation/cache/tsconfig.test.json` modify; retire exactly 20 test files below; add `test/unit/{config,client,deadline}.test.ts`, `test/integration/redis.test.ts`, `test/public/exports.test.mjs`, `test/public/declarations.ts`; latter two excluded from ordinary TS test compilation and used only after build. T01 owns the exact manifest script. |
| T03 | `tools/verification/package.json`, `tools/verification/runner/{catalog,cli,plan,execute}.mjs` modify; retire `tools/verification/suites/packages/cache/{adapter.mjs,adapter.test.mjs,manifest.mjs}` only. |
| T04 | `tools/verification/runner/{catalog,cli,plan,execute,report}.test.mjs` modify; preserve other suites, resources and engine. |
| T05 / parent | `packages/foundation/cache/README.md`, `packages/foundation/README.md`, `.agents/rules/stack-data.md` Redis section, `docs/technical/platform/{persistence-and-caching,verification-programmes}.md` relevant cache sections; `pnpm-lock.yaml` exclusively regenerated at final join; no other manifest churn. |
| Preserved | `apps/**`, `compose.yaml`, `infra/**`, `tools/verification/resources/**`, `scripts/repo-tools/**`, global runner engine other than explicit T03 seam, other package sources/docs, legacy resources/history, root script surface, CI configuration, migration/data. |

### Exact package deletions

Under `packages/foundation/cache/src/`:

```text
codecs/bytes-codec.ts
codecs/index.ts
codecs/json-codec.ts
core/cache-key.ts
core/cache-policy.ts
core/cache-store.ts
core/cache-telemetry.ts
core/disabled-store.ts
core/index.ts
core/test-stores.ts
memory/index.ts
memory/memory-store.ts
memory/tiered-store.ts
memory/weighted-lru.ts
redis/adapter-commands.ts
redis/cache-adapter.ts
redis/command-executor.ts
redis/envelope.ts
redis/index.ts
redis/redis-circuit-breaker.ts
redis/redis-config.ts
redis/redis-connection.ts
redis/redis-store.ts
resilience/bulkhead.ts
resilience/single-flight.ts
strategies/bind-cache.ts
strategies/index.ts
```

Under `packages/foundation/cache/test/`:

```text
unit/codecs/codecs.test.ts
unit/core/cache-key.test.ts
unit/core/cache-policy.test.ts
unit/core/stores.test.ts
unit/memory/memory-store.test.ts
unit/memory/tiered-store.test.ts
unit/memory/weighted-lru.test.ts
unit/public/exports.test.ts
unit/redis/cache-adapter.test.ts
unit/redis/command-admission.test.ts
unit/redis/redis-config.test.ts
unit/redis/redis-connection.test.ts
unit/redis/redis-store.test.ts
unit/resilience/origin-bulkhead.test.ts
unit/resilience/single-flight.test.ts
unit/strategies/cache-aside.test.ts
unit/strategies/cache-telemetry.test.ts
distributed/harness.mjs
distributed/harness.test.mjs
distributed/worker.mjs
```

### Remaining external references — disposition closed

| Exact paths / anchors | Classification and action |
| --- | --- |
| `tools/verification/package.json` (both cache workspace and redis 5.8.2); `pnpm-lock.yaml` cache/verification importers | Only non-cache declared dependency. Remove both verification dependencies (resource helpers use `redis-cli`, no SDK import). Keep manifest name/private/type; delete empty dependencies object. Pin cache 6.4.0, remove cache lru-cache only, let lock generation retain any other dependency still used. |
| `tools/verification/runner/catalog.mjs` `CACHE_SUITE_REGISTERED`, `buildVerificationCatalog`, `resolveSubject`; `cli.mjs:buildVerificationExecutionDeps`; `plan.mjs:materializeExecutionPlan` | Retire registration/adapter/cache definitions in all three. No global grouped-discovery fix, no new verifier manifest. |
| `tools/verification/runner/{catalog,cli,execute,plan,report}.test.mjs`; `suites/packages/cache/{adapter,adapter.test,manifest}.mjs` | Old profile/CA assertions and injected generic runner tests. Retire cache suite, migrate generic assertions by TASKS. |
| `infra/images/release/{prepare-runtime-tree.sh,release-process-env-shim.mjs}`, `infra/verification/release-acceptance/content-bootstrap/build.sh`, `infra/images/tests/native-artifacts.test.mjs` | Legacy image assembly copies shim; current `infra/images/Dockerfile.api` never loads it, native-artifacts test disallows it in new image. Keep recovery routes/shim and historical environment whitelist untouched. No new app receives old settings. |
| `tools/verification/resources/redis/{docker-plan.mjs,docker-plan.test.mjs,docker.mjs,docker.test.mjs,docker-fault.test.mjs}`, `infra/platform/redis/chart/values.schema.json` | Independently owned historical resource tools/pin 8.2.1; helper explicitly refuses reuse of supplied REDIS_URL. No new SDK dependency. Preserve, do not invoke; not the new Redis qualification authority (old CLI credential-in-URI and image pin are not approved new usage). |
| `scripts/repo-tools/{code-health,module-graph}.test.mjs` | Synthetic file names/dependency edges in test fixtures, not production imports. Preserve. |
| `.agents/rules/stack-server.md` | Generic environment naming/secret hygiene, not obsolete Redis settings; keep. |
| `docs/runbooks/local-development.md` | Legacy lab text (old stack:up and snapshot cache). DEV/WIKI owner reconciliation, not current host runbook; preserve and do not activate. |
| `.agents/knowledge/caching-and-performance.md`, `.agents/skills/cache-performance-review/SKILL.md`, `docs/technical/README.md` | Link to cache README or general principles; remain valid with native package and same path. No new generic mechanism authorized. |
| `docs/technical/platform/topology.md` | Dated former domain/package layout includes typed cache exports in the historical topology section; retain as dated architecture evidence, no assertion of current deployable consumer. WIKI owner owns full stale topology reconciliation. |
| `packages/foundation/README.md`, `.agents/rules/stack-data.md`, `docs/technical/platform/persistence-and-caching.md`, `docs/technical/platform/verification-programmes.md` | Current owners, update exact sections on cutover. No changes to SQL/OBJ/DOC rules or historical receipts. |

### Preserve vs retire test behavior

- Codecs, core stores/key/policy: retire fake byte store/hash protocol and null-hit semantics; retain malformed/schema/identity/size and explicit absence behavior at config/native/representative consumer boundary. No negative caching.
- Memory tier/weighted LRU: retire L1 copy/expiry/promotion; native eviction/TTL proof G4. No replacement memory cache.
- Public exports: replace with root import smoke and refused five subpaths. Legacy compiled `dist` must not survive package export tests; clean only owned untracked generated dist/build outputs, never linked or tracked directories.
- Redis adapter/config/connection/command-admission/store: preserve config refusal/redaction, safe reporter, dynamic readiness, deadline/late settlement, bounded queue until physical reply/disconnect, shutdown/reconnect/no replay, native expiry/DEL and malformed/oversize miss. Retire breaker counters, fresh custom generations, Base64 envelope and startup-enabled snapshots.
- Bulkhead/single-flight: retire framework tests; proof of bounded origin under actual workload remains G5. No blanket coalescing replacement.
- Cache-aside/telemetry: retain observed immutable identity and full projection validation, old reader/new writer race and observation expiry, no TTL renewal/upward jitter, origin failure propagation and cache/telemetry failure cannot mask authoritative result. Test representative fixture at G4 and actual consumer at G5; no strategy registry.
- Distributed harness: retire with caller; preserve historical receipts and reusable independent resource tools, no live old scenario claims. Reuse 4/4 owner transport probe as historical specimen only; qualification must exercise constructed package/actual SDK and real Redis.

**Shared custody:** MONO-D01 is concurrently investigating tooling; lockfile and verification runner cannot have simultaneous writers. Canonical storage page and data rules also have other owners; only selected cache sections, not wholesale old file replacements. On changed write/caller scope or missing agreement, return exact conflicting path to planner. No cross-Design cleanup.
