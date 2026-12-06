# WRK-D01 E2 | Native worker roles and educational reference workloads

**Status:** open design investigation / candidate, not ratified, not construction-ready.  
**Scope:** secondary Wave VII; generic execution hosting, native transport engineering and isolated reference workloads.  
**Repository:** `DenisSkulovic/offscreen-rpg`, `main`, original investigation `69133af48da127172d9d618db491411dfdee315f`; focused convergence refresh `d0055c6ca4e96463e6469f0d0cda419aac79662d`, 2026-12-06. Both are published source snapshots; no native proof.  
**Predecessor:** archived WRK-D01 E1 (`work/designs/archive/worker-pod/README.md`); archived TMP-D01 remains retired.  
**Authority:** owner explicitly requested this investigation; no production implementation, service provisioning, paid calls, deployment, or change to binding architecture laws authorized. All code below is illustrative composition, not executed or compiled proof.

## 1. Decision summary and boundaries

One generic application, explicitly compiled roles, ordinarily one role per process. Five different native mechanisms, not a universal execution abstraction. The ordinary product host acquires only real product workloads. A separate non-production build and entrypoint of the Worker supplies five isolated educational demonstrations. No production transport is activated by accepting this candidate. No educational handler may obtain product credentials, import product mutations or spend funds.

| Decision | Candidate direction | Authority/status |
| --- | --- | --- |
| WRK-E2-D01 | Preserve native SDK semantics and thin composition; no shared transport interface | Existing law; retain |
| WRK-E2-D02 | Educational exception to real-product-consumer prerequisite, scoped to five named specimens | Owner decision required; exact amendment below |
| WRK-E2-D03 | Separate lab entrypoint/build; one role per process; app-local test-only fixtures, no app-to-tools edge or product authority | Proposed; owner ratification required |
| WRK-E2-D04 | Choose amqplib, BullMQ Redis, Confluent JS conditional on install proof, existing pg, existing Temporal pin | Proposed pins, no installation authorized |
| WRK-E2-D05 | DUR owns first actual Temporal host construction; WRK specifies hosting contracts, not Story Play semantics | Preserve ownership; DUR reconciliation required |
| WRK-E2-D06 | Fixed conservative initial concurrency; native SDK recovery or small direct role-local lifecycle | Proposed; tune only from evidence |
| WRK-E2-D07 | INFRA/DEV own isolated optional service environments; no all-broker default stack | Coordination required; no provisioning |

Non-goals: worker framework, dynamic plugin registry, generic envelope/ack/receipt/job interface, custom scheduler, retry engine, autoscaler, heartbeat registry, speculative foundation adapters, business tables, product workflow or finance redesign. Do not revive `@offscreen/temporal-runtime`. The educational purpose is itself real, but is not a production-use case. No additional transport is presently justified; SQS/cloud pub-sub and database polling could be useful later for an explicit workload, not added merely to complete a catalog.

## 2. Source and governance baseline

The owner supplied `a86e04ecc`; remote `main` was refreshed to `69133af48` (Wave VI independent-review R1 corrections). Local working tree, pending local commits, running services, and unpushed changes are not visible through this read-only session.

| Source anchor | Observation / consequence |
| --- | --- |
| `AGENTS.md`, `CHATGPT.md` | Repository-first; explicit authority; scoped text handoff with maintained engine; moving branch is not itself a conflict |
| `.agents/rules/architecture-boundaries.md` | Generic faceless Worker, native SDKs, role selection, workload owner retains execution semantics, no speculative adapters; role env variable is not a security boundary |
| `.agents/rules/stack-server.md`, `stack-data.md` | Native libraries, typed startup validation, package-owned domain logic, standard SQL pool, no app-level business SQL |
| `work/designs/archive/worker-pod/{README,FIRST-WORKER,GUIDANCE,REVIEW}.md` | E1 intentionally fail-closed, completed at source level, not native operational qualification; no real workload, no worker image/deployment enabled |
| `work/designs/archive/temporal-runtime/{README,DESIGN,GUIDANCE,SDK-LIFECYCLE,REFERENCES}.md` | Removed wrapper; historical specimens and analysis are evidence, not active architecture |
| `docs/Denis_stuff_dont_delete/what_does_worker_app_look_like_inside_{1,2}.md` | Owner direction: generic configurable host; professional examples, separate native semantics, thin composition, lifecycle and resource controls |
| `apps/worker/src/main.ts` | `console.error('Worker has no compiled workload.'); process.exitCode = 1;` |
| `apps/worker/test/start.test.mjs` | Legacy `WORKER_ROLE=temporal-probe`, `TEMPORAL_ADDRESS=secret-canary:7233` must fail closed, exact stderr/no stdout; retain regression for unknown/unavailable product roles |
| `apps/worker/package.json`, `tsconfig.json` | Plain tsc build/typecheck, Node test, `node dist/main.js`; no runtime deps; no workload registration |
| root `package.json`, `pnpm-workspace.yaml` | Node `>=24.19.0 <25`, pnpm `11.19.0`, TS `5.9.3`, Node types `22.20.3`; existing narrow build-script policy |
| DB / OBS package manifests | `pg@8.23.0`, `@types/pg@8.23.1`, `zod@4.6.5`; use existing `@offscreen/observability` Pino/OTel rather than new telemetry stack |
| `compose.temporal.yaml`, `compose.redis.yaml` | Optional existing service definitions; Temporal local pinned image/digest and per-checkout namespace/volume; ordinary stack does not acquire all brokers |
| `work/designs/open/durable-agent-execution/E2-CANDIDATE.md` | DUR R1 not ratifiable yet; first Story Play workflow/activity composition owned by DUR; substantive content/custody/versioning issues remain there |
| `work/designs/open/foundation-integration/`, `work/designs/open/agent-delegation/` | FND/DEL design changes must not turn this host into an agent runtime/delegation manager; ordinary tool invocation and admitted child execution remain capability concerns |
| `work/changes/open/wave-v-writer/README.md` | Source progress and open work, not permission to implement Wave VII; current WVW status notes can differ from active local construction |

Selected branch comparisons at inspection: `implementation/domain-wave-v` behind main by 6 with zero ahead; `change/agf-06-durable-specimen` behind by 156 with zero ahead; `implementation/durable-execution` historical, behind by 1979 with zero ahead. These observations do not exclude unpushed or other concurrent work. The recent convergence record reports WVW-04 construction; the Wave V register had previously listed it planned. Do not infer the live worktree from either document. Before any construction, refresh relevant heads/changes and resolve actual path ownership with DUR and the construction coordinator. No source modifications are needed by this design handoff.

Evidence limitations: repository files and pinned upstream source inspected through read-only retrieval, not a local clone. Relevant archived dossier sections and owner notes inspected, but not every archived attachment or line exhaustively re-read. No installed-SDK, native broker, container, production or load tests run. This is a candidate with explicit proof gates, not an acceptance receipt.

## 3. Narrow owner-law amendment (proposal only)

In `.agents/rules/architecture-boundaries.md`, the `Refused outright` paragraph currently ends its prohibited-item enumeration with:

> and RabbitMQ/Kafka adapters before a first real use case.

Propose replacing that phrase, preserving all other prohibitions and following sentences, with:

