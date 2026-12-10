# WRK-D01 E2 | Production-grade native Worker transport hosting

**Status:** open candidate at **conventionality and native-qualification gates** (2026-12-07 refresh). The owner requires ordinary staff-engineer-quality Worker source, not a bespoke architecture selected to satisfy a learning objective. Public reference source comparison completed at source-inspection level (§4); full five-transport layout, unratified lifecycle/infrastructure modules and native proof for the `apps/worker` process remain outstanding. Not frozen, architecturally ratified, independently defended, commissioned, qualified or activated.
**Scope:** secondary Wave VII, production-grade generic execution hosting across five named native transports, optional infrastructure and native integration qualification; no invented product features. Only Temporal hosting is landed in `apps/worker`; RabbitMQ, BullMQ, Kafka and PostgreSQL LISTEN/NOTIFY sections below are candidate design, not current source.
**Repository:** `DenisSkulovic/offscreen-rpg`, `main`, integrated Worker baseline `0a50790a5efc28fa12c3a0ea509eb739eea02e35`; original investigation `69133af48da127172d9d618db491411dfdee315f` and pinned SDK findings remain evidence. Local dirty/worktree/live state unobserved except where noted for W6-07 and WORKER-CRAFT-01.
**Integration baseline (source availability, not W6-07 Done):** integrated Worker source on main at `0a50790a5efc28fa12c3a0ea509eb739eea02e35` is the DUR/W6-07 Story Play Temporal host, plus later W6-10 preview wiring and W6-08 synthetic funding already in that tree. DUR E2 is owner-ratified at `7aa286d42` with DUR-INV-1 concluded. Packet W6-07 owns `apps/worker/src/**` and unfinished native qualification (TASKS T06/T07). W6-07 worktree `/home/dskul/projects/offscreen-rpg-w6-07-durable-execution` is clean at `c0cb526245618ad8d4ec00af9dca0a3abedb0af1`, an ancestor of that main, with no `apps/worker` diff between that commit and `0a50790a5`. [WORKER-CRAFT-01](../../archive/2026-12/other/2026-12-10--worker-craft-01/ISSUE.md) applies E2 §6 option B for Temporal-only scope: `apps/worker/src/transports/temporal.ts` extracted from `main.ts`; option A remains historical comparison; the other four transport files are not created. Reconcile any WRK construction against this landed host; do not make a parallel Temporal host.
**Authority:** the owner explicitly directs production-grade native hosting and optional service definitions even before a real product consumer exists, with Temporal the only currently selected product workload. No educational mode, label, directory, source tree, build, role or executable. No product implementation/activation, dependency install, provisioning, deployment, paid calls or binding architecture amendment commissioned by this investigation. Code examples are illustrative, not executed or compiled proof.

## 1. Decision summary and boundaries

One real Worker application, one ordinary application entrypoint, explicit compiled workload roles and native transport hosting. The five capabilities are production source, not a second application and not five fake product workloads. Only a selected real workload is registered in the production role switch. Native integration tests exercise the **same compiled production hosting code** with synthetic inputs, isolated credentials and test-owned handler/producer composition. They do not execute a parallel implementation or add fake application roles.

| Decision | Candidate direction | Authority/status |
| --- | --- | --- |
| WRK-E2-D01 | Native SDK semantics, thin composition, no shared transport interface | Existing law; retain |
| WRK-E2-D02 | Five production-grade native hosting capabilities even without product consumer; no speculative business integration or default activation | Owner target explicitly directed 2026-12-06; exact law proposal and full design ratification pending |
| WRK-E2-D03 | One ordinary Worker source/build; native role composition and transport-specific functions only where they own real lifecycle behavior; tests exercise actual source; one workload role/process by default | Owner rejects special-purpose build/tree and requires source-grounded conventionality; exact source layout held until DUR lands and alternatives in §6 are adjudicated |
| WRK-E2-D04 | amqplib, BullMQ Redis, Confluent JS conditional on install proof, existing pg, DUR Temporal pin | Proposed pins, no installation authorized |
| WRK-E2-D05 | Treat integrated DUR host as predecessor; reuse its config, lifecycle, probes, observability and Temporal composition where correct | Owner direction explicit; refresh exact DUR source and address material conflicts before WRK construction |
| WRK-E2-D06 | Fixed conservative initial native limits, native recovery or small direct transport-local logic | Proposed; production sizing and load proof per role |
| WRK-E2-D07 | INFRA/DEV optional service definitions, isolated qualification, no all-broker default stack | Owner requests service Compose/infra capability; coordination and separate commission required |

Non-goals: worker framework, dynamic plugin registry, generic envelope/ack/receipt/job interface, custom scheduler, retry engine, autoscaler, heartbeat registry, speculative foundation adapters, business tables, product workflow or finance redesign. Do not revive `@offscreen/temporal-runtime`. The owner wants practical engineering capacity; this is not authority to invent product functionality. No additional transport currently justified beyond the named five. Future workloads such as Stripe reconciliation or RabbitMQ background jobs need explicit product ownership, permission, durable effect semantics and activation design. Stripe was illustrative, not a decision to route payments through LISTEN/NOTIFY.

## 2. Source and governance baseline

The original investigation refreshed `a86e04ecc` to `69133af48`; a later refresh was `dc7810bba` (WRK production target published at `6bd4d3080`). Read current `AGENTS.md`, applicable Worker architecture and server rules, current DUR E2, and the actual Worker source. The current-state and standard-first requirements govern this single candidate. The predecessor is the landed Story Play Temporal host, not the retired empty skeleton. The 2026-12-07 source check observed main `0a50790a5` and a clean W6-07 worktree at `c0cb526245618ad8d4ec00af9dca0a3abedb0af1`.

| Source anchor | Observation / consequence |
| --- | --- |
| `AGENTS.md`, `CHATGPT.md` | Repository-first; explicit authority; scoped text handoff with maintained engine; moving branch is not itself a conflict |
| `.agents/rules/architecture-boundaries.md` | Generic faceless Worker, native SDKs, role selection, workload owner retains execution semantics, no speculative adapters; role env variable is not a security boundary |
| `.agents/rules/stack-server.md`, `stack-data.md` | Native libraries, typed startup validation, package-owned domain logic, standard SQL pool, no app-level business SQL |
| `work/designs/archive/worker-pod/{README,FIRST-WORKER,GUIDANCE,REVIEW}.md` | E1 intentionally fail-closed, completed at source level, not native operational qualification; no real workload, no worker image/deployment enabled |
| `work/designs/archive/temporal-runtime/{README,DESIGN,GUIDANCE,SDK-LIFECYCLE,REFERENCES}.md` | Removed wrapper; historical specimens and analysis are evidence, not active architecture |
| `docs/Denis_stuff_dont_delete/what_does_worker_app_look_like_inside_{1,2}.md` | Owner direction: generic configurable host; professional examples, separate native semantics, thin composition, lifecycle and resource controls |
| `apps/worker/src/main.ts` at main `0a50790a5` | Story Play role composition call plus native Temporal connection, `Worker.create`, health, run and cleanup in the same file |
| `apps/worker/src/{config/env.schema.ts,health.ts,roles/story-play.ts}` at main `0a50790a5` | DUR/W6-07 Story Play composition and validated host configuration already landed |
| `apps/worker/src/transports/temporal.ts` | WORKER-CRAFT-01: the same Temporal hosting sequence moved out of `main.ts`, owner-squashed onto `main` |
| `apps/worker/test/start.test.mjs` | Offline refusal and configuration tests; unknown roles fail closed before connection |
| `apps/worker/package.json`, `tsconfig.json` | Plain tsc build/typecheck, Node test, `node dist/main.js`; Temporal and domain runtime deps; single registered workload role |
| root `package.json`, `pnpm-workspace.yaml` | Node `>=24.19.0 <25`, pnpm `11.19.0`, TS `5.9.3`, Node types `22.20.3`; existing narrow build-script policy |
| DB / OBS package manifests | `pg@8.23.0`, `@types/pg@8.23.1`, `zod@4.6.5`; use existing `@offscreen/observability` Pino/OTel rather than new telemetry stack |
| `compose.temporal.yaml`, `compose.redis.yaml` | Optional existing service definitions; Temporal local pinned image/digest and per-checkout namespace/volume; ordinary stack does not acquire all brokers; RabbitMQ/Kafka and dedicated BullMQ Redis optional profiles require INFRA coordination |
| `work/designs/open/durable-agent-execution/E2-CANDIDATE.md` (blob `679749bbe2d98ecd22359780f9a1be446364c89e`) | Owner-ratified at `7aa286d42`; DUR-INV-1 concluded in §9. The Story Play Workflow, Activities, `createActivities` and native Worker host have since landed through W6-07. That blob is the ratified design, not the current source tree. |
| `work/designs/open/foundation-integration/`, `work/designs/open/agent-delegation/` | FND/DEL design changes must not turn this host into an agent runtime/delegation manager; ordinary tool invocation and admitted child execution remain capability concerns |
| `work/changes/open/wave-v-writer/README.md` | Source progress and open work, not permission to implement Wave VII; current WVW status notes can differ from active local construction |

Baseline refresh (2026-12-07): `main` at `0a50790a5` carried the DUR/W6-07 Story Play Temporal host in `main.ts`, `config/`, `health.ts` and `roles/story-play.ts`. WORKER-CRAFT-01 moved Temporal hosting to `transports/temporal.ts` and the owner squashed that tree onto `main`. That is source integration, not W6-07 native qualification Done. The W6-07 worktree at `c0cb526245618ad8d4ec00af9dca0a3abedb0af1` was clean and ancestral, with no `apps/worker` diff to `0a50790a5`. DUR E2 remains the predecessor for domain exports and admission. Wave V Stories and collection search are domain predecessors, not alternative host compositions.