> and production RabbitMQ/Kafka adapters before a first real product use case. A ratified WRK design may admit bounded, explicitly selected, provider-free native-SDK educational specimens for named transports without a product consumer, only in a non-production build and entrypoint, isolated disposable environments, without product credentials or product authority, without default activation, and without speculative shared adapters. This exception does not authorize construction, deployment, or later production activation.

This applies to the five named WRK-E2 specimens only. Other future specimens require a separate named owner decision. Record the owner's actual ratification through the existing design lifecycle before editing the law. This handoff does **not** edit the law, alter retired E1 records, or grant implementation authority. If rejected, retain E1 and defer the four non-product transport examples (and keep ordinary SDK tests only as separately authorized). No silent abandonment of the educational requirement.

## 4. Professional baseline and client selection

Evidence inspected 2026-12-06. Pins are candidates, not promises of compatibility; commit exact lockfile and target-image proof only in a commissioned change. Exact package versions below are the selected direct dependencies for the proposed specimens. Use existing workspace catalog conventions; do not introduce a second package manager or dependency resolution policy.

| Technology | Candidate dependencies | Alternatives and selection |
| --- | --- | --- |
| Temporal | `@temporalio/worker`, `@temporalio/workflow`, `@temporalio/activity`, `@temporalio/client`, `@temporalio/testing`, all `1.24.0` where directly imported | Official native TypeScript SDK; reuse DUR's pin. Rust/Core native binary, sandbox/bundle, native runtime. No wrapper. Testing only in lab/test closure. |
| RabbitMQ | `amqplib@2.4.3` | Native AMQP 0-9-1, built-in declarations, no runtime dependencies in inspected manifest, Node >=18. Now supports opt-in automatic recovery. Older amqplib + amqp-connection-manager is unnecessary until native recovery proves inadequate; CloudAMQP's JS client is a credible alternative, not a second installed client. |
| BullMQ | `bullmq@6.7.12` (Redis backend) | Established TypeScript job queue with native concurrency, lock/stall handling, retry/backoff, delayed jobs. Prefer it to legacy Bull or hand-written Redis Lua/queue. Use connection options directly; no direct ioredis dep unless actual code imports it. Inspect transitive native optional components/build scripts. |
| Kafka | `@confluentinc/kafka-javascript@1.11.1` | KafkaJS `2.2.4` is pure JS, built-in types, easier deployment, but listed stable release dates to 2023; do not call it abandoned solely from release cadence. Confluent's current release is actively maintained and includes librdkafka `2.16.0`; its promise API is familiar but not identical to KafkaJS. Prefer Confluent conditional on Node 24 and target-native install/security proof. No fallback at runtime. |
| PG notifications | `pg@8.23.0`, `@types/pg@8.23.1` (dev) | Existing node-postgres direct Client/EventEmitter support. `pg-listen` would add a reconnect abstraction, unnecessary for a single dedicated listener and simple reconciliation. Do not select pg-native. |
| Lab config/logs | `zod@4.6.5`; existing `@offscreen/observability` workspace dependency where needed | Parse once, redact errors. Existing Pino/OTel setup for product; lab logs local by default, no telemetry network export. |

### Compatibility and supply-chain gates

- Temporal pinned Worker sources expose fixed slot settings, `tuner` (mutually exclusive with fixed execution counts), `shutdownGraceTime`, `shutdownForceTime`, `run`, and `shutdown` (only while RUNNING). Native runtime and connection ownership matter. The repository has historical pinned SDK analysis, not a currently qualified Worker deployment. Upstream issue [#2745](https://github.com/temporalio/sdk-typescript/issues/2745), dated 2026-11-27, reports fatal activity poll errors leaving `Worker.run()` unsettled including 1.24.0. Treat as a specific defect report, not proof our environment reproduces it. DUR and WRK must assess before activation. External process deadline remains mandatory.
- amqplib 2.4.3 pinned source has `recovery`, `initialMaxRetries`, `waitForConnect: false`, `waitForConnect()`, `setup(model)` on each connection. Review actual installed types and behavior; older recipes assuming amqplib lacks recovery are not evidence for this pin. Attach `error` listener even with recovery enabled.
- BullMQ release 6.7.12 contains a security-fix release; inspected tag's package.json reports 6.7.10. This discrepancy must be resolved against actual registry tarball metadata, integrity, advisory and installed source before selecting the final lock pin. Do not present tag inspection as installed 6.7.12 verification. Evaluate current patched versions then, not `latest` floating installs.
- Confluent binding builds against Node ABI using `node-pre-gyp` with fallback to local build. Platform, libc, CPU architecture, native OpenSSL/librdkafka artifacts and Node ABI must match. Upstream version-specific support guidance and current support guidance are not uniform on Node 24 and pnpm. Run explicit install under repository Node 24.19/pnpm 11 in the intended Linux image, load binding, report librdkafkaVersion and artifact provenance, connect to disposable broker, verify TLS/SASL option behavior. If no supported artifact, do not silently allow arbitrary build scripts or downgrade app Node. Return exact incompatibility for owner choice (supported separate lab image vs KafkaJS reference vs newer approved Confluent version). This is a planner gate, not a vague coding-agent research task.
- Run locked dependency/security advisory check, inspect exact transitive install scripts, native libraries and licenses, include native binary in SBOM. Use narrowly reviewed pnpm `allowBuilds` entries only when required. Never enable all builds. Do not alter global app runtime or lockfile for these docs. Lab devDependencies can affect workspace installation even if excluded from production images: verify ordinary filtered build/install and container closure; if native dependency isolation requires a separate lab package, resolve that narrowly before adding it. Do not assume `devDependencies` alone establish security.

### Upstream evidence register

Use upstream source/documentation as behavioral reference; examples are not turnkey production implementations. Pinned source links matter more than moving tutorials.

- Temporal: [TypeScript samples](https://github.com/temporalio/samples-typescript/tree/main/hello-world), [Worker options v1.24.0](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/worker/src/worker-options.ts) (blob `9e56b66a1275cfb331bb22854a804cf117033941`), [Worker implementation](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/worker/src/worker.ts) (blob `8dd48c31de14522c1bb7061fd8efff8836eff372`), [Runtime options](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/worker/src/runtime-options.ts) (blob `c04bb08037ed195208affff918d2e0ffb6e878eb`), [Worker performance](https://docs.temporal.io/develop/worker-performance), [activity cancellation](https://docs.temporal.io/develop/typescript/cancellation). Archived TMP SDK-LIFECYCLE records pinned late-create/Runtime observations. Defect: #2745 above.
- RabbitMQ: [acknowledgements and confirms](https://www.rabbitmq.com/docs/confirms), [consumers](https://www.rabbitmq.com/docs/consumers), [quorum queues](https://www.rabbitmq.com/docs/quorum-queues), [DLX](https://www.rabbitmq.com/docs/dlx), [amqplib v2.4.3 README/recovery examples](https://github.com/amqp-node/amqplib/blob/v2.4.3/README.md), [manifest](https://github.com/amqp-node/amqplib/blob/v2.4.3/package.json), [types](https://github.com/amqp-node/amqplib/blob/v2.4.3/index.d.ts), [channel API](https://amqp-node.github.io/amqplib/channel_api.html).
- BullMQ: [releases](https://github.com/taskforcesh/bullmq/releases), [worker options pinned](https://github.com/taskforcesh/bullmq/blob/v6.7.12/src/interfaces/worker-options.ts), [processor types](https://github.com/taskforcesh/bullmq/blob/v6.7.12/src/types/processor.ts), [workers](https://docs.bullmq.io/guide/workers), [connections](https://docs.bullmq.io/guide/connections), [graceful shutdown](https://docs.bullmq.io/guide/workers/graceful-shutdown), [concurrency](https://docs.bullmq.io/guide/workers/concurrency), [retry](https://docs.bullmq.io/guide/retrying-failing-jobs), [stalled jobs](https://docs.bullmq.io/guide/workers/stalled-jobs), [sandboxed processors](https://docs.bullmq.io/guide/workers/sandboxed-processors), [cancelling jobs](https://docs.bullmq.io/guide/workers/cancelling-jobs).
- Kafka: [Confluent client overview version 1.11](https://docs.confluent.io/kafka-clients/javascript/1.11/overview.html), [migration from KafkaJS](https://docs.confluent.io/kafka-clients/javascript/current/migration.html), [Confluent pinned release](https://github.com/confluentinc/confluent-kafka-javascript/releases/tag/v1.11.1), [manifest](https://github.com/confluentinc/confluent-kafka-javascript/blob/v1.11.1/package.json), [promise consumer source](https://github.com/confluentinc/confluent-kafka-javascript/blob/v1.11.1/lib/kafkajs/_consumer.js), [KafkaJS releases](https://github.com/tulios/kafkajs/releases), [KafkaJS consumption](https://kafka.js.org/docs/consuming). Do not assume parity of run/commit/rebalance semantics from migration API names.
- PostgreSQL: [LISTEN](https://www.postgresql.org/docs/18/sql-listen.html), [NOTIFY](https://www.postgresql.org/docs/18/sql-notify.html), [node-postgres Client](https://node-postgres.com/apis/client), [pinned node-postgres implementation](https://github.com/brianc/node-postgres/blob/pg%408.23.0/packages/pg/lib/client.js), `_handleNotification` emits `notification`.
- Deployment: [Kubernetes pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/), [KEDA scalers](https://keda.sh/docs/latest/scalers/). Scaling remains optional and externally controlled.

## 5. Meaningful differences, not an interchangeable interface

| Property | Temporal | RabbitMQ | BullMQ | Kafka | PostgreSQL LISTEN |
| --- | --- | --- | --- | --- | --- |
| Native work unit | Workflow task, activity | AMQP delivery | Redis-backed job | Record within partition | Transient notification |
| Durable source | Workflow history / task queues | Durable broker topology, persistent confirmed publish | Redis job data/locks, persistence configuration | Retained append-only log | None for notification; separate durable data |
| Completion | SDK reports workflow/activity outcome | Manual ack on original channel | SDK transitions job state | Offset progress for group | None |
| Failure | Activity retry policy, workflow failure/cancel | Unacked delivery redelivered; nack/DLX | Attempts/backoff, stalled recovery | Replay from committed offsets; owner retry policy | Lost signals require state reconciliation |
| Ordering | Deterministic workflow history | Queue delivery order with concurrency/redelivery caveats | Queue priority/delay/concurrency affect completion | Per partition, not topic-wide | Commit order; duplicates can fold in same tx |
| Scaling | Compatible workers for same task queue | Competing consumers | Competing Workers | Consumers in group up to partition count | Broadcast to listeners, not competing queue |
| Best teaching example | Recoverable two-stage computation | Routing + manual delivery custody | Delayed/retrying job | Per-key order and replay | Wakeup + refresh durable version |

No transport makes external effects exactly once. Native completion is permitted only after the operation's required durable state/effect custody. For a database operation, use existing owner idempotency and transaction boundary; for paid provider effects, DUR/Usage/Models own admitted attempt, financial reservation, settlement and recovery. No fallback to another transport on failure. Do not treat delivery tag, offset, job ID or Temporal activity attempt as an authorization grant. A retry of uncertain external effect must follow owner recovery, never blindly issue a second paid request.

## 6. Physical structure and ownership

Current tracked Worker tree (exact five files):

```text
apps/worker/
  README.md
  package.json
  tsconfig.json
  src/main.ts
  test/start.test.mjs
```

Proposed target, subject to reconciliation with DUR's actual implementation; lab roles illustrative file anchors, no empty folders or interfaces created now:

```text
apps/worker/
  README.md                         # actual entrypoints and isolation
  package.json                      # ordinary build/start unchanged; explicit lab scripts
  tsconfig.json                     # product source only
  src/
    main.ts                         # DUR first real product composition, NOT WRK-E2 edit
    ...                             # DUR-selected hosting/config shape, review before adding
  test/start.test.mjs               # fail-closed for unsupported product roles
  tsconfig.lab.json                 # separate compilation, dist-lab output only
  lab/
    main.ts                         # explicit closed switch, lab admission
    config/env.schema.ts            # discriminated union, role-local required keys
    roles/
      temporal.ts                   # native SDK specimen composition
      rabbitmq.ts                   # native connection/channel + lifecycle
      bullmq.ts                     # native Worker + events
      kafka.ts                      # native consumer + group lifecycle
      postgres-notify.ts            # native Client + coalesced reconciliation
    fixtures/                      # non-product test-only inputs and effects
      temporal/{workflows,activities,producer}.ts
      rabbitmq/{handler,producer}.ts
      bullmq/{processor,producer}.ts
      kafka/{handler,producer}.ts
      postgres-notify/{state,producer}.ts
  test/lab/                         # process-level proof, no default native runs
    admission.test.mjs
    ...                             # add focused transport test as each is implemented
```

The recommended D03 layout keeps synthetic fixture modules under the separate app-local `lab/fixtures` tree. It replaces the earlier optional `tools/worker-lab` workspace proposal before acceptance. The actual `pnpm-workspace.yaml` includes `tools/*`, but that does not authorize an `apps -> tools` dependency: the binding architecture law specifies `apps -> packages`, and the renewed monorepo candidate's project-level graph cannot alone prove emitted artifact isolation. Avoid the unnecessary reverse-zone edge and a new fixture workspace. These are non-product test specimens, not business logic or a new foundation package. No product `src/` import may reach them; prove compilation, runtime dependencies, image and environment isolation, not merely a devDependency label. If external orchestration is later needed, an authorized tool may drive the executable as a process without creating an app-to-tools import. Existing application README owns exercise commands and receipts; no new workspace is required. This is a recommended layout within the unratified educational exception, not an adopted architecture-law change. No capability or native exercise is removed. No production bundle contains lab main, fixture workflow, producer or lab credentials. Lab is a distinct executable under the same Worker application, not an always-on auxiliary service. No generic `Transport`, `WorkerAdapter`, `Job`, `Ack`, `RetryStrategy`, `register()` or `startAll()` type. No import-all transport side effects before role selection. Fixed literal `switch` and fixed module paths; an explicit lazy import of a compiled known module is fine, dynamic name-to-module lookup is not.

### Package / owner boundaries

| Area | Owns | Explicitly does not own |
| --- | --- | --- |
| Worker app / WRK | Native connection acquisition, validated role config, registrations supplied by packages, process lifecycle, operational signals | Business handlers, persistence, workflow strategy, finance |
| DUR / Story Play | First production workflow/activity exports and starter/attempt contract, admission/recovery/settlement, first real host construction | New generic transport framework |
| FND / DEL / Agents | Admitted agent operations, tool/delegation semantics and execution contracts | Broker role selection |
| Domain / Usage / Models / DB | Durable business state, idempotency, SQL, paid-effect custody and authorization | Generic worker tables or scheduler |
| INFRA / DEV | Images, isolated service endpoints, resource budgets, deployment, security and optional local services | Business retries and workload implementation |
| OBS | Shared Pino/OTel policy, collection and privacy | Additional product telemetry stack |
| Lab fixture modules | Synthetic handler/producer data and isolated exercises; test-only build | All product execution, payment and external providers |

### DUR coordination

DUR E2 R1 selects `packages/domain/story-play/src/{workflows,activities,admission,execution}` and a `worker.ts` export; first host edits `apps/worker/src/main.ts` are DUR-owned. The R1 review withdrew overconfident ids-only history/no-codec claims; transfer, reset, continue-as-new, versioning and Usage Run binding remain unresolved there. The finance-first attempt T0, transaction cores, deterministic workflow ID, post-commit start/reconciliation and paid-result-before-Activity-completion remain DUR decisions, not things to reimplement in this host. Generic WRK obligations: consume approved registration, native connection, configured namespace/task queue, slot limits, health/drain, no domain semantics. Ensure no duplicate Temporal connection/Runtime and no second Story Play workflow. The educational Temporal fixture uses a separate task queue/namespace and compiled fixture workflow, not product workflow and no shared production runtime abstraction. If DUR changes its composition shape, adapt this candidate's product anchors only; do not preempt DUR with a product host change.

## 7. Configuration and process contract

Product role names/keys must follow DUR's final current contract. Proposed future product role `story-play-temporal` is descriptive only, not a decision for DUR. Product main remains fail-closed until commissioned. Lab contract independently selects exactly one of `lab-temporal`, `lab-rabbitmq`, `lab-bullmq`, `lab-kafka`, `lab-postgres-notify`. Require a lab-only entrypoint and explicit isolated-resource admission; environment role alone is not isolation.

| Key | Lab contract |
| --- | --- |
| `WORKER_LAB_ROLE` | Required closed enum above, no fallback, reject unknown/missing before connecting |
| `WORKER_LAB_RUN_ID` | Required short safe `[a-z0-9-]` token, bounded length; namespace/topology prefix derived from it, no arbitrary names |
| `WORKER_LAB_STARTUP_MS`, `WORKER_LAB_DRAIN_MS` | Positive bounded integers, candidate defaults 30000 and 20000; not production tuning |
| `LAB_TEMPORAL_ADDRESS`, `LAB_TEMPORAL_NAMESPACE` | Explicit isolated endpoint and namespace; derived queue `lab-<run>-temporal`; 2 activity and 2 workflow task slots |
| `LAB_RABBITMQ_URL` | Isolated vhost and credentials; derived queue/DLX names; prefetch 2; no shared product vhost |
| `LAB_REDIS_HOST`, `LAB_REDIS_PORT`, `LAB_REDIS_USERNAME`, `LAB_REDIS_PASSWORD` | Dedicated lab Redis, no production fallback; derived queue/prefix; concurrency 2 |
| `LAB_KAFKA_BROKERS`, `LAB_KAFKA_USERNAME`, `LAB_KAFKA_PASSWORD` | Explicit isolated brokers; security settings discriminated by environment; derived topic and group, no auto-create; partition concurrency 2 |
| `LAB_POSTGRES_URL` | Dedicated disposable database and restricted credentials; fixed lab channel, one listener and one normal pool for fixture state |

Role schemas validate only selected role's config and reject invalid values without printing raw secret. Exact endpoint/credential ownership verified by the accepted DEV/INFRA isolated-environment contract before launch, not by accepting `NODE_ENV` or a prefix as a security proof. The test runner must explicitly construct the child environment from an allowlist of necessary OS/runtime and selected lab-role variables; do not inherit ambient provider or product credentials. Lab entrypoint rejects missing lab-specific inputs; no speculative shared environment manifest or resource allocator. No fallback to `DATABASE_URL`, product Redis, Temporal namespace, broker endpoints or cloud credentials. Plaintext may be used solely for isolated local environments; product uses TLS/mTLS/SASL and secret injection as appropriate, no disabled validation. Validate role and resource identity before connecting; unsupported environment is a refusal, not a best-effort attempt. For lab optional limits start with constants, expose config only where demonstrably useful. No custom adaptive concurrency.

Process order (role-specific implementation, no universal worker interface):

1. Parse typed config, initialize local logs and allowed observability. Install signal handling before awaits; for Temporal SDK native signal ownership is special (below).
2. Acquire only required connections, clean up partial acquisition. Register known handlers. Start native consumption, observe failures, never leave rejected run promises unobserved.
3. Startup/ready reflect actual initialized role, connection/registration, ongoing fatal/draining state. Temporal RUNNING is local readiness evidence, not proof of successful remote poll; Kafka empty assignment may be a healthy standby. No product claims from a lab run.
4. SIGTERM: mark unready immediately; stop intake with native method; drain already admitted work; cancel cooperatively where supported. Bound total time. Close connections/pools and telemetry only after relevant borrowers settle. Exit nonzero on fatal/forced/ambiguous completion; no false clean drain logs.
5. External supervisor enforces hard deadline if a native promise hangs. K8s termination grace exceeds app drain + flush + finalization margin; no `process.exit(0)` before work settles. Fixture test may use external child timeout; production readiness/termination budgets require DUR/INFRA acceptance.

An illustrative fixture budget is 30 s startup, 20 s drain, 30 s external termination after SIGTERM; Temporal native activity grace 5 s, force 15 s, leaving finalization margin. These are engineering starting values for tiny specimens, not measured production guarantees. Test also the forced case with an intentionally stuck fixture and classify it correctly. Keep event-loop responsive; CPU work requires separate sandbox/process/thread or distinct role. Increasing async concurrency does not parallelize synchronous JavaScript.

## 8. Native compositions and lifecycle contracts

The snippets intentionally omit repetitive schema parsing, fixture producer code and operational wiring. They are illustrative native API fragments, **not executable complete hosts**. Implementation must meet the accompanying ordering and negative-case contracts. Do not copy a partial snippet into a production entrypoint. Shared concepts are documented, not turned into a shared generic transport interface.

### 8.1 Temporal: durable workflow execution

```ts
import { NativeConnection, Runtime, Worker } from '@temporalio/worker';
import * as activities from '@offscreen/worker-lab/temporal/activities';

Runtime.install({ shutdownSignals: ['SIGINT', 'SIGTERM'] });
const connection = await NativeConnection.connect({ address: config.address });
// Resolve the early-stop case before create; retain connection ownership.
const worker = await Worker.create({
    connection,
    namespace: config.namespace,
    taskQueue: config.taskQueue,
    workflowsPath: fixtureWorkflowsPath,
    activities,
    maxConcurrentActivityTaskExecutions: 2,
    maxConcurrentWorkflowTaskExecutions: 2,
    shutdownGraceTime: '5s',
    shutdownForceTime: '15s',
});
await worker.run();
// Close only after observed safe STOPPED settlement, not on ambiguous hang.
await connection.close();
```

Product role registration is supplied by DUR, not the lab export. Production may use a prebuilt workflow bundle; dev uses explicit workflow path. Do not pass both or dynamically discover workflows. Workflows cannot import Node I/O, arbitrary external dependencies or provider secrets; use deterministic workflow APIs. The fixture workflow runs two activities separated by a durable timer. Activity one deliberately fails on a controlled first attempt; activity two is a harmless delayed calculation with heartbeat/cancellation demonstration. Explicit finite `startToCloseTimeout`, retry maximum attempts 3, initial interval 1 s, bounded heartbeat timeout for long activity. Native `proxyActivities` gives typed calls; `Context.current().info.attempt` and cancellation signal are SDK-owned. Client starter belongs in fixture tool, not worker. Give workflow ID a run-specific deterministic value for the exercise; inspect resulting history, not a worker-owned duplicate journal.

Lifecycle detail from pinned source and archived SDK-LIFECYCLE: install native Runtime before asynchronous connection acquisition; one Runtime and native connection per role/process. Signal handler may observe stop intent to turn readiness off and handle early connection acquisition, but must not duplicate native `shutdown` dispatch. Check stop before create; close acquired connection if no worker created. `Worker.create` is not cancellable via public abort and does not provide a public dispose-never-run operation. If create succeeds after shutdown was requested, run once and let the native Runtime shutdown latch initiate shutdown; there can be brief polling in this race. For production DUR must explicitly accept/mitigate this in its admission and custody contract. Do not call `shutdown()` on INITIALIZED. For a normally drained run, inspect native state and run promise; close connection after settled STOPPED. On rejection distinguish failure, uncertain settlement, and safely closed resources; do not report a `finally` close as a successful drain. If native promise hangs, external termination is a failure, not a successful shutdown. Native grace/force does not bound all connection/finalization phases. Test fatal poll issue #2745 if reproducible in disposable environment and track mitigation with DUR; no hidden wrapper around SDK runtime.

Bound native execution slots; fixed slot tuning mutually exclusive with native resource tuner. Workflow task capacity is not activity capacity. Local versus remote activities and workflow replay require distinct consideration; do not expand beyond specimen. Readiness: successful creation and RUNNING, unready on fatal error or draining; record remote poll success separately where available. Logs/metrics: worker state, task queue, native poll/task/latency/slots, attempt and failure classification; native core metrics via supported exporter, no second metrics subsystem. Production TLS/mTLS/API credential and namespace scoped authorization; lab credentials and separate task queue/namespace. Worker replicas may share compatible task queue; versioning and replay compatibility owned by DUR. Workflow history is not application data ownership. No direct paid work or business mutation by fixture.

Proof: actual workflow succeeds with retry history; kill worker during activity and resume same workflow using new worker, no duplicate durable effect asserted without owner idempotency; graceful SIGTERM drains, heartbeat cancellation observed; concurrency peak <= 2 activities; worker starts/stops on correct queue only; late startup SIGTERM, fatal/forced classification; no false success if `run` never settles. Record version and native binding environment.

### 8.2 RabbitMQ: routed deliveries and manual acknowledgement

Use a quorum work queue in the disposable broker, a bounded delivery-limit and declared dead-letter exchange/queue. Fixture publisher uses confirm channel, persistent messages, validates routing (mandatory return when appropriate) and observes confirmation. Publisher confirm does not mean consumer success. Topology provision belongs to fixture producer/INFRA, not speculative production consumer setup.

```ts
import amqp from 'amqplib';

const connection = await amqp.connect(config.url, {
    recovery: {
        waitForConnect: false,
        initialDelay: 200,
        maxDelay: 5_000,
        initialMaxRetries: 5,
        maxRetries: Infinity,
        async setup(model) {
            // Do not register until any previous generation's handlers settle.
            const channel = await model.createChannel();
            await channel.prefetch(2);
            await channel.consume(config.queue, message => {
                if (message === null) {
                    onConsumerCancelled();
                    return;
                }
                // The callback itself is synchronous; explicitly observe the promise.
                trackDelivery(handleOnThisChannel(channel, message));
            }, { noAck: false });
        },
    },
});
connection.on('error', onConnectionError);
connection.on('disconnect', onDisconnect);
await connection.waitForConnect();
```

Here `trackDelivery` is a role-local bounded in-flight set, not a framework. The selected handler is a fixture function which validates a small message and simulates I/O. Store the returned consumer tag and channel for cancellation. `handleOnThisChannel` awaits owner effect then calls `channel.ack(message, false)`; permanent invalid input calls `channel.nack(message, false, false)` to the explicitly configured DLX. A known transient fixture failure can nack with requeue, bounded by the broker quorum delivery-limit; no infinite immediate requeue or home-grown retry scheduler. For product, delayed retry/DLX, acknowledgement and custody policies require owner-specific approval. If DLX cannot safely transfer messages, topology is not accepted; dead lettering is not inherently guaranteed durable transfer. Do not ack an unknown outcome. Acks are channel-scoped and can be lost when socket closes. Never ack delivery from old generation on new channel. Delivery callback rejection is observed; no fire-and-forget promise.

Recovery: mark unready on connection/channel/cancel failure; recreate channel and registration using native `setup`. Attach channel error/close handlers too. Confirm actual recovery event/registration semantics for pinned amqplib, including broker cancellation and channel-only failure. Before new registration, ensure old-generation work has stopped or settled within bound, otherwise terminate process nonzero; prevents doubled local in-flight capacity. Reconnection alone does not cancel application handler. Readiness after successful registration, not just socket open. Shutdown cancels known consumer tag (deliveries arriving before cancel acknowledgement still count), awaits in-flight set, closes channel then connection (also stops recovery); guard against recovery setup racing stop. On timeout, close/terminate, unacked deliveries eligible for redelivery; do not claim clean completion. Distinguish auth/topology permanent errors from transient disconnect, bounded initial retries; sustained reconnect uses native backoff. No universal reconnect manager.

Metrics: ready/unacked queue depth from broker, redelivery, prefetch/in-flight, processing latency, dead-letter count, channel/connection recovery and drain failures. Consumer credentials read permitted queue; producer write specific exchange; topology permissions separated, do not require configure permission just because sample calls assertQueue. TLS and heartbeat, vhost isolation, finite body size. Queue competing consumers scale independently; KEDA queue-depth scaler optional, do not activate. CPU tasks use separate role or worker threads, not event-loop-blocking callback.

Proof: publish routed persistent confirmed messages; prefetch 2 bound while held callbacks; permanent malformed input enters DLQ; transient redelivery reaches limit; process killed before ack redelivers, ack after success prevents normal repeat; restart broker and verify recreation without old-channel ack or overlapping generations; cancel on SIGTERM and drain; broker cancels consumer; wrong vhost/credentials fail without secrets; no publish to real namespace.

### 8.3 BullMQ: delayed, retryable Redis-backed jobs

```ts
import { Worker, UnrecoverableError } from 'bullmq';
import { processFixtureJob } from '@offscreen/worker-lab/bullmq/processor';

const worker = new Worker(config.queue, async (job, _token, signal) => {
    if (job.name !== 'calculate') throw new UnrecoverableError('unknown job');
    return processFixtureJob(job.data, signal);
}, {
    connection: { ...config.redis, maxRetriesPerRequest: null },
    prefix: config.prefix,
    concurrency: 2,
    maxStalledCount: 1,
    autorun: false,
});
worker.on('error', onWorkerError);
worker.on('failed', onJobFailure);
worker.on('stalled', onStalled);
await worker.waitUntilReady();
const running = worker.run(); // explicitly observe rejection and settlement
// Signal path: await worker.close(); then settle running and close owned resources.
```

Use a native Queue producer in fixture tool: job name `calculate`, controlled data, `attempts: 3`, `backoff: { type: 'exponential', delay: 1000 }`, one delayed job and bounded completed/failed retention. Producer connections should fail fast with finite request retries; worker connections normally allow reconnect and `maxRetriesPerRequest: null`. A Redis connection can hang indefinitely in adverse conditions: startup/termination deadlines apply. No QueueScheduler or custom delayed jobs scheduler. Worker returns result on success, throws Error on retryable fixture failure, uses `UnrecoverableError` for known permanent invalid job. Native locks and stalled recovery, do not add manual ack. Job ID deduplication depends on retained job and is not durable operation idempotency. Actual `signal` cancellation and `cancelJob` API must be verified against selected tarball; processor cooperates with `AbortSignal` when supported. On shutdown mark unready, call native `close()` once (normal drain, not a built-in deadline), await running, then close any separately owned Queue/Redis resources. Use outer deadline; forced `close(true)`/kill is not a clean drain. After process death a stalled job can be processed again. No manual lock renewal or custom retry loop.

Separate lab Redis from cache; persistence and replication/failover configuration determine durability. DEV-D01 E2’s actual Redis cache receipt uses a cache ACL that denies EVAL and a tmpfs configuration that is empty after restart; it is not a suitable BullMQ job-store profile. INFRA/DEV must offer a distinct queue-specific environment, including the native Lua permissions and persistence needed for the chosen proof. Existing DEV-D01 E2 also records only partial launcher qualification, including a Redis stop failure and incomplete isolation checks; do not infer this investigation can provision those services safely. `maxmemory-policy=noeviction` for queue correctness. Verify Redis TLS/ACL connection settings, dedicated namespace/prefix, no cross-role keys; prefix is not isolation. Native worker error/connection events and readiness, job counts, failure/stall, delayed/waiting age, processing duration, lock failures. Use native concurrency for I/O; CPU-bound work use native sandboxed file processors or worker threads option with bounded pod resources; prevent event-loop starvation of lock renewal. No separate CPU pool unless a real workload warrants it. BullMQ autoscaling requires correct backlog signal for BullMQ states, not guessed Redis list length; defer autoscaling to INFRA.

Proof: delayed start not before native delay; retryable first failure retries with configured backoff; permanent invalid job fails without ordinary retries; job result visible after successful processing; concurrency peak <= 2; kill after pickup, prove native stalled recovery and at-least-once risk; Redis reconnect observed; SIGTERM waits for active jobs and stops fetching, forced timeout classified; no queue contents in logs, no default service activation. Lock-expiration test uses explicit lab-only short settings, not production tuning.

### 8.4 Kafka: ordered per-partition event stream

Prefer Confluent's maintained promise API if the compatibility gate passes. The exact v1.11.1 `lib/kafkajs/_consumer.js` source (blob `ce009f2ce418001a3dd7d7148d255beb198a5986`) materially narrows the earlier uncertainty: lines 720–733 set native offset auto-store false internally and reject a caller override; 1642–1690 catch handler failures and seek back, storing offset + 1 only after successful return; 2108–2165 log seek failure and may commit seeks with auto-commit on; 2020–2045 implement explicit `commitOffsets` using native `commitCb`; 2464–2473 expressly forbid calling `disconnect` from within a message/batch callback. `run` starts the consumer loop; its resolution is not completion. Cache invalidation and batch offset handling include newer tracking changes (366–397, 961–975, 1781–1799); do not infer native proof from source or adopt a batch/pause design from KafkaJS examples. Official [version 1.11 consumer documentation](https://docs.confluent.io/kafka-clients/javascript/1.11/overview.html) supports the basic success/failure distinction. The selected educational invariant is stronger than ordinary retry-on-throw.

Recommended first Kafka specimen: explicit per-message commit after successful effect, with automatic commits disabled, no offset auto-store override, one handler per partition and up to two partitions active. This trades throughput for clear inspection of the acknowledged offset boundary. Native handler exceptions are not a process-stop mechanism. A role-local failure latch closes admission synchronously on first handler/commit failure, resolves a stop request for the outer lifecycle, and rethrows. Later callbacks must not run effects or commit. A concurrently admitted callback on another partition may settle its effect; after stop it should not start a new commit (replay is permitted). A previously submitted commit may settle and is not assumed retractable. Do not retry uncertain commits or effects blindly. The outer lifecycle alone initiates bounded disconnect, never the handler itself. Normal signal stop closes admission and drains admitted effects under the external deadline. Failed or uncertain effects/commits are not a clean drain. No common supervisor abstraction or independent queue.

Illustrative role-local composition, not compiled or native proof:

```ts
import { KafkaJS } from '@confluentinc/kafka-javascript';

const kafka = new KafkaJS.Kafka();
const consumer = kafka.consumer({
    'bootstrap.servers': config.brokers,
    'group.id': config.group,
    'enable.auto.commit': false,
    'allow.auto.create.topics': false,
});
await consumer.connect();
await consumer.subscribe({ topics: [config.topic] });
await consumer.run({
    partitionsConsumedConcurrently: 2,
    eachMessage: async ({ topic, partition, message }) => {
        if (stopping) throw stopReason;
        try {
            await handleFixtureRecord(topic, partition, message);
            if (stopping) throw stopReason;
            await consumer.commitOffsets([{
                topic,
                partition,
                offset: (BigInt(message.offset) + 1n).toString(),
            }]);
        } catch (error) {
            requestStop(error); // closes admission synchronously; does not await disconnect
            throw error;
        }
    },
});
// Outer signal/failure lifecycle owns disconnect and bounded process exit.
```

Use the explicit singleton partition offset, never no-argument `commitOffsets()`, which can commit SDK-stored offsets unrelated to the intended success boundary. The installed SDK's offset conversion, assignment and rebalance/commit callback behavior must still be inspected and proven: use low, representable offsets in the bounded fixture, do not claim arbitrary 64-bit offset fidelity merely because the application uses BigInt. Broker rejects stale ownership or the specimen must demonstrate safe handling with the pinned native rebalance callback; no local ownership check alone can fence a broker race. A failed or ambiguous commit stops the process; on restart read committed group state. No commit beyond the contiguous successfully processed prefix of a partition. The first lab uses two partitions, keyed fixture sequences, explicitly created topic, one stable group and a second group for replay; explicit starting-offset policy for a new group. No built-in per-record retry/DLQ promise, endless reprocess loop, or offset advance for quarantine without durable workload-owned custody. If the native proof contradicts the selected semantics, keep Kafka held and return exact evidence to the planner. A later throughput-oriented automatic-commit example is a possible distinct contrast only after the primary invariant is proven; not another implementation requirement.

Native librdkafka maintains connections, group heartbeats, assignment and rebalance; configure bounded fetch size/buffering (`queued.max.messages.kbytes`, related fetch limits) and partition concurrency <= 2 for lab. Record memory bound as a budget not exact bytes, since oversized first batches can exceed fetch targets. Max poll interval must exceed expected handler duration while preserving responsiveness; establish actual selected API poll/rebalance behavior. Backpressure uses native pause/resume when justified, no unbounded in-process message queue. Same partition processing stays sequential; parallel across partitions. Mark readiness on successfully connected/subscribed/running consumer; group assignment can be empty in a healthy excess replica; log assigned partitions as separate metric. Observe fatal errors and reconnect; native retries do not prove application effect. Drain via native disconnect and documented group leave/commit behavior, bound external deadline; do not close domain dependencies before handler settlement. On failure classify uncertain commit, replay safe by owner idempotency.

Security TLS + SASL/mTLS as supported, explicit brokers, ACL topic read/group authorization, separate producer ACL, no topic auto-create, no payload headers or secrets in logs. Metrics group lag, offset advancement, rebalance, assignment, processing latency, fatal/retriable errors, fetch buffers. Optional scale by lag up to partition count with KEDA; more consumers than partitions do not increase useful parallelism. Kafka is event log, not general delayed job queue; avoid custom timers and universal redelivery interface.

Proof: fixture producer sends keyed sequences to two partitions, observe per-partition order and <=2 concurrent partition handlers; new group replays retained records; crash after processing before explicit commit yields replay, restart same group from committed position; handler failure closes admission immediately and must never advance committed offset past failed record even if native seek fails or callbacks are already queued; commit rejection or lost commit response stops the role and is reported as uncertain until broker inspection; assert no subsequent effect or commit starts after failure latch, including another partition; group rebalance during processing cannot commit unrelated/revoked work or skip failure; temporary broker loss/reconnect; SIGTERM stops intake and leaves group within budget, forced timeout correctly classified. Inspect actual group offsets via native admin tooling. Native binding proof precedes any code commission for Kafka. If native compatibility is blocked, report evidence and owner alternative decision, do not silently substitute KafkaJS.

### 8.5 PostgreSQL LISTEN/NOTIFY: transient state-change signal

Native node-postgres Client emits notification events; use dedicated session, not a pool client checked out and released. Ordinary owner read uses its existing Pool/Drizzle path; LISTEN is connection management SQL, not domain SQL. For lab use a disposable database with fixture-owned one-row value/version; fixture producer commits UPDATE and `SELECT pg_notify($1,$2)` in one transaction. No new product table/migration. Fixed channel `worker_lab_changed` (literal SQL, no interpolation). Payload contains only harmless wakeup signal; all database users can listen, no access-control boundary, no private text or IDs that expose protected data. Keep payload under PG default ~8000 byte limit; prefer empty notification payload.

```ts
import { Client } from 'pg';

const listener = new Client({
    connectionString: config.listenerUrl,
    connectionTimeoutMillis: 5_000,
    keepAlive: true,
});
listener.on('error', onListenerFailure);
listener.on('end', onListenerEnd);
listener.on('notification', msg => {
    if (msg.channel === 'worker_lab_changed') requestRefresh();
});
await listener.connect();
await listener.query('LISTEN worker_lab_changed'); // autocommit
await reconcileSnapshot(); // fresh transaction AFTER subscription is committed
```

Initial subscription race: start listening and commit LISTEN before inspecting durable state in a new transaction. Notifications during/after that snapshot can be redundant; reconcile latest state, never infer count from notifications. `requestRefresh()` sets a dirty bit and schedules at most one asynchronous reconciliation loop. While dirty, clear bit then read fresh durable snapshot; notifications during the read set dirty again. Use at most one in-flight read; no per-notification promises/queue. During initial LISTEN setup accumulate dirty bit but defer actual refresh until subscription committed; initial snapshot and subsequent refreshes share same single-flight path. On read failure mark unready and retry within bounded local policy or terminate/restart; do not clear pending dirty state and claim success. Optional periodic reconciliation only if owner's eventual visibility requirement warrants it; no generic database scheduler.

Commit semantics: NOTIFY is delivered only when producer transaction commits; rollback sends nothing. Listener in a transaction may defer delivery until that transaction completes; keep listener outside transactions except LISTEN autocommit. Identical notifications on same channel within a transaction can be folded, delivery order across transactions follows commit, signals are not a durable history. Disconnect loses notifications. On `error`/`end`, mark unready, stop that generation, reconnect a fresh Client using bounded jittered backoff and repeat LISTEN + fresh snapshot before readiness; never reuse broken Client. One small role-local loop with abortable `node:timers/promises` sleep is sufficient; avoid reconnect library/framework. Serialize reconciliation across generations; if old read cannot settle in budget, exit nonzero. On SIGTERM abort reconnect sleep, stop accepting notifications, await active refresh, end client, close fixture pool after borrowers settle. Native keepalive/connection timeout and optional bounded health check; socket connectivity is not proof of no lost signals. No acks, no retry of a signal, no offset, no replay, no job completion, no competing consumers. Each listener receives a broadcast and multiplying replicas duplicates refresh; do not scale it as a queue. If durable every-event processing required, use a real owner outbox/job queue with its own design, not NOTIFY payload.

Metrics listener connected/subscribed, time since successful reconciliation, reconnect/error counts, refresh latency, coalesced wakeups (if useful), notification queue usage on server, not invented queue lag. Use one extra dedicated connection in addition to normal pool, count DB connection budget; transaction-mode poolers cannot preserve session LISTEN. Separate lab DB and restricted role, no product connection fallback.

Proof: first subscribe/commit then snapshot, producer writes just before and during startup; final observed version correct. Commit emits and rollback does not; duplicates can fold; burst 100 notifications holds at most one reconciliation with bounded dirty state; disconnect listener, commit unseen update, reconnect and reconcile version without needing replay; signal received during refresh triggers subsequent refresh; invalid/failed reconciliation never reports ready; shutdown during sleep/read bounded. Two listeners receive same notification to demonstrate fanout rather than workload sharing. No product table changes.

## 9. Operational model and cost

Use existing shared logging/telemetry where relevant. One role per process/pod by default because transport failure, native libraries, concurrency, memory, credentials and shutdown differ. One product image is default for roles with similar dependency/security closure, not dogma; native Kafka or Temporal can warrant separated image/artifact if install/runtime footprint or isolation materially differs. Lab normally runs directly in isolated WSL/Node against one optional disposable service at a time; no always-on lab deployment, no production image includes lab output. INFRA owns any lab image and service manifest. K8s product operational endpoints `/startupz`, `/readyz`, `/livez` are internal only; use existing host conventions, no business HTTP. A lab child may expose the same minimal probes only when needed for proof, or report lifecycle via bounded local events; no invented HTTP framework. Liveness is local process progress, not the state of every downstream service. Readiness is role-local, unready during drain, not a claim that every external side effect is safe. Fatal unrecoverable connection/config failures exit nonzero; transient outages use native bounded recovery. No sensitive payload, URL credentials, broker message bodies or protected trace attributes in logs; metrics low-cardinality role/transport/outcome labels, avoid IDs. Use native tracing/context where justified; no custom distributed trace propagation framework. Log structured startup, ready, unready, drain start/end, recovery, fatal, forced termination. Explicitly distinguish accepted work, handler success, native completion and durable effect.

| Role | Initial lab fixed cap | Native scaling signal (future optional product use) | Critical resource constraint |
| --- | ---: | --- | --- |
| Temporal | 2 workflow task + 2 activity slots | task queue backlog / age | native Core memory, replay, activity downstream capacity |
| RabbitMQ | prefetch 2 per consumer | ready + unacked and age | handler capacity, original-channel custody |
| BullMQ | concurrency 2 | native waiting/delayed/active states and age | Redis memory/persistence, lock renewal/event loop |
| Kafka | 2 partition handlers | per-group partition lag | partition count, native buffers, max poll interval |
| PG | 1 refresh + 1 dirty bit | none as queue; refresh freshness | dedicated connection and DB pool capacity |

These are deliberately small proof settings, not production throughput or capacity measurements. Measure CPU, RSS, event-loop lag and external-service limits before raising concurrency or sizing replicas. Synchronous CPU work blocks Node I/O and timers; use bounded worker threads/child processes or specialized CPU roles where appropriate, not a custom adaptive concurrency engine. For I/O work fixed native slots plus downstream rate/DB limits. Never start multiple transport consumers inside one process merely to save pods. No KEDA or custom autoscaler implementation authorized. Do not assume one sample proves operational readiness under load.

## 10. Educational experience, qualification and construction sequence

All five specimens remain in the target design; first learning exercise is independently runnable, does not require the other four. Each role has a short README exercise showing (1) isolated service prerequisite and endpoint admission, (2) deterministic fixture producer command, (3) explicit role command, (4) native observed behavior, (5) intentional failure/recovery, (6) stop and cleanup only of owned disposable resource. INFRA provides exact service commands/versions and resource ownership before commission. Do not invent broker provisioning scripts in Worker. Native proof is separate from ordinary product test suite and only run under explicit local permission. Offline typecheck and unit tests need no live services. Native fixtures are provider-free and never invoke product DB/Models/Usage. Sample fixture effects use only local deterministic counters/values, not payment/email/external accounts. For crash/replay evidence use isolated observable fixture state or logs and compare transport-native status; do not assert exactly-once effect from logs alone.

Proposed evolution slices, not Changes commissioned today:

| Slice | Outcome and owned source anchors | Entry gate / completion criteria |
| --- | --- | --- |
| WRK-E2-S1 | Lab-only role selection, isolation, separate build; first PG notification reference | Owner law amendment and layout accepted, INFRA disposable DB agreed. Unknown role fails before network; production closure unchanged; native PG race, loss/reconcile, bounded refresh and drain proofs above. |
| WRK-E2-S2 | RabbitMQ lab role and fixture producer/handler | Verified amqplib pin and broker topology, approved isolated service; prefetch, ack/redelivery/DLX, native recovery and cancel proofs. No common adapter. |
| WRK-E2-S3 | BullMQ lab role and fixture processor/producer | Resolve tarball/tag and advisory discrepancy; isolated Redis noeviction; delayed retry, failure/stall/reconnect/drain proofs. |
| WRK-E2-S4 | Temporal lab role and fixture workflow/activities/starter | Align DUR first host ownership and selected SDK pin; no production edits; pinned native runtime install and issue #2745 disposition; native replay/retry/cancel/late startup/drain proof. |
| WRK-E2-S5 | Kafka lab role and fixture producer/handler | Confluent native installation/ABI and exact offset semantics gate resolved by planner, isolated broker; replay/failed-offset/rebalance/bounded drain proof. |
| WRK-E2-S6 | Consolidated educational comparison and proof receipts | All five reviewed native exercises, cross-role failure isolation, product artifact exclusion, normal build/ordinary development unaffected. No deployment implied. |

DUR production implementation proceeds independently of S1-S5; no sequencing dependency from Story Play to educational roles. Order above is recommendation: PG first (fewest dependencies), Rabbit next, then Bull, Temporal lab, Kafka after ABI proof. Reorder only if service or coordination availability changes, not scope. S1 does not add empty role files for later slices. Later roles are added only when implemented. No construction commission here, no delegation before precise planner gates and owner authority. Do not introduce expensive swarm reviews; one bounded change per slice, focused native proof and independent review proportionate to risk. Detailed implementation packet can follow existing repo workflow once owner ratifies candidate and exact SDK discriminators are resolved.

### Shared negative proof matrix

| Condition | Required evidence |
| --- | --- |
| Unsupported role, missing/invalid config, unadmitted resource | Nonzero before network; no raw credentials; product legacy fail-closed regression |
| Partial startup failure / SIGTERM mid-start | Acquired resources safely released when possible; no readiness; no unsafe late register; force classified |
| Successful startup | Native consumer/worker registration evidence, correct isolated resource; no product import or credentials |
| Concurrent workload | Measured bounded peak at role native cap; no unbounded application queue; correct CPU/I/O distinction |
| Handler error | Native transport-specific failure state; no generic ack; no skipped failure; deterministic expected outcome |
| Crash after effect before completion | Replay/redelivery/stall/lost-signal behavior explicitly observed, no exactly-once claim |
| Transient service loss | Native reconnect or PG resubscribe/reconcile; old generation cannot exceed cap or ack new channel; readiness reflects loss |
| Graceful stop | No new admitted work after native stop boundary; existing work settles before dependencies close; logs mark clean only with evidence |
| Hung work or native failure | Bounded external termination, nonzero/failure receipt; not clean drain |
| Artifact and config isolation | Product build/image closure excludes lab code, fixture credentials, tools imports, unintended transport startup; ordinary stack still default |

Exact test runner command names are proposed `build:lab` and `test:lab:<role>` (plus existing `build`, `typecheck`, `test`, `start` unchanged); select existing naming conventions in actual implementation packet. Test startup/admission as child process; service native exercises use real SDK, no mock broker or fake queue treated as proof. Record SDK version, lock integrity, broker image/version, OS/Node/libc, fixture inputs, exit, observed counters/history/offsets, cleanup ownership; tests not run here. Stop construction on missing dependency proof, lost role isolation, native behavior discrepancy, unsafe failed-offset advancement, ambiguity of external effect, overlapping DUR source ownership, or a proposed universal abstraction. Return exact failure evidence to planner, not a license to redesign.

## 11. Owner decision and handoff status

Requested next decision: accept or revise the direction of D02 educational exception and D03 non-production role/build separation with app-local synthetic fixtures. This is bounded direction approval, not full architecture ratification; independent defense and indispensable proof still precede ratification/commission. D04 pins remain conditional on identified technical gates; no request to blanket-approve dependencies. DUR and INFRA counterparts must confirm ownership and environment before any related slice enters construction. Approval of design does not commission code, activate brokers or change production authority. Exact law edit follows explicit ratification, not this publication. Preserve E1 archive and all TMP retirement decisions.

This publication proposes a successor open dossier `work/designs/open/worker-native-transports/` with WRK-D01 E2 label, retaining archived `worker-pod` unchanged. The shared design catalog is centrally owned; the dossier README offers a row to its custodian rather than editing it unilaterally. Handoff is documentation-only. No application, package manifest, lockfile, architecture law, infra definition, branch construction work, or service state modified by this investigation. The owner's local application/publication of the handoff will create the candidate record, not certify native proof. All statuses: proposal, source inspected, native proofs NOT RUN.