| In-flight owner at current refresh | Actual standing and seam for WRK |
| --- | --- |
| DUR / FND / DEL | DUR E2 ratified with DUR-INV-1 concluded; its §9 owns the exact Workflow/Activity and Usage binding, codec, versioning and recovery choices, constructed by W6-07; FND/DEL stay on their admitted execution/turn boundaries. Do not construct or design a second Temporal host or move their semantics into transport modules. |
| DEV-D01 E2 / DEV-D01-05,07,08 | Optional native Compose direction ratified; actual `compose.redis.yaml` and `compose.temporal.yaml` exist. `scripts/dev-actions.sh` `compose_service`, `service_roles`, `service` cases and `infra/development/config.mjs` own selection and local identity. Existing source/readiness receipts distinguish native qualification and partial Docker Desktop bind/stop proof; Redis is cache-only. New service overlays must extend or conform to the accepted successor, not expand historical Tilt or create a parallel launcher. |
| INFRA-D01 E2 operational ownership | `work/designs/open/application-deployment/E2-OPERATIONAL-OWNERSHIP.md` (blob `50fa8a7a36bb0d106d9855dd7be9692be3b2fa5c`) is unratified and identifies normal legacy activation residue, actual existing `infra/platform/rabbitmq/` and native Helm/Compose owners. Its older description of WRK motivation does not select a separate runtime; send current WRK direction to owner. The 23-file RabbitMQ area includes source-accepted old native operator/chart and custody/proof scripts, not a current default service. Existing canonical [`docs/system/platform/rabbitmq-native-infrastructure.md`](https://github.com/DenisSkulovic/offscreen-rpg/blob/95ee240012257ed3c21e5df664e62678a5029407/docs/system/platform/rabbitmq-native-infrastructure.md) selects RabbitMQ 4.3.4-management for old Kind local topology, NOT a proof of current Compose or production HA. INFRA/DEV own disposition/custody and new optional Compose service; no duplicate provisioning or automatic legacy deletion. |
| MONO Wave VII | Current candidate and native synthetic comparison receipt keep pnpm/catalog/exports, compare Nx/Turbo and file-level boundaries; no final migration selection. Worker must remain an ordinary workspace under either tool. Do not select tooling, prescribe new tags/folders or add graph machinery solely for WRK. |
| ADM Wave VII | Current main advanced Administration docs only; no Worker source change. Future operational staff views may consume real operational signals, not require a separate Worker registry, control plane or unauthenticated replay capability. |

Use two baselines: actual source and rules, plus the still-open owners for the other transports and infrastructure. Do not present RabbitMQ, BullMQ, Kafka or PostgreSQL notification hosting as landed. The Temporal host is integrated; the WORKER-CRAFT-01 folder split on `main` is organizational and does not freeze the rest of this candidate. Optional service design and SDK compatibility evidence can advance independently under their owners.

Evidence limitations: repository files and pinned upstream source inspected through read-only retrieval, not a local clone. Relevant archived dossier sections and owner notes inspected, but not every archived attachment or line exhaustively re-read. No installed-SDK, native broker, container, production or load tests run. This is a candidate with explicit proof gates, not an acceptance receipt.

## 3. Narrow owner-law amendment (candidate, not a binding edit)

In `.agents/rules/architecture-boundaries.md` the `Refused outright` enumeration currently ends with:

> and RabbitMQ/Kafka adapters before a first real use case.

The owner's 2026-12-06 direction distinguishes a real, production-grade transport-hosting capability from a fabricated product use case. Propose replacing that phrase, preserving all other prohibitions and following sentences, with:

> and speculative transport-to-product integrations before a real selected workload. A ratified WRK design may establish production-grade native hosting capability for explicitly named transports before their first product consumer, provided it uses the ordinary Worker application source and native SDKs, has real bounded lifecycle and failure contracts, is qualified against the actual hosting code with native isolated tests, and is not registered, started or deployed without a selected workload and applicable resource authority. No speculative shared transport adapters, fake product handlers, runtime test modes or default service activation. A separate workload integration, its effect/authorization guarantees and deployment remain subject to the applicable owner, review and proof gates.

Scope is the five named WRK-E2 mechanisms only, not a blanket license to build arbitrary infrastructure. The owner explicitly approves the target direction, not this exact law text or the entire candidate. Record the direction without editing the binding law until applicable ratification. Preserve all archived E1/TMP retirement decisions. No special runtime category named for the owner's learning objective; production source and test fixtures use ordinary engineering conventions.

## 4. Professional baseline and client selection

Evidence inspected 2026-12-06. Pins are candidates, not promises of compatibility; commit exact lockfile and target-image proof only in a commissioned change. Exact package versions below are the candidate direct dependencies for the production hosting capabilities and associated tests. Use existing workspace catalog conventions; do not introduce a second package manager or dependency resolution policy.

| Technology | Candidate dependencies | Alternatives and selection |
| --- | --- | --- |
| Temporal | `@temporalio/worker`, `@temporalio/workflow`, `@temporalio/activity`, `@temporalio/client`, `@temporalio/testing`, all `1.24.0` where directly imported | Official native TypeScript SDK; reuse DUR's pin. Rust/Core native binary, sandbox/bundle, native runtime. No wrapper. `@temporalio/testing` only in test dependency closure; other SDK imports belong to actual owner/host. |
| RabbitMQ | `amqplib@2.4.3` | Native AMQP 0-9-1, built-in declarations, no runtime dependencies in inspected manifest, Node >=18. Now supports opt-in automatic recovery. Older amqplib + amqp-connection-manager is unnecessary until native recovery proves inadequate; CloudAMQP's JS client is a credible alternative, not a second installed client. |
| BullMQ | `bullmq@6.7.12` (Redis backend) | Established TypeScript job queue with native concurrency, lock/stall handling, retry/backoff, delayed jobs. Prefer it to legacy Bull or hand-written Redis Lua/queue. Use connection options directly; no direct ioredis dep unless actual code imports it. Inspect transitive native optional components/build scripts. |
| Kafka | `@confluentinc/kafka-javascript@1.11.1` | KafkaJS `2.2.4` is pure JS, built-in types, easier deployment, but listed stable release dates to 2023; do not call it abandoned solely from release cadence. Confluent's current release is actively maintained and includes librdkafka `2.16.0`; its promise API is familiar but not identical to KafkaJS. Prefer Confluent conditional on Node 24 and target-native install/security proof. No fallback at runtime. |
| PG notifications | `pg@8.23.0`, `@types/pg@8.23.1` (dev) | Existing node-postgres direct Client/EventEmitter support. `pg-listen` would add a reconnect abstraction, unnecessary for a single dedicated listener and simple reconciliation. Do not select pg-native. |
| Configuration/logs | `zod@4.6.5`; existing `@offscreen/observability` workspace dependency where needed | Parse once, redact errors. Reuse DUR/OBS Pino/OTel setup; isolated native test processes disable external export. |

### Compatibility and supply-chain gates

- Temporal pinned Worker sources expose fixed slot settings, `tuner` (mutually exclusive with fixed execution counts), `shutdownGraceTime`, `shutdownForceTime`, `run`, and `shutdown` (only while RUNNING). Native runtime and connection ownership matter. The repository has historical pinned SDK analysis, not a currently qualified Worker deployment. Upstream issue [#2745](https://github.com/temporalio/sdk-typescript/issues/2745), dated 2026-11-27, reports fatal activity poll errors leaving `Worker.run()` unsettled including 1.24.0. Treat as a specific defect report, not proof our environment reproduces it. DUR and WRK must assess before activation. External process deadline remains mandatory.
- amqplib 2.4.3 pinned source has `recovery`, `initialMaxRetries`, `waitForConnect: false`, `waitForConnect()`, `setup(model)` on each connection. Review actual installed types and behavior; older recipes assuming amqplib lacks recovery are not evidence for this pin. Attach `error` listener even with recovery enabled.
- BullMQ release 6.7.12 contains a security-fix release; inspected tag's package.json reports 6.7.10. This discrepancy must be resolved against actual registry tarball metadata, integrity, advisory and installed source before selecting the final lock pin. Do not present tag inspection as installed 6.7.12 verification. Evaluate current patched versions then, not `latest` floating installs.
- Confluent binding builds against Node ABI using `node-pre-gyp` with fallback to local build. Platform, libc, CPU architecture, native OpenSSL/librdkafka artifacts and Node ABI must match. Upstream version-specific support guidance and current support guidance are not uniform on Node 24 and pnpm. Run explicit install under repository Node 24.19/pnpm 11 in the intended Linux image, load binding, report librdkafkaVersion and artifact provenance, connect to disposable broker, verify TLS/SASL option behavior. If no supported artifact, do not silently allow arbitrary build scripts or downgrade app Node. Return exact incompatibility for owner choice (supported separate role image vs KafkaJS vs newer approved Confluent version). This is a planner gate, not a vague coding-agent research task.
- Run locked dependency/security advisory check, inspect exact transitive install scripts, native libraries and licenses, include native binary in SBOM. Use narrowly reviewed pnpm `allowBuilds` entries only when required. Never enable all builds. Do not alter global app runtime or lockfile for these docs. Production hosting dependencies must be real declared runtime dependencies of their importing workspace; test-only dependencies remain dev dependencies. Verify ordinary filtered install, build, image dependency closure, native binding load and startup of the already deployed Temporal role. Default one image is not mandatory; if the Kafka native binding has materially different ABI/security/resource needs, compare a separate role image using the same source, not a second application or a new framework. Do not add a package merely to hide dependencies. Only install pins after exact artifact/advisory/compatibility evidence and commission.

### Upstream evidence register

Use upstream source/documentation as behavioral reference; examples are not turnkey production implementations. Pinned source links matter more than moving tutorials.

- Temporal: [TypeScript samples](https://github.com/temporalio/samples-typescript/tree/main/hello-world), [Worker options v1.24.0](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/worker/src/worker-options.ts) (blob `9e56b66a1275cfb331bb22854a804cf117033941`), [Worker implementation](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/worker/src/worker.ts) (blob `8dd48c31de14522c1bb7061fd8efff8836eff372`), [Runtime options](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/worker/src/runtime-options.ts) (blob `c04bb08037ed195208affff918d2e0ffb6e878eb`), [Worker performance](https://docs.temporal.io/develop/worker-performance), [activity cancellation](https://docs.temporal.io/develop/typescript/cancellation). Archived TMP SDK-LIFECYCLE records pinned late-create/Runtime observations. Defect: #2745 above.
- RabbitMQ: [acknowledgements and confirms](https://www.rabbitmq.com/docs/confirms), [consumers](https://www.rabbitmq.com/docs/consumers), [quorum queues](https://www.rabbitmq.com/docs/quorum-queues), [DLX](https://www.rabbitmq.com/docs/dlx), [amqplib v2.4.3 README/recovery examples](https://github.com/amqp-node/amqplib/blob/v2.4.3/README.md), [manifest](https://github.com/amqp-node/amqplib/blob/v2.4.3/package.json), [types](https://github.com/amqp-node/amqplib/blob/v2.4.3/index.d.ts), [channel API](https://amqp-node.github.io/amqplib/channel_api.html).
- BullMQ: [releases](https://github.com/taskforcesh/bullmq/releases), [worker options pinned](https://github.com/taskforcesh/bullmq/blob/v6.7.12/src/interfaces/worker-options.ts), [processor types](https://github.com/taskforcesh/bullmq/blob/v6.7.12/src/types/processor.ts), [workers](https://docs.bullmq.io/guide/workers), [connections](https://docs.bullmq.io/guide/connections), [graceful shutdown](https://docs.bullmq.io/guide/workers/graceful-shutdown), [concurrency](https://docs.bullmq.io/guide/workers/concurrency), [retry](https://docs.bullmq.io/guide/retrying-failing-jobs), [stalled jobs](https://docs.bullmq.io/guide/workers/stalled-jobs), [sandboxed processors](https://docs.bullmq.io/guide/workers/sandboxed-processors), [cancelling jobs](https://docs.bullmq.io/guide/workers/cancelling-jobs).
- Kafka: [Confluent client overview version 1.11](https://docs.confluent.io/kafka-clients/javascript/1.11/overview.html), [migration from KafkaJS](https://docs.confluent.io/kafka-clients/javascript/current/migration.html), [Confluent pinned release](https://github.com/confluentinc/confluent-kafka-javascript/releases/tag/v1.11.1), [manifest](https://github.com/confluentinc/confluent-kafka-javascript/blob/v1.11.1/package.json), [promise consumer source](https://github.com/confluentinc/confluent-kafka-javascript/blob/v1.11.1/lib/kafkajs/_consumer.js), [KafkaJS releases](https://github.com/tulios/kafkajs/releases), [KafkaJS consumption](https://kafka.js.org/docs/consuming). Do not assume parity of run/commit/rebalance semantics from migration API names.
- PostgreSQL: [LISTEN](https://www.postgresql.org/docs/18/sql-listen.html), [NOTIFY](https://www.postgresql.org/docs/18/sql-notify.html), [node-postgres Client](https://node-postgres.com/apis/client), [pinned node-postgres implementation](https://github.com/brianc/node-postgres/blob/pg%408.23.0/packages/pg/lib/client.js), `_handleNotification` emits `notification`.
- Deployment: [Kubernetes pod lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/), [KEDA scalers](https://keda.sh/docs/latest/scalers/). Scaling remains optional and externally controlled.

### Professional-conventionality source review (2026-12-06)

Owner requires proof of recognizable industry structure and actual file contents before freeze, including challenge to gratuitous abstractions, not an architecture created to please the owner. Source inspection is evidence of real patterns, not proof of frequency across all industry projects, runtime correctness, or a single canonical TypeScript folder layout. The selected comparison includes actual maintained product source, a library implementation and official SDK reference code. Reviewed the exact files below at the retrieved refs; not all repositories, full dependency graphs or deployed systems. No independent review or execution of these external applications. References are source evidence, not code to copy wholesale. Existing stack, local authority and no-unapproved-simplification rules still bind.

| Comparator and source (exact ref) | Observed shape/content | Offscreen implication and limit |
| --- | --- | --- |
| [Temporal monorepo sample](https://github.com/temporalio/samples-typescript/blob/d62639d8b8986df54b6a5fc2af7a4c010d799339/monorepo-folders/packages/temporal-worker/worker.ts) (blob `d4997e464bbddd2e99077a2031b672b9da572318`); [production sample](https://github.com/temporalio/samples-typescript/blob/d62639d8b8986df54b6a5fc2af7a4c010d799339/production/src/worker.ts) | Separate worker and workflows workspaces; native `Worker.create`, explicit activities/workflows path; production sample selects prebuilt bundle, then `run`. | Supports DUR's thin composition and package-owned work; sample is not a production application or proof of its exact lifecycle/codec. No reason for a second generic Temporal wrapper. |
| [Dittofeed startWorker](https://github.com/dittofeed/dittofeed/blob/91277939a9afcee797ab2562025f6b02d823b00c/packages/worker/scripts/startWorker.ts), [buildWorker](https://github.com/dittofeed/dittofeed/blob/91277939a9afcee797ab2562025f6b02d823b00c/packages/worker/src/buildWorker.ts), [config](https://github.com/dittofeed/dittofeed/blob/91277939a9afcee797ab2562025f6b02d823b00c/packages/worker/src/config.ts) | Product monorepo worker workspace contains start script, buildWorker, typed config, telemetry and Dockerfile; imports workflows/activities from backend-lib; native Runtime, NativeConnection and WorkerOptions including capacity and interceptor settings; returns native Worker and runs it. | Strong close comparator for direct registration, validated config, native SDK options and own deployment. Do not copy its config singleton, internal deep imports, option logging or versioning API across versions; Offscreen public exports and sensitive content/key custody stay binding. |
| [PostHog entrypoint](https://github.com/PostHog/posthog/blob/8a61c22eab0d5f7b2783ad739d8854b1fef84788/nodejs/src/index.ts), [server](https://github.com/PostHog/posthog/blob/8a61c22eab0d5f7b2783ad739d8854b1fef84788/nodejs/src/server.ts), [lifecycle](https://github.com/PostHog/posthog/blob/8a61c22eab0d5f7b2783ad739d8854b1fef84788/nodejs/src/lifecycle.ts) | Real product selects server classes with explicit configured mode switch and composes named consumer capabilities; shared telemetry/lifecycle. | One normal entrypoint selecting compiled workload is a genuine production precedent, not a mandate to adopt its large class/capability registry, default fallback, Promise.allSettled cleanup ordering or multiple simultaneous roles. Offscreen admits only actual roles and fails closed. |
| [Twenty queue-worker entry](https://github.com/twentyhq/twenty/blob/c0cf243b7c9ba05ac6c6f271f22b2c3a602c75e9/packages/twenty-server/src/queue-worker/queue-worker.ts), [module](https://github.com/twentyhq/twenty/blob/c0cf243b7c9ba05ac6c6f271f22b2c3a602c75e9/packages/twenty-server/src/queue-worker/queue-worker.module.ts) | Product starts native Nest application context for queue worker, enables shutdown hooks, module destruction drains workers. | Framework-native lifecycle when a product already uses it for worker composition. Not grounds to add Nest to Offscreen's Node Worker or clone decorators/discovery. |
| [Infisical queue-service](https://github.com/Infisical/infisical/blob/b34f2e57da3018c72d79af85047f47d1827934d3/backend/src/queue/queue-service.ts#L915), [audit-log-outbox workload](https://github.com/Infisical/infisical/blob/b34f2e57da3018c72d79af85047f47d1827934d3/backend/src/ee/services/audit-log-stream-outbox/audit-log-stream-outbox-queue.ts) | Product uses `new Worker(name, jobFn, options)`; shutdown closes native workers; workload factory supplies handler, own concurrency and outbox recovery. | Native BullMQ constructor/processor/close are recognizable. Its existing queue container and product-specific scheduler are not precedents for generic multi-transport interfaces in a new host. |
| [n8n RabbitMQ trigger](https://github.com/n8n-io/n8n/blob/a6dfac0049baf88b8835ea2a9fa961eb3fcb49aa/packages/nodes-base/nodes/RabbitMQ/RabbitMQTrigger.node.ts#L282), [GenericFunctions](https://github.com/n8n-io/n8n/blob/a6dfac0049baf88b8835ea2a9fa961eb3fcb49aa/packages/nodes-base/nodes/RabbitMQ/GenericFunctions.ts#L253) | Real integration calls amqplib `prefetch`, `consume`, tracks messages and uses native ack/nack based on actual execution outcome; native channel and connection close. | Native channel shape and settlement separation supported; not proof of recovery at candidate amqplib pin, or of any particular product retry/ack policy. |
| [n8n Kafka V2 ConsumeTopic](https://github.com/n8n-io/n8n/blob/a6dfac0049baf88b8835ea2a9fa961eb3fcb49aa/packages/nodes-base/nodes/Kafka/v2/consumer/ConsumeTopic.ts) (blob `293499733f7eece23966ca7f9dc50b0889dbd338`), [consumer factory](https://github.com/n8n-io/n8n/blob/a6dfac0049baf88b8835ea2a9fa961eb3fcb49aa/packages/nodes-base/nodes/Kafka/v2/transport/consumer.ts), [client](https://github.com/n8n-io/n8n/blob/a6dfac0049baf88b8835ea2a9fa961eb3fcb49aa/packages/nodes-base/nodes/Kafka/v2/transport/client.ts) | Uses the same Confluent JS client family; literal lazy native binding import; connect/subscribe/run; `eachBatchAutoResolve:false`, `isRunning`/`isStale`, explicit resolved offset after effect, `commitOffsetsIfNecessary`; AbortSignal/outer bounded disconnect, reported fatal startup failure. | Particularly strong evidence for real SDK-specific adaptation and lifecycle. Compare native batch resolution with the provisional explicit per-message commit in §8.4; don't copy n8n's retry delay, logger classification, group-join polling or permissive startup grace without an Offscreen requirement. Batch auto-resolve and broker auto-commit are distinct. Its product logic/offset precision/ownership and exact version are not our proof. |
| [Graphile Worker main](https://github.com/graphile/worker/blob/097ea4912a0e155814c6da8abc206da4c3f4256f/src/main.ts) (blob `7d53004156fea6aae78b153066d1e96f4f68d4e1`) | Maintained queue-library implementation holds a leased listener session, handles notification events, retries connection with exponential backoff and owns cleanup. | Real precedent for a dedicated listener/session and reconnection. A permanently leased pool client or dedicated pg Client can both be conventional; choose actual DB connection budget/ownership. Do not copy Graphile's queue tables, scheduler, global pool registry or signal broadcasting; raw LISTEN is not its durable queue. |

Primary contracts: [RabbitMQ confirms](https://www.rabbitmq.com/docs/confirms) and [consumers](https://www.rabbitmq.com/docs/consumers) for channel-scoped acknowledgement, prefetch and cancellation; [BullMQ workers](https://docs.bullmq.io/guide/workers), [graceful shutdown](https://docs.bullmq.io/guide/workers/graceful-shutdown), [going to production](https://docs.bullmq.io/guide/going-to-production) for native processor, close and durable Redis/noeviction; [PostgreSQL 18 LISTEN](https://www.postgresql.org/docs/18/sql-listen.html) for commit subscription before initial state inspection; [Kubernetes probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/) and [Pod termination](https://kubernetes.io/docs/concepts/workloads/pods/pod-termination/) for local liveness, distinct readiness and outer termination. Current documentation is not pinned-version runtime proof; keep the exact SDK source/installed gates in this candidate. In particular readiness false is not a broker intake stop: an outbound polling consumer must explicitly stop native intake. Kubernetes readiness changes service routing, not AMQP/Kafka/Temporal work delivery.

**Standard-first judgment and explicit deviations.** Native SDK composition, explicit workload selection, package-owned handlers, ordinary config, native capacity controls, lifecycle, role-local operational health and integration tests are conventional and source-supported. Folder spelling, count, splitting by transport versus workload and shared lifecycle shape are project-specific. None of the observed examples establishes that pre-implementing four unused general-purpose transport adapters is the ordinary production lifecycle; this is a deliberate owner-directed investment, not evidence that a wrapper is necessary. A tiny application-local native composition can meet that direction without a general abstraction. Native `WorkerOptions`, `Processor`, AMQP message/channel, Kafka consumer payload and pg listener remain visible to the engineer. Every extra helper must own real validation/lifecycle/cleanup or other demonstrated need; reject forwarding-only abstractions, framework-style registries and artificial file symmetry. Do not remove any of the five selected capabilities on this basis. If concrete proof favors a materially smaller scope or a different boundary, raise the exact trade-off for owner decision. This review supports the **pattern**, not the earlier illustrative source tree as an exact standard or the selected host as already production-ready.

## 5. Meaningful differences, not an interchangeable interface

| Property | Temporal | RabbitMQ | BullMQ | Kafka | PostgreSQL LISTEN |
| --- | --- | --- | --- | --- | --- |
| Native work unit | Workflow task, activity | AMQP delivery | Redis-backed job | Record within partition | Transient notification |
| Durable source | Workflow history / task queues | Durable broker topology, persistent confirmed publish | Redis job data/locks, persistence configuration | Retained append-only log | None for notification; separate durable data |
| Completion | SDK reports workflow/activity outcome | Manual ack on original channel | SDK transitions job state | Offset progress for group | None |
| Failure | Activity retry policy, workflow failure/cancel | Unacked delivery redelivered; nack/DLX | Attempts/backoff, stalled recovery | Replay from committed offsets; owner retry policy | Lost signals require state reconciliation |
| Ordering | Deterministic workflow history | Queue delivery order with concurrency/redelivery caveats | Queue priority/delay/concurrency affect completion | Per partition, not topic-wide | Commit order; duplicates can fold in same tx |
| Scaling | Compatible workers for same task queue | Competing consumers | Competing Workers | Consumers in group up to partition count | Broadcast to listeners, not competing queue |
| Representative native integration test | Recoverable two-stage computation | Routing + manual delivery custody | Delayed/retrying job | Per-key order and replay | Wakeup + refresh durable version |

No transport makes external effects exactly once. Native completion is permitted only after the operation's required durable state/effect custody. For a database operation, use existing owner idempotency and transaction boundary; for paid provider effects, DUR/Usage/Models own admitted attempt, financial reservation, settlement and recovery. No fallback to another transport on failure. Do not treat delivery tag, offset, job ID or Temporal activity attempt as an authorization grant. A retry of uncertain external effect must follow owner recovery, never blindly issue a second paid request.

## 6. Physical structure and ownership

Actual Worker tree on `main` after the WORKER-CRAFT-01 squash (base `0a50790a5`). Other transports are not created:

```text
apps/worker/
  README.md
  package.json
  tsconfig.json
  src/
    main.ts
    config/env.schema.ts
    health.ts
    roles/story-play.ts
    transports/temporal.ts
  test/start.test.mjs
```

RabbitMQ, BullMQ, Kafka and `postgres-notify` transport files in option A/B below are **not** landed source.

The landed DUR host already has `config/`, `health.ts` and `roles/story-play.ts` because those files hold real configuration, probes and Story Play composition. WORKER-CRAFT-01 adds `transports/temporal.ts` for the same reason. `bootstrap.ts`, `health/` and `lifecycle/` are not present and are not required. Domain Workflows and Activities stay in `packages/domain/story-play`. The shapes below are the §6 comparison, not a second tree to build:

```text
A. Minimal direct native composition (preferred starting point, illustrative)
apps/worker/
  README.md
  package.json
  tsconfig.json
  src/
    main.ts                       # DUR entrypoint; retain native construction
    config.ts                     # only if actual DUR/source needs separate config
    rabbitmq.ts                   # real native host lifecycle, not empty stub
    bullmq.ts                     # real native Worker/Processor composition
    kafka.ts                      # real native Consumer composition
    postgres-notify.ts            # real session and resubscription lifecycle
  test/
    start.test.mjs
    integration/                  # native suites for each actual host capability
    fixtures/                     # test-only producer, handler, workflow and data

B. Group native transport files when multiple files/roles justify it
apps/worker/src/
  main.ts
  [existing DUR config/health/bootstrap if present]
  roles/                          # actual workload compositions, only when useful
    story-play.ts                 # exact DUR role and registration retained
  transports/                     # directory organization, not a common interface
    rabbitmq.ts
    bullmq.ts
    kafka.ts
    postgres-notify.ts
    [temporal.ts only if actual extraction demonstrably improves reuse/test seam]
```

Both shapes preserve all five production-grade hosting capabilities in **candidate** scope, one normal source/build and tests of the actual source. For the landed Temporal-only host, WORKER-CRAFT-01 selected option B's `transports/temporal.ts` extraction; option A remains historical comparison, not the selected organization. The other four transport files in option B are still not created. The first shape is a smaller candidate, not an adopted scope reduction or frozen file list. The second may become more readable as multiple transport files grow; choose based on actual code cohesion and dependency direction, not folder quotas. A role file should compose explicit workload dependencies and a native host; not relay arguments across several levels. `main.ts` owns top-level startup and errors; a separate bootstrap only if it separates actual lifecycle/setup from the process entrypoint. Configuration validates actual role-specific settings, existing OBS owns telemetry, existing DUR/INFRA health/probe conventions apply. Do not create empty folders, `index.ts` barrels, classes, registries, status enums or shared lifecycle libraries because a directory tree looks complete. A separate application per transport is unnecessary as the default and would change the owner-selected generic app; independent processes/images for actual roles are permitted only for measured dependency/security/resource differences. Native library API remains ordinary and directly readable.

Production transport functions expose only the arguments needed by the native SDK and the actual host boundary. Prefer native types: Temporal Worker registration/options from DUR, AMQP delivery callback with explicit acknowledgement outcome/policy, BullMQ `Processor`, Confluent `EachMessagePayload` handler, PG reconciliation callback. These are **different** signatures, not implementations of a generic `Transport`, `WorkerAdapter`, `Job`, `Ack`, `RetryStrategy`, `register()` or `startAll()`. Native resource custody, lifecycle and bounded intake remain in the application host; workload-specific validation, domain effects, idempotency, retry eligibility and permanent rejection meaning remain with the future owner package. Use direct calls and explicit imports, not a plugin registry or handler-name env selection. One small transport-local function may compose native connection/worker operations for its actual test and future workload callers; do not add a public package or a generic abstraction to simulate reuse.

The production switch admits only compiled, fully wired real workload roles. The sole compiled role is `story-play` on Temporal. Dormant native hosting functions are compiled and tested, but not called by default, and cannot be selected as transport-only no-op roles. Unregistered role values fail before connection acquisition. A future RabbitMQ workload adds a specific role composition importing the real owner-package handler, config, topology and authorization; it reuses qualified hosting code instead of reimplementing it. BullMQ and Kafka likewise. PostgreSQL LISTEN registration supplies a real channel and owner read/reconcile operation; it is not a generic message queue. No app-to-tools import, no new fixture workspace, no synthetic workload package in production. Integration tests import the emitted hosting module or use the existing TypeScript test conventions against the exact production source, launch a test-owned child process where needed, inject test-owned native registrations and exercise real lifecycle. Test entrypoints/fixtures are outside the production compilation and image; production source never imports test fixtures. Test success does not claim integration of an absent workload. A role image split, if justified by native dependency closure, uses the same normal code and composition; no permanent second build or mode dedicated to demonstrations.

### Package / owner boundaries

| Area | Owns | Explicitly does not own |
| --- | --- | --- |
| Worker app / WRK | Native host transport code, config, registration composition, resource custody, lifecycle, operational signals | Business handlers, persistence, workflow strategy, finance |
| DUR / Story Play | First production workflow/activity exports, starter/attempt contract, admission/recovery/settlement, real first host construction | New generic transport framework |
| FND / DEL / Agents | Admitted agent operations, tool/delegation semantics and execution contracts | Broker role selection |
| Domain / Usage / Models / DB | Durable business state, idempotency, SQL, paid-effect custody and authorization | Generic worker tables or scheduler |
| INFRA / DEV | Images, optional services, isolated endpoints, versions, limits, deployment, security | Business retry policy and workload implementation |
| OBS | Shared Pino/OTel policy, collection and privacy | Additional product telemetry stack |
| Worker integration tests | Test-owned registrations, producers, fixture data and native failure evidence using actual hosting code | Product execution, payment and external providers |

### DUR coordination

Current DUR E2 selects `packages/domain/story-play/src/{workflows,activities,admission,execution}` and worker exports supplying activities and workflow registration; `apps/worker/src/roles/story-play.ts` composes them with host-owned clients. Its §9 DUR-INV-1 content boundary, authenticated PayloadCodec on Client and Worker, failure converter, payload size/offload, versioning and Usage Run transfer/recovery are material to the host and not resolved by WRK. Retain the native converter/bundling/registration and credential custody chosen by DUR. Integrated host source is on main at `0a50790a5`; W6-07 native qualification (TASKS T06/T07: role process, S3, drain, killing a separate Worker process, production bundle and Temporal TLS) remains open and is not waived by WORKER-CRAFT-01. The finance-first attempt T0, transaction cores, deterministic workflow ID, post-commit start/reconciliation and paid-result-before-Activity-completion remain DUR decisions, not things to reimplement here. Review fatal-poll defect and early-stop semantics before activation; file moves do not fix that. Reuse its registration and actual host for Temporal tests; no second production Temporal host or fixture-only runtime implementation. WORKER-CRAFT-01 applied the smallest behavior-preserving extraction (`transports/temporal.ts`); leave workload and financial logic intact. Preserve the authoritative DUR Workflow/Activity and Usage boundary. Any change to its guarantees requires DUR and owner approval; generic WRK tests never certify its paid or durable product path. Optional infra design and pinned SDK research for the four non-landed transports can continue independently.

## 7. Configuration and process contract

Keep ordinary `WORKER_ROLE` literal workload selection and the DUR-selected validated schema. No second env namespace or runtime test flag. Each compiled role defines only required native connection options, workload names and conservative concurrency. Values below illustrate conventional configuration names, not adopted DUR names or permission to expose arbitrary registration from env. Reuse exact existing DUR/INFRA config where suitable. Transport hosts accept validated typed native options; tests supply the same options directly or through a test-owned child entrypoint. A configured broker address never activates a role by itself.

| Key or equivalent | Contract |
| --- | --- |
| `WORKER_ROLE` | Closed enum of **real registered workload roles**. Required per DUR contract; unregistered/unknown fails before network. No fallback to a fixture or generic no-op role. |
| startup/drain budgets | Positive bounded duration; set production values using DUR/INFRA, role-specific native grace and outer termination deadline |
| Temporal | Address, namespace, task queue, native TLS/auth, slot limits; preserve exact DUR ownership and config |
| RabbitMQ | AMQP URL/credentials, approved queue and topology, prefetch and applicable native recovery settings; provided by actual role |
| BullMQ | Redis endpoint/credentials/TLS, explicit queue/prefix, concurrency and approved lock/stall policy; dedicated queue service, not cache |
| Kafka | Brokers, group/topic, TLS/SASL, offset and fetch settings, partition concurrency and native commit policy |
| PostgreSQL | Dedicated listener connection, explicit approved channel, ordinary owner read/pool, bounded reconciliation/reconnect |

Never print raw credential values. Each role receives only its service and domain permissions; Kubernetes secret/network policy and exact database/broker authorization provide real isolation. Native tests use owned disposable resources and separately scoped credentials, allowlisted child environments without ambient production/provider credentials, no fallback to product endpoints. Test-owned registration and topology stay outside runtime application source. Security mode must be explicit, TLS validation not silently disabled. Plaintext may be justified only by approved isolated local topology; deployment owner selects production authentication and TLS. No new resource allocator or runtime test-mode admission system. Process only the selected real role; a compiled native SDK dependency cannot itself initiate a connection on import. Do not initialize unselected transports.

Process order (role-specific native lifecycle, reuse DUR's existing app-level ownership, no universal worker interface):

1. Parse typed selected role config, initialize local logs and allowed observability. Install signal handling before awaits; for Temporal SDK native signal ownership is special (below).
2. Acquire only required connections, clean up partial acquisition. Register known handlers. Start native consumption, observe failures, never leave rejected run promises unobserved.
3. Startup/ready reflect actual initialized role, connection/registration, ongoing fatal/draining state. Temporal RUNNING is local readiness evidence, not proof of successful remote poll; Kafka empty assignment may be a healthy standby. Liveness stays local.
4. SIGTERM: mark unready immediately; stop intake with native method; drain already admitted work; cancel cooperatively where supported. Bound total time. Close connections/pools and telemetry only after relevant borrowers settle. Exit nonzero on fatal/forced/ambiguous completion; no false clean drain logs.
5. External supervisor enforces hard deadline if a native promise hangs. K8s termination grace exceeds app drain + flush + finalization margin; no `process.exit(0)` before work settles. Test subprocess uses bounded timeout; production readiness/termination budgets require DUR/INFRA acceptance.

Initial qualification values: 30 s startup, 20 s drain, 30 s external termination after SIGTERM; Temporal native activity grace 5 s, force 15 s, leaving finalization margin. These are deliberately conservative example/test values, not measured production guarantees or a change to DUR policy. Production roles receive explicit sizing and timeouts based on workload and deployment constraints. Test intentionally stuck handlers and failure classification. Keep event-loop responsive; CPU work requires native sandbox/process/thread or distinct role. Increasing async concurrency does not parallelize synchronous JavaScript.

## 8. Native compositions and lifecycle contracts

The snippets illustrate **production native hosting functions** receiving explicit typed workload registrations and validated options; they omit repetitive config, owner handler bodies and operational wiring. They are not executable complete hosts or independent substitutes for DUR. Actual implementation must meet the ordering and negative-case contracts. Integration tests inject ordinary test-owned registrations into these very functions; no parallel fixture host or runtime test flag. Shared concepts are documented, not turned into a shared generic transport interface.

### 8.1 Temporal: durable workflow execution

```ts
import { NativeConnection, Runtime, Worker } from '@temporalio/worker';
// Registration supplied by the owning role; reuse DUR actual export.

Runtime.install({ shutdownSignals: ['SIGINT', 'SIGTERM'] });
const connection = await NativeConnection.connect({ address: config.address });
// Resolve the early-stop case before create; retain connection ownership.
const worker = await Worker.create({
    connection,
    namespace: config.namespace,
    taskQueue: config.taskQueue,
    workflowsPath: registration.workflowsPath,
    activities: registration.activities,
    maxConcurrentActivityTaskExecutions: 2,
    maxConcurrentWorkflowTaskExecutions: 2,
    shutdownGraceTime: '5s',
    shutdownForceTime: '15s',
});
await worker.run();
// Close only after observed safe STOPPED settlement, not on ambiguous hang.
await connection.close();
```

Product role registration is supplied by DUR. The code above illustrates native SDK operations, not the complete DUR Worker: actual selected converter/key custody, versioning, bundles, interceptors, telemetry and real activity dependencies must be carried over from DUR. It is not a second Temporal implementation or a replacement for its exact host. Production may use a prebuilt workflow bundle; dev uses explicit workflow path. Do not pass both or dynamically discover workflows. Workflows cannot import Node I/O, arbitrary external dependencies or provider secrets; use deterministic workflow APIs. The fixture workflow runs two activities separated by a durable timer. Activity one deliberately fails on a controlled first attempt; activity two is a harmless delayed calculation with heartbeat/cancellation demonstration. Explicit finite `startToCloseTimeout`, retry maximum attempts 3, initial interval 1 s, bounded heartbeat timeout for long activity. Native `proxyActivities` gives typed calls; `Context.current().info.attempt` and cancellation signal are SDK-owned. Test client starter belongs in test fixtures, not production worker. Give workflow ID a run-specific deterministic value for the exercise; inspect resulting history, not a worker-owned duplicate journal.

Lifecycle detail from pinned source and archived SDK-LIFECYCLE: install native Runtime before asynchronous connection acquisition; one Runtime and native connection per role/process. Signal handler may observe stop intent to turn readiness off and handle early connection acquisition, but must not duplicate native `shutdown` dispatch. Check stop before create; close acquired connection if no worker created. `Worker.create` is not cancellable via public abort and does not provide a public dispose-never-run operation. If create succeeds after shutdown was requested, run once and let the native Runtime shutdown latch initiate shutdown; there can be brief polling in this race. For production DUR must explicitly accept/mitigate this in its admission and custody contract. Do not call `shutdown()` on INITIALIZED. For a normally drained run, inspect native state and run promise; close connection after settled STOPPED. On rejection distinguish failure, uncertain settlement, and safely closed resources; do not report a `finally` close as a successful drain. If native promise hangs, external termination is a failure, not a successful shutdown. Native grace/force does not bound all connection/finalization phases. Test fatal poll issue #2745 if reproducible in disposable environment and track mitigation with DUR; no hidden wrapper around SDK runtime.

Bound native execution slots; fixed slot tuning mutually exclusive with native resource tuner. Workflow task capacity is not activity capacity. Local versus remote activities and workflow replay require distinct consideration; do not expand beyond selected host capability. Readiness: successful creation and RUNNING, unready on fatal error or draining; record remote poll success separately where available. Logs/metrics: worker state, task queue, native poll/task/latency/slots, attempt and failure classification; native core metrics via supported exporter, no second metrics subsystem. Production TLS/mTLS/API credential and namespace scoped authorization; separate test credentials and task queue/namespace. Worker replicas may share compatible task queue; versioning and replay compatibility owned by DUR. Workflow history is not application data ownership. No direct paid work or business mutation by fixture.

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

Here `trackDelivery` is a role-local bounded in-flight set, not a framework. The selected handler is injected by the registered workload role. In native tests a test-owned function validates a small message and simulates I/O. The production host applies the explicit native settlement decision supplied by that owner, never invents business retry classification. Store the returned consumer tag and channel for cancellation. `handleOnThisChannel` awaits owner effect then calls `channel.ack(message, false)`; permanent invalid input calls `channel.nack(message, false, false)` to the explicitly configured DLX. A known transient failure may nack with requeue only under the workload-approved bounded broker delivery-limit; tests demonstrate that policy, no infinite immediate requeue or home-grown retry scheduler. For product, delayed retry/DLX, acknowledgement and custody policies require owner-specific approval. If DLX cannot safely transfer messages, topology is not accepted; dead lettering is not inherently guaranteed durable transfer. Do not ack an unknown outcome. Acks are channel-scoped and can be lost when socket closes. Never ack delivery from old generation on new channel. Delivery callback rejection is observed; no fire-and-forget promise.

Recovery: mark unready on connection/channel/cancel failure; compare ordinary fail-fast process restart under orchestration with amqplib pin-native recovery. Native `setup` is the proposed same-process reconnection mechanism, not permission for a second reconnect manager. A clean process restart naturally discards old in-flight process state; it incurs downtime and must preserve redelivery/owner custody. If native same-process recovery is selected, recreate channel and registration using native `setup` and prove generation/drain boundaries. Attach channel error/close handlers too. Confirm actual recovery event/registration semantics for pinned amqplib, including broker cancellation and channel-only failure. Before new registration, ensure old-generation work has stopped or settled within bound, otherwise terminate process nonzero; prevents doubled local in-flight capacity. Reconnection alone does not cancel application handler. Readiness after successful registration, not just socket open. Shutdown cancels known consumer tag (deliveries arriving before cancel acknowledgement still count), awaits in-flight set, closes channel then connection (also stops recovery); guard against recovery setup racing stop. On timeout, close/terminate, unacked deliveries eligible for redelivery; do not claim clean completion. Distinguish auth/topology permanent errors from transient disconnect, bounded initial retries; sustained reconnect uses native backoff. No universal reconnect manager.

Metrics: ready/unacked queue depth from broker, redelivery, prefetch/in-flight, processing latency, dead-letter count, channel/connection recovery and drain failures. Consumer credentials read permitted queue; producer write specific exchange; topology permissions separated, do not require configure permission just because sample calls assertQueue. TLS and heartbeat, vhost isolation, finite body size. Queue competing consumers scale independently; KEDA queue-depth scaler optional, do not activate. CPU tasks use separate role or worker threads, not event-loop-blocking callback.

Proof: publish routed persistent confirmed messages; prefetch 2 bound while held callbacks; permanent malformed input enters DLQ; transient redelivery reaches limit; process killed before ack redelivers, ack after success prevents normal repeat; restart broker and verify recreation without old-channel ack or overlapping generations; cancel on SIGTERM and drain; broker cancels consumer; wrong vhost/credentials fail without secrets; no publish to real namespace.

### 8.3 BullMQ: delayed, retryable Redis-backed jobs

```ts
import { Worker } from 'bullmq';
// Processor is supplied by the owning workload role.

const worker = new Worker(config.queue, registration.processor, {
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

Integration test supplies a native Processor (including explicit malformed-name rejection) and a native Queue producer in test fixtures: job name `calculate`, controlled data, `attempts: 3`, `backoff: { type: 'exponential', delay: 1000 }`, one delayed job and bounded completed/failed retention. Producer connections should fail fast with finite request retries; worker connections normally allow reconnect and `maxRetriesPerRequest: null`. A Redis connection can hang indefinitely in adverse conditions: startup/termination deadlines apply. No QueueScheduler or custom delayed jobs scheduler. Worker returns result on success, throws Error on retryable workload failure, uses `UnrecoverableError` for known permanent invalid job. Native locks and stalled recovery, do not add manual ack. Job ID deduplication depends on retained job and is not durable operation idempotency. Actual `signal` cancellation and `cancelJob` API must be verified against selected tarball; processor cooperates with `AbortSignal` when supported. On shutdown mark unready, call native `close()` once (normal drain, not a built-in deadline), await running, then close any separately owned Queue/Redis resources. Use outer deadline; forced `close(true)`/kill is not a clean drain. After process death a stalled job can be processed again. No manual lock renewal or custom retry loop.

Separate queue Redis from cache; persistence and replication/failover configuration determine durability. DEV-D01 E2’s actual Redis cache receipt uses a cache ACL that denies EVAL and a tmpfs configuration that is empty after restart; it is not a suitable BullMQ job-store profile. INFRA/DEV must offer a distinct queue-specific environment, including the native Lua permissions and persistence needed for the chosen proof. Existing DEV-D01 E2 also records only partial launcher qualification, including a Redis stop failure and incomplete isolation checks; do not infer this investigation can provision those services safely. `maxmemory-policy=noeviction` for queue correctness. Verify Redis TLS/ACL connection settings, dedicated namespace/prefix, no cross-role keys; prefix is not isolation. Native worker error/connection events and readiness, job counts, failure/stall, delayed/waiting age, processing duration, lock failures. Use native concurrency for I/O; CPU-bound work use native sandboxed file processors or worker threads option with bounded pod resources; prevent event-loop starvation of lock renewal. No separate CPU pool unless a real workload warrants it. BullMQ autoscaling requires correct backlog signal for BullMQ states, not guessed Redis list length; defer autoscaling to INFRA.

Proof: delayed start not before native delay; retryable first failure retries with configured backoff; permanent invalid job fails without ordinary retries; job result visible after successful processing; concurrency peak <= 2; kill after pickup, prove native stalled recovery and at-least-once risk; Redis reconnect observed; SIGTERM waits for active jobs and stops fetching, forced timeout classified; no queue contents in logs, no default service activation. Lock-expiration test uses explicit test-specific short settings, not production tuning.

### 8.4 Kafka: ordered per-partition event stream

Prefer Confluent's maintained promise API if the compatibility gate passes. The exact v1.11.1 `lib/kafkajs/_consumer.js` source (blob `ce009f2ce418001a3dd7d7148d255beb198a5986`) materially narrows the earlier uncertainty: lines 720–733 set native offset auto-store false internally and reject a caller override; 1642–1690 catch handler failures and seek back, storing offset + 1 only after successful return; 2108–2165 log seek failure and may commit seeks with auto-commit on; 2020–2045 implement explicit `commitOffsets` using native `commitCb`; 2464–2473 expressly forbid calling `disconnect` from within a message/batch callback. `run` starts the consumer loop; its resolution is not completion. Cache invalidation and batch offset handling include newer tracking changes (366–397, 961–975, 1781–1799); do not infer native proof from source or adopt a batch/pause design from KafkaJS examples. Official [version 1.11 consumer documentation](https://docs.confluent.io/kafka-clients/javascript/1.11/overview.html) supports the basic success/failure distinction. The selected hosting failure-stop invariant is stronger than ordinary retry-on-throw.

Provisional initial Kafka hosting policy for comparison: explicit per-message commit after successful effect, with automatic commits disabled, no offset auto-store override, one handler per partition and up to two partitions active. n8n V2 provides an actual maintained Confluent precedent for native `eachBatchAutoResolve:false`, `resolveOffset` and `commitOffsetsIfNecessary` with stale/running checks. Compare those native batch facilities against the simpler explicit commit variant using the same fail-stop/contiguous-prefix/rebalance/precision/drain negative tests. Do not adopt a custom offset tracker, a user-space scheduler or n8n-specific retry policy. Candidate choice remains conditional; a native API satisfying the invariants with less code is preferable, without altering guarantees. This trades throughput for clear inspection of the acknowledged offset boundary. Native handler exceptions are not a process-stop mechanism. A role-local failure latch closes admission synchronously on first handler/commit failure, resolves a stop request for the outer lifecycle, and rethrows. Later callbacks must not run effects or commit. A concurrently admitted callback on another partition may settle its effect; after stop it should not start a new commit (replay is permitted). A previously submitted commit may settle and is not assumed retractable. Do not retry uncertain commits or effects blindly. The outer lifecycle alone initiates bounded disconnect, never the handler itself. Normal signal stop closes admission and drains admitted effects under the external deadline. Failed or uncertain effects/commits are not a clean drain. No common supervisor abstraction or independent queue.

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
            await registration.handleRecord({ topic, partition, message });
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

Use the explicit singleton partition offset, never no-argument `commitOffsets()`, which can commit SDK-stored offsets unrelated to the intended success boundary. The installed SDK's offset conversion, assignment and rebalance/commit callback behavior must still be inspected and proven: prove the supported offset range and explicit fail-closed behavior before a consumer can process offsets outside the actual client representation; the integration test includes the numerical precision boundary. Do not claim arbitrary 64-bit offset fidelity merely because the application uses BigInt. A small-offset fixture alone is not sufficient production hosting evidence. Broker rejects stale ownership or the host must demonstrate safe handling with the pinned native rebalance callback; no local ownership check alone can fence a broker race. A failed or ambiguous commit stops the process; on restart read committed group state. No commit beyond the contiguous successfully processed prefix of a partition. The first native integration test uses two partitions, keyed fixture sequences, explicitly created topic, one stable group and a second group for replay; explicit starting-offset policy for a new group. No built-in per-record retry/DLQ promise, endless reprocess loop, or offset advance for quarantine without durable workload-owned custody. If the native proof contradicts the selected semantics, keep Kafka held and return exact evidence to the planner. A later throughput-oriented automatic-commit example is a possible later workload-driven optimization only after the primary invariant is proven; not another implementation requirement.

Native librdkafka maintains connections, group heartbeats, assignment and rebalance; configure bounded fetch size/buffering (`queued.max.messages.kbytes`, related fetch limits) and partition concurrency <= 2 for initial tests; production sizing explicit. Record memory bound as a budget not exact bytes, since oversized first batches can exceed fetch targets. Max poll interval must exceed expected handler duration while preserving responsiveness; establish actual selected API poll/rebalance behavior. Backpressure uses native pause/resume when justified, no unbounded in-process message queue. Same partition processing stays sequential; parallel across partitions. Mark readiness on successfully connected/subscribed/running consumer; group assignment can be empty in a healthy excess replica; log assigned partitions as separate metric. Observe fatal errors and reconnect; native retries do not prove application effect. Drain via native disconnect and documented group leave/commit behavior, bound external deadline; do not close domain dependencies before handler settlement. On failure classify uncertain commit, replay safe by owner idempotency.

Security TLS + SASL/mTLS as supported, explicit brokers, ACL topic read/group authorization, separate producer ACL, no topic auto-create, no payload headers or secrets in logs. Metrics group lag, offset advancement, rebalance, assignment, processing latency, fatal/retriable errors, fetch buffers. Optional scale by lag up to partition count with KEDA; more consumers than partitions do not increase useful parallelism. Kafka is event log, not general delayed job queue; avoid custom timers and universal redelivery interface.

Proof: fixture producer sends keyed sequences to two partitions, observe per-partition order and <=2 concurrent partition handlers; new group replays retained records; crash after processing before explicit commit yields replay, restart same group from committed position; handler failure closes admission immediately and must never advance committed offset past failed record even if native seek fails or callbacks are already queued; commit rejection or lost commit response stops the role and is reported as uncertain until broker inspection; assert no subsequent effect or commit starts after failure latch, including another partition; group rebalance during processing cannot commit unrelated/revoked work or skip failure; temporary broker loss/reconnect; SIGTERM stops intake and leaves group within budget, forced timeout correctly classified. Inspect actual group offsets via native admin tooling. Native binding proof precedes any code commission for Kafka. If native compatibility is blocked, report evidence and owner alternative decision, do not silently substitute KafkaJS.

### 8.5 PostgreSQL LISTEN/NOTIFY: transient state-change signal

Native node-postgres Client emits notification events; use dedicated session, not a pool client checked out and released. Ordinary owner read uses its existing Pool/Drizzle path; LISTEN is connection management SQL, not domain SQL. For integration tests use a disposable database with fixture-owned one-row value/version; fixture producer commits UPDATE and `SELECT pg_notify($1,$2)` in one transaction. No new product table/migration. The actual workload registration owns the approved channel. Use a fixed literal or a strictly validated and correctly identifier-quoted channel; never interpolate unvalidated input. The test-owned channel is `worker_test_changed`. Payload contains only harmless wakeup signal; all database users can listen, no access-control boundary, no private text or IDs that expose protected data. Keep payload under PG default ~8000 byte limit; prefer empty notification payload.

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
    if (msg.channel === registration.channel) requestRefresh();
});
await listener.connect();
await listener.query(registration.listenSql); // trusted, fixed/validated identifier, autocommit
await reconcileSnapshot(); // calls owner registration; fresh transaction AFTER subscription
```

Initial subscription race: start listening and commit LISTEN before inspecting durable state in a new transaction. Notifications during/after that snapshot can be redundant; reconcile latest state, never infer count from notifications. `requestRefresh()` sets a dirty bit and schedules at most one asynchronous reconciliation loop. While dirty, clear bit then read fresh durable snapshot; notifications during the read set dirty again. Use at most one in-flight read; no per-notification promises/queue. During initial LISTEN setup accumulate dirty bit but defer actual refresh until subscription committed; initial snapshot and subsequent refreshes share same single-flight path. On read failure mark unready and retry within bounded local policy or terminate/restart; do not clear pending dirty state and claim success. Optional periodic reconciliation only if owner's eventual visibility requirement warrants it; no generic database scheduler.

Commit semantics: NOTIFY is delivered only when producer transaction commits; rollback sends nothing. Listener in a transaction may defer delivery until that transaction completes; keep listener outside transactions except LISTEN autocommit. Identical notifications on same channel within a transaction can be folded, delivery order across transactions follows commit, signals are not a durable history. Disconnect loses notifications. On `error`/`end`, mark unready, stop that generation, reconnect a fresh Client using bounded jittered backoff and repeat LISTEN + fresh snapshot before readiness; never reuse broken Client. Graphile Worker source confirms bounded reconnect of a dedicated listener session as an established pattern. A process restart with subscribe-then-snapshot is a conventional alternative; compare it with a small role-local abortable `node:timers/promises` retry loop against expected local and deployed availability and shutdown. No generic reconnect framework; do not build a library to wrap trivial behavior, and do not claim that socket reconnection recovers notifications. Serialize reconciliation across generations; if old read cannot settle in budget, exit nonzero. On SIGTERM abort reconnect sleep, stop accepting notifications, await active refresh, end client, close owned pool after borrowers settle. Native keepalive/connection timeout and optional bounded health check; socket connectivity is not proof of no lost signals. No acks, no retry of a signal, no offset, no replay, no job completion, no competing consumers. Each listener receives a broadcast and multiplying replicas duplicates refresh; do not scale it as a queue. If durable every-event processing required, use a real owner outbox/job queue with its own design, not NOTIFY payload.

Metrics listener connected/subscribed, time since successful reconciliation, reconnect/error counts, refresh latency, coalesced wakeups (if useful), notification queue usage on server, not invented queue lag. Use one extra dedicated connection in addition to normal pool, count DB connection budget; transaction-mode poolers cannot preserve session LISTEN. Separate integration-test DB and restricted role, no product connection fallback.

Proof: first subscribe/commit then snapshot, producer writes just before and during startup; final observed version correct. Commit emits and rollback does not; duplicates can fold; burst 100 notifications holds at most one reconciliation with bounded dirty state; disconnect listener, commit unseen update, reconnect and reconcile version without needing replay; signal received during refresh triggers subsequent refresh; invalid/failed reconciliation never reports ready; shutdown during sleep/read bounded. Two listeners receive same notification to demonstrate fanout rather than workload sharing. No product table changes.

## 9. Operational model, optional services and cost

Use existing shared logging/telemetry and the incoming DUR health/lifecycle surface. One workload role/process/pod by default because native libraries, failure, concurrency, memory, credentials and shutdown differ. One ordinary product image is default for roles with similar dependency/security closure; native Kafka or Temporal can warrant separated role images if dependency footprint or isolation materially differs. Native integration tests run the same actual hosting source in a test-owned process against one optional disposable service at a time; no alternate application entrypoint or permanent secondary deployment. INFRA owns image packaging and service manifests. Product operational endpoints `/startupz`, `/readyz`, `/livez` are internal only; use actual DUR conventions, no business HTTP. Liveness is local process progress, not the state of every downstream service. Readiness is role-local, unready during drain, not a claim that every external side effect is safe. Fatal unrecoverable connection/config failures exit nonzero; transient outages use native bounded recovery. No sensitive payload, URL credentials, broker message bodies or protected trace attributes in logs; metrics low-cardinality role/transport/outcome labels, avoid IDs. Use native tracing/context where justified; no custom distributed trace propagation framework. Log structured startup, ready, unready, drain start/end, recovery, fatal, forced termination. Explicitly distinguish accepted work, handler success, native completion and durable effect.

### Optional service definitions (INFRA/DEV coordination)

| Service | Current source | Proposed target, no provisioning authorized |
| --- | --- | --- |
| PostgreSQL | `compose.yaml`, existing DB owner / native verification resource | Reuse existing Postgres service and ordinary SQL owner; integration tests use owned disposable database/credentials and dedicated listener connection. No duplicate product Postgres service solely for LISTEN. |
| Temporal | `compose.temporal.yaml` | Reuse DUR and existing optional native service; namespace/task queue, persistence, auth and lifecycle under service owner. |
| RabbitMQ | No root RabbitMQ Compose file at observed main | Propose `compose.rabbitmq.yaml`: pinned supported image/digest, explicit optional start, scoped vhost/users, volume, health, ports and quorum/DLX topology under owner; no default activation. |
| BullMQ / Redis | `compose.redis.yaml` cache-only profile, unsuitable EVAL ACL/tmpfs | Propose distinct `compose.bullmq.yaml` or equivalent INFRA-selected optional queue-store service: separate Redis instance, `noeviction`, required Lua ACL, appropriate persistence, explicit ports/volume/health. Never share product cache merely for convenience. |
| Kafka | No root Kafka Compose file at observed main | Propose `compose.kafka.yaml` with supported pinned KRaft broker, explicit listener/advertised-listener config, owned persistent storage, topic/group auth, health and resource budget. No ZooKeeper or redundant UI by default. |

Optional service definitions must be operable infrastructure, not temporary samples. INFRA/DEV must explicitly reconcile the existing source-accepted RabbitMQ operator/chart/custody and incomplete native proof in `infra/platform/rabbitmq/` with their proposed Compose-first/Kind-Helm operating model before accepting new activation routes; do not revive the old installer, duplicate its platform control plane, or declare its resources absent. Extend the actual `scripts/dev-actions.sh`/`infra/development/config.mjs` service convention only under DEV ownership and after native identity/stop residuals are resolved where relevant. These are separate service contracts, not reasons to build Worker-side orchestration. Local single-node profiles prove native semantics and development operation, not production HA. Actual release service/deployment path remains independently scoped: no new broker replicas, Helm activation, credentials, routes or cloud services until real workload and separate infrastructure decision. Service owners select exact supported images, version/digest, health, TLS/auth, persistence, backup/recovery, network, CPU/memory, owned volume and cleanup conventions. Reuse current Compose-first development and separate Kind/Helm verification direction, not superseded Tilt machinery. Do not add Docker orchestration to the Worker. Native tests may use approved existing `tools/verification/resources` or simple Compose command under resource authority; no new general-purpose provisioning abstraction. Default `compose.yaml` unchanged unless a real approved integration needs it. One optional service at a time for bounded resource usage; independently selectable so routine application development does not start four unused brokers. Current projected product activation is Temporal only.

| Role | Initial test cap | Native scaling signal (when real workload active) | Critical resource constraint |
| --- | ---: | --- | --- |
| Temporal | 2 workflow task + 2 activity slots | task queue backlog / age | native Core memory, replay, activity downstream capacity |
| RabbitMQ | prefetch 2 per consumer | ready + unacked and age | handler capacity, original-channel custody |
| BullMQ | concurrency 2 | native waiting/delayed/active states and age | Redis memory/persistence, lock renewal/event loop |
| Kafka | 2 partition handlers | per-group partition lag | partition count, native buffers, max poll interval |
| PG | 1 refresh + 1 dirty bit | none as queue; refresh freshness | dedicated connection and DB pool capacity |

These are deliberately small proof settings, not production throughput or capacity measurements. Measure CPU, RSS, event-loop lag and external-service limits before raising concurrency or sizing replicas. Synchronous CPU work blocks Node I/O and timers; use bounded worker threads/child processes or specialized CPU roles where appropriate, not a custom adaptive concurrency engine. For I/O work fixed native slots plus downstream rate/DB limits. Never start multiple transport consumers inside one process merely to save pods. No KEDA or custom autoscaler implementation authorized. Do not assume one integration test proves operational readiness under load. For each transport require resource saturation, failure and shutdown evidence under stated conservative caps; real workload capacity and deployment acceptance remain separate.

## 10. Native qualification and construction sequence

All five native hosting capabilities are selected in the owner target direction. Every role/transport test exercises the same runtime source that a future product composition would use, with real service, explicit native input, test-owned handler and controlled success/failure, native observed status, restart and cleanup. Ordinary integration tests and a short Worker README explain exact service commands, required credentials, producer fixture command, native results and recovery. No permanent demonstration entrypoint, no runtime toggle or synthetic production registration. Typecheck and ordinary unit tests stay provider-free and service-free; native suites explicitly selected and run only with local resource authority. Use real SDKs and real isolated services, not mock brokers or fake queues as qualification. Keep fixtures outside production build closure, no product DB/Models/Usage access. Fixture effects use isolated deterministic counters/values, not payment/email/external accounts. Compare native broker status and durable fixture evidence; logs alone do not prove exactly-once effect. Target readiness is qualified generic hosting, not proof of an absent business workload, deployed HA, or arbitrary production scale.

Proposed evolution slices, not Changes commissioned today. Projected predecessor is the actual DUR integration; no parallel host construction. Independent optional service work can be commissioned by INFRA/DEV without waiting for DUR host edits, if approved.

| Slice | Outcome and owned source anchors | Entry gate / completion criteria |
| --- | --- | --- |
| WRK-E2-S0 | Refresh integrated DUR Worker and reconcile actual composition/lifecycle; retain sole Story Play registration | DUR source lands; inspect actual diff, tests, native lifecycle and role schema; resolve material overlaps and inherited gates. No duplicate host. |
| WRK-E2-S1 | Reuse actual Temporal hosting, smallest necessary behavior-preserving extraction; ordinary native test of real host lifecycle | Align DUR exact native SDK and config; issue #2745 disposition; native replay/retry/cancel/late startup/drain proof; retain all DUR product tests and custody. No runtime test role. |
| WRK-E2-S2 | Production PG notification hosting function and native integration test | INFRA approved disposable DB; native subscription race, disconnect/loss/reconcile, bounded refresh and drain. No product channel registration. |
| WRK-E2-S3 | Production RabbitMQ hosting function and native integration test | Verified amqplib pin and broker topology, approved optional service; prefetch, ack/redelivery/DLX, recovery and cancel proof. No product handler. |
| WRK-E2-S4 | Production BullMQ hosting function and native integration test | Resolve tarball/tag and advisory discrepancy; isolated queue Redis noeviction; delayed retry, failure/stall/reconnect/drain proof. No default queue role. |
| WRK-E2-S5 | Production Kafka hosting function and native integration test | Resolve Confluent native ABI/install, precise offset range and commit/rebalance semantics; isolated broker; replay/failed-offset/bounded drain proof. No product consumer. |
| WRK-E2-S6 | Consolidated same-code qualification and image/runtime closure | Five reviewed native proofs; verify only registered real role can start and no unselected transport connection, native deps load safely, tests excluded from ordinary image, no default service activation. Real future product integrations still separate. |

Sequence recommendation: integrate DUR first; confirm reuse of Temporal immediately; PG then RabbitMQ then BullMQ then Kafka (native ABI proof can be investigated early). Independent service definition/proof preparation may proceed in parallel under INFRA. No scope removal or substitute demo. Add each actual native hosting module with its real integration test; do not create empty placeholder files or register unused roles. One bounded change per slice and proportionate independent review; actual packets follow ratification and technical discriminators, not vague research delegation. No product workload waits for all unused transport capabilities. No unapproved successor construction.

### Shared negative proof matrix

| Condition | Required evidence |
| --- | --- |
| Unsupported or unregistered workload role, missing/invalid config | Nonzero before network; no raw credentials; no fixture/default fallback |
| Partial startup failure / SIGTERM mid-start | Acquired resources safely released when possible; no readiness; no unsafe late register; force classified |
| Successful startup | Native consumer/worker registration evidence, correct isolated resource; exact production hosting source under test |
| Concurrent workload | Measured bounded peak at native cap; no unbounded application queue; CPU/I/O distinction |
| Handler error | Transport-specific failure state; no generic ack; no skipped failure; deterministic expected outcome |
| Crash after effect before completion | Replay/redelivery/stall/lost-signal behavior explicitly observed, no exactly-once claim |
| Transient service loss | Native reconnect or PG resubscribe/reconcile; old generation cannot exceed cap or ack new channel; readiness reflects loss |
| Graceful stop | No new admitted work after native stop boundary; existing work settles before dependencies close; logs mark clean only with evidence |
| Hung work or native failure | Bounded external termination, nonzero/failure receipt; not clean drain |
| Resource bound / saturation | Native caps hold with backlog and sustained load at agreed budgets; RSS/CPU/event-loop and dependency limits recorded; no claim at arbitrary scale |
| Artifact/config/role isolation | Ordinary production build includes actual selected hosting source, excludes test fixtures and test entrypoints; no unselected transport starts; ordinary stack still default; DUR role regression passes; optional services isolated by credentials/network, not string prefixes |

Use existing build/typecheck/start and ordinary test conventions; propose explicit `test:integration:<transport>` only where existing suite selection cannot express it. Native tests import real production hosting functions or execute a test-owned composition of the actual code. Validate compiled artifact equivalence, dependency/image closure and selected normal entrypoint fail-closed behavior, not a separate Worker build. Record SDK version, lock integrity, broker image/version, OS/Node/libc, fixture inputs, exit, observed counters/history/offsets, cleanup ownership; native tests NOT RUN here. Stop affected construction on missing dependency proof, lost role isolation, native behavior discrepancy, unsafe failed-offset advancement, ambiguity of external effect, overlapping DUR source ownership or proposed universal abstraction. Return exact failure evidence to planner, not a license to redesign.

## 11. Owner direction, conventionality proof and next gates

Owner 2026-12-06: actual product presently selects only Temporal; other transports may be useful later but no product features are selected now. Create optional service Compose/infra capability, design against the incoming DUR Worker rather than present empty skeleton, and make the hosting code itself production-ready and proven. Do not name or separate runtime code by the owner's learning motivation. This resolves the target direction of D02/D03/D05/D07; it does not ratify the precise architecture-law amendment, physical layout, package pins or the broader E2 implementation. The binding prohibition on RabbitMQ, BullMQ, Kafka and PostgreSQL notification adapters remains. WORKER-CRAFT-01 is a later organizational move of the already landed Temporal host; it does not commission those adapters.

Owner also requires independently credible, source-grounded professional convention before freezing the design: how actual Worker apps are laid out, how entrypoints, native construction, config, handlers and tests are written, and why every non-native layer exists. No custom architecture created to please the owner; raise nonconventional choices and reconsider them. The owner permits holding WRK until predecessor designs advance. This is authority to pause dependent design work, not to drop any selected transport, approve new law or commission construction.

**Pre-freeze checkpoint disposition:** source-based professional comparison is complete at the current scoped evidence level (§4). Do not claim a canonical industry folder structure, exact final Offscreen code, independent defense, native qualification of the `apps/worker` process or design freeze. The DUR Story Play Temporal host source is on main; remaining holds are ratification, the four non-Temporal transports (candidate only), W6-07 T06/T07 native qualification, and unratified lifecycle/infrastructure modules. INFRA/DEV service custody and MONO proof/packaging still evolve. Preserve all five capabilities in candidate scope and optional services. No global waiting requirement: bounded upstream compatibility research and counterpart service decisions may advance independently when evidence/authority permit; do not create speculative production source for unselected transports or delegate an unbounded research task.

| Resume condition / evidence | Owner and concrete result |
| --- | --- |
| Integrated native Worker source inspectable on main (`0a50790a5`) | **Met for source layout.** DUR owns native qualification still outstanding (T06/T07). Inspect actual `apps/worker` tree, bundle path contract, codec/credential handling, shutdown/config/health/tests against source refs §4. WORKER-CRAFT-01 applied option B Temporal extraction; no duplicate Temporal host. |
| Optional transport services have an accepted local operating/custody convention | INFRA/DEV own; exact Compose/service versions/auth/persistence/health/caps and proof ownership; retain/retire legacy RabbitMQ paths with named owner and evidence. No implicit normal-stack expansion. |
| Pinned SDK discriminators resolved | Exact installed artifact and compatible target-image/Node ABI, Rabbit native recovery or restart, Kafka native explicit/batch offset semantics including precision/failure/rebalance, BullMQ tag/tarball/advisory, pg LISTEN/reconnect, DUR fatal-poll risk. Native test authority separate. |
| Before architecture freeze | Present actual after-DUR tree and exact representative production module contents/diff, each file's job and actual caller/native API, tests and dependency edges, evidence of why any custom logic is required. Review explicit alternatives (direct composition vs real reuse, native reconnect vs supervised restart, native offset APIs); require source and focused native discrimination where correctness cannot be resolved by inspection. No framework or new package solely for symmetry. Challenge unsupported pieces with owner before changing scope/guarantees. Obtain counterpart and independent design defense, then exact law/architecture ratification. |
| Before construction/acceptance | Separate scoped commission and native integration qualification against actual hosting code with all required negative cases, image/security/runtime closure and stated capacity, not generic example success. Workload-specific effect/authority/production deployment remain separate. |

No new runtime code, binding law, queue change, dependency install, production activation, paid call, provisioning or deployment. Local/installed state unobserved; source comparison is NOT native or independent proof. Archived WRK E1 and TMP retirement remain intact. Central catalog remains central custody. Keep the candidate open and paused at the affected gate; do not falsely mark it frozen or Done.
