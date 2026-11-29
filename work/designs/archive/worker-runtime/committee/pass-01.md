# **Worker Runtime E1 | Independent architecture committee**

# **DEFENDED**

Architecture accepted by independent review, within the selected E1 boundary.

The selected architecture is coherent, appropriately lean, and sufficiently resolved to proceed to owner ratification and implementation planning. I find no material justification for another design iteration or another pre-construction native experiment.

Critical

# **0**

High

# **0**

Medium

# **2**

Low

# **1**

## **1. Review identity**

| Field          | Verified value                      |
| -------------- | ----------------------------------- |
| Repository     | `DenisSkulovic/offscreen-rpg`       |
| Branch         | `main`                              |
| Review date    | 2026-11-28                          |
| Role           | Independent architecture reviewer   |
| Scope          | `work/designs/open/worker-runtime/` |
| Permissions    | Read-only                           |
| Committee pass | 01                                  |
| Verdict        | **DEFENDED**                        |

**Exact reviewed candidate and main HEAD:**

[`b594e5f9028f94f40783b1957b0a982eb388de68`](https://github.com/DenisSkulovic/offscreen-rpg/commit/b594e5f9028f94f40783b1957b0a982eb388de68?utm_source=chatgpt.com)

Verified adjacent integration branches:

| Dependency        | Current branch HEAD                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Durable Execution | [`c991cc74a`](https://github.com/DenisSkulovic/offscreen-rpg/commit/c991cc74a7805f9ada418cdef1bb2da586ef0be7?utm_source=chatgpt.com) |
| Observability E2  | [`8a0ae4c9e`](https://github.com/DenisSkulovic/offscreen-rpg/commit/8a0ae4c9eaf972a74f2a6d08fcc60c36a9c79f35?utm_source=chatgpt.com) |

Both match the dependency revisions identified in the designer's self-defense. Main HEAD was rechecked after source investigation.

The review applies the current `AGENTS.md`, `CHATGPT.md`, independent design committee procedure, progressive-resolution policy, staged verification rules and artifact-quality standard.

The complete five-file [design dossier](https://github.com/DenisSkulovic/offscreen-rpg/tree/b594e5f9028f94f40783b1957b0a982eb388de68/work/designs/open/worker-runtime?utm_source=chatgpt.com) was inspected, including the executable offline specimen and designer self-defense.

## **2. Accepted architecture**

APPLICATION COMPOSITION

New infrastructure services

**0**

New application database connections

**0**

Default Worker replicas when opted in

**1**

The principal architectural merit is that this evolution finally composes the lower-level foundations into an actual application consumer without inventing another foundational framework.

| Responsibility                                | Accepted owner                 |
| --------------------------------------------- | ------------------------------ |
| Durable execution, timers, task dispatch      | Temporal Server                |
| Native Worker and connection custody          | Temporal Runtime               |
| Mission admission, limits and agent loop      | Agent Core                     |
| Application composition and process lifecycle | Agent Worker                   |
| Model Activity registration                   | Native AI SDK plugin           |
| Developer deployment and parking              | Existing dev environment owner |
| Active Pod template                           | Tilt                           |

There is no competing scheduler, second execution ledger, generic Worker manager, application-side job queue or unnecessary dependency-injection framework.

The clean-slate posture is respected. Existing Worker implementation details were not used to determine the new application's architecture.

## **3. Independent assessment**

| Review area                           | Disposition |
| ------------------------------------- | ----------- |
| Application placement and composition | PASS        |
| Native host custody                   | PASS        |
| Agent Core integration                | PASS        |
| Prebuilt Workflow architecture        | PASS        |
| Namespace and queue isolation         | PASS        |
| Lifecycle and shutdown                | PASS        |
| Submission and reconciliation         | PASS        |
| Opt-in deployment and parking         | PASS        |
| Artifact and rollout compatibility    | PASS        |
| Resource architecture                 | PASS        |
| Qualification strategy                | PASS        |

These are architecture dispositions, not implementation or native qualification results.

### **3.1. Application composition and Agent Core**

The proposed private `apps/agent-worker` workspace is an appropriate composition boundary. Keeping the first workload contract app-local avoids premature extraction into another package.

Independent inspection of the actual Agent Core source confirms:

- `missions/validate.ts` validates mission shape, UUIDv4, actual Workflow identity, definition, bounded text and tool admission.
- `runtime/execute.ts` owns the execution coordinator, context assembly, capability selection and typed terminal outcome.
- `loop/generate.ts` already uses the native `TemporalLanguageModel`, a single model Activity attempt, disabled SDK retries and explicit cancellation handling.
- The package exposes a separate Workflow-safe entrypoint.

The application can therefore specialize the existing mission contract to one step, one synthetic model and zero tools without modifying the underlying agent loop.

The explicit refusal of unused plugin capabilities is important. The selected native plugin registers more than the one Activity the workload needs. The dossier correctly treats registered functionality and admitted functionality as different things.

Source: [Agent Core at reviewed main](https://github.com/DenisSkulovic/offscreen-rpg/tree/b594e5f9028f94f40783b1957b0a982eb388de68/packages/ai/agent-core?utm_source=chatgpt.com).

### **3.2. Native Temporal host custody and process lifecycle**

The actual joined `TemporalHost` supports the selected architecture. It owns both native Worker and client connections, serializes Worker generation lifecycle and retains the native connection when safe quiescence cannot be established.

The application needs orchestration of that host, not a replacement for it.

Shutdown budget from the selected design

Graceful drain

15s

SDK forced shutdown

25s

Application deadline

35s

Kubernetes grace

45s

The nested deadline model is reasonable. Installed SDK semantics and actual shutdown behavior must still be verified during construction and qualification.

The additive status projection is also justified. The existing host returns a termination promise rather than exposing a native Worker handle. Copying only the required native status fields preserves custody while supplying the missing observation seam.

Most importantly, the dossier does not mistake Kubernetes readiness for Temporal task admission or successful remote polling.

Source: [`temporal-runtime/src/host.ts` at joined DE revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/c991cc74a7805f9ada418cdef1bb2da586ef0be7/packages/platform/temporal-runtime/src/host.ts?utm_source=chatgpt.com).

### **3.3. Immutable prebuilt Workflow bundles**

The selected mechanism is preferable to runtime source bundling.

**Build time**

Compile application and dependency closure. Invoke the pinned plugin-aware Workflow bundler.

**Immutable artifact**

Bind image identity, compiled closure, SDK/plugin versions and exact bundle hash.

**Serving Worker**

Loads prebuilt code

**History replay**

Same bundle bytes

It removes Webpack execution from the serving process, narrows startup overhead and provides a concrete compatibility identity.

The design additionally prevents automatic hot-sync or rollout of changed Workflow code. This is necessary because ordinary development live-update semantics are inappropriate for an admitted execution closure whose histories must remain replayable.

No generalized Temporal Worker versioning platform is required for this bounded evolution.

### **3.4. Namespace, queue and request identity**

Using the existing owned dev namespace with a distinct task queue is sufficient for the trusted, provider-free E1 workload.

The design correctly distinguishes three different boundaries:

| Boundary                | Guarantee                                              |
| ----------------------- | ------------------------------------------------------ |
| Dev slot namespace      | Environment-specific execution identity                |
| Task queue              | Compatible task routing                                |
| Mission UUID and Run ID | Submission identity and exact execution reconciliation |

Neither a namespace nor a queue is presented as an authentication mechanism.

The selected native duplicate policies, `REJECT_DUPLICATE` and `FAIL`, combined with stable caller-generated identity, avoid the need for a second durable mission database.

### **Submission reconciliation**

**Submit original UUID**

Acknowledged

Observe exact Run ID.

Duplicate

Reconcile original identity and payload.

Unknown

Retain UUID and investigate history.

No automatic replacement UUID. Missing acknowledgement is not execution failure.

The trusted local submission assumption is explicit and sufficiently bounded. No external effects, permissions, financial liabilities or product state are granted through this contract.

### **3.5. Developer deployment and retained ownership**

This is the most consequential integration boundary in E1.

Actual source inspection confirms that the existing environment tooling uses closed role inventories:

- `infra/workloads/render.mjs` recognizes six existing workload roles.
- `dev-lifecycle.mjs::scaleDevSlotWorkloads` refuses unknown workloads.
- `rollbackFailedOwnedStartup` currently derives attempted ownership from the existing fixed inventory.
- `readDevSlotDesiredReplicas` iterates the existing workload names.

Merely adding a seventh Deployment to the renderer would therefore be insufficient and potentially unsafe.

The design recognizes this and requires the selected role to propagate through admission, ownership, rendering, rollback, status and parking.

### **Optional role lifecycle**

**Never opted in**

Original six-role graph

6 + 0

**Opted-in active slot**

Agent Worker added under existing custody

6 + 1

**Parked slot**

Deployment identity retained, replicas zero

0 replicas

**Default reactivation**

Recognize previously owned optional role without activating it

6 + parked

Retaining the optional role and its verified Deployment UID beyond the lifetime of an active session is the correct architectural decision.

The dossier also preserves the existing sole active template writer, refuses foreign resources and does not introduce a second reconciler.

Exact schema evolution, complete caller migration, UID capture and mutation fencing belong to implementation planning. The architecture already determines the necessary behavior; the executor need not invent a different ownership model.

Sources: [developer lifecycle implementation](https://github.com/DenisSkulovic/offscreen-rpg/blob/b594e5f9028f94f40783b1957b0a982eb388de68/tools/dev-environments/src/application/dev-lifecycle.mjs?utm_source=chatgpt.com) and [developer environment technical contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/b594e5f9028f94f40783b1957b0a982eb388de68/docs/technical/platform/developer-environments.md?utm_source=chatgpt.com).

### **3.6. Rollout compatibility**

The selected restricted rollout model is sufficient:

Freeze trusted submissions → reconcile known and ambiguous starts → all relevant runs settled? If no or unknown, refuse replacement. If yes, establish replay compatibility. If incompatible, refuse replacement. If compatible, stop old pollers under custody and admit the immutable new generation.

The protection does not rely exclusively on eventually consistent visibility. Known Run IDs, submission receipts and unresolved identities also participate in the absence proof.

For this trusted, bounded environment, that is adequate without a permanent deployment admission service or generalized execution-version routing platform.

Unknown submissions and missing evidence must continue to block incompatible replacement. They must not be interpreted as empty queues.

## **4. Resource architecture and economics**

The revised resource envelope is appropriate for qualification on a shared 20 GiB WSL host.

### **Per-pod memory envelope**

Earlier design candidate

1024 / 2048 MiB

Selected first candidate

256 / 512 MiB

Conditional fallback

384 / 768 MiB

Request

Additional limit headroom

Reduction from earlier candidate

# **75%**

Two replicas, combined limit

# **1 GiB**

Selected configuration targets, not measured consumption.

| Runtime setting     | Selected target |
| ------------------- | --------------- |
| Workflow Task slots | 2               |
| Activity Task slots | 2               |
| Workflow threads    | 1               |
| Cached Workflows    | 4               |
| V8 context reuse    | Enabled         |
| CPU request         | 100m            |
| CPU limit           | 500m            |
| Runtime watchers    | 0               |
| Sidecars            | 0               |

The resource strategy attacks actual sources of overhead: process multiplicity, runtime bundling, isolate concurrency, Workflow cache size and unnecessary clients.

It does not attempt to manufacture low consumption through an arbitrary Node heap limit, which would fail to account for native Rust Core allocations, buffers and isolate overhead.

### **Qualification thresholds**

First candidateFallback

Idle working-set p95 ceiling

# **256 MiB**

Observed peak ceiling

# **435 MiB**

0

512 MiB hard limit

Reserved peak safety margin

**15%**

Permitted OOM kills and restarts

**0**

The selected workload of cold starts, idle observation, 30 sequential missions, a five-mission burst and post-load observation is proportionate. Container-level peak and OOM evidence is materially better than relying on `kubectl top` samples.

I support the first envelope as a **qualification target**, not as an established feasibility result. The bounded fallback and mandatory refusal on inadequate host capacity make this an acceptable architectural decision.

## **5. Experimental evidence assessment**

## **Offline installed-pin specimen: PASS**

Generated bundle

# **8.11 MiB**

Successful executions

# **2**

Webpack compilation

# **0.99–1.08s**

Plugin bundler hook calls

# **1 per run**

Installed dependency pins

| Dependency                | Version |
| ------------------------- | ------- |
| Temporal Worker           | 1.24.0  |
| Temporal Workflow         | 1.24.0  |
| Temporal Vercel AI plugin | 2.0.0   |
| AI SDK                    | 7.0.183 |
| AI SDK Provider           | 4.0.39  |

I inspected the actual `probe-prebuilt-bundle.mjs` source, not merely the reported outcome.

The specimen verifies installed versions, invokes the real bundler, counts the plugin hook, writes and hashes the generated bundle, checks the prebuilt Worker and replay option shapes and verifies the native model Activity registration without executing a model effect.

The two reported runs generated the same SHA-256:

`f8d1bf6e1429c041e49295d9b4becc90963a777089ae85f2774afb96fa02912c`

The three observed Activity registrations are:

`invokeEmbeddingModel`, `invokeModel`, `invokeModelStreaming`.

### **Evidence boundary**

| Claim                                          | Evidence standing |
| ---------------------------------------------- | ----------------- |
| Installed plugin bundler hook operates         | PASS              |
| Prebuilt configuration preserved               | PASS              |
| Identical bytes in two reported runs           | PASS              |
| Exact application bundle builds                | NOT RUN           |
| Native application Worker starts               | NOT RUN           |
| Model Activity dispatches from prebuilt bundle | NOT RUN           |
| Application history replays successfully       | NOT RUN           |
| Selected memory envelope passes                | NOT RUN           |
| Owned two-replica qualification passes         | NOT RUN           |

The receipt is operator-supplied evidence, not an experiment independently executed by this committee. Its terminal output also lacks an exact source HEAD, a limitation already disclosed by the designer.

Nevertheless, the inspected specimen and reported results provide sufficient evidence for the architectural choice. Native application construction is now the economical next experiment.

Requiring a disposable native application deployment before permitting construction of the actual native application would duplicate the most useful upcoming engineering work.

Source: [offline specimen](https://github.com/DenisSkulovic/offscreen-rpg/blob/b594e5f9028f94f40783b1957b0a982eb388de68/work/designs/open/worker-runtime/probe-prebuilt-bundle.mjs?utm_source=chatgpt.com).

## **6. Committee findings**

### **WR-E1-AR-M01: Clarify the already-admitted startup race**

Medium · Nonblocking

**Affected scope:** `COMPOSITION.md` §3 and `DEFENSE.md`.

The actual host's `startWorker()` implementation awaits native Worker creation and then invokes `worker.run()` internally. The application does not have a cancellation point between those two operations.

Consequently, SIGTERM during an already-admitted `startWorker()` call may be followed by a brief period of native Worker execution before the application receives the settled handoff and closes the host.

The normative composition contract correctly prohibits starting a *new generation* after shutdown intent. The abbreviated self-defense wording could, however, be read as promising that an already-admitted native generation cannot start polling after shutdown intent.

**Disposition:** preserve the distinction between refusing new generation admission and settling an already-admitted startup. Readiness must remain false throughout shutdown, and the pending generation must be brought under exactly one cleanup path.

This does not require cancellation support inside the generic Temporal host for the provider-free E1 workload.

**Durable destination:** application lifecycle contract and `apps/agent-worker/README.md`. Cover the delayed native creation case in the already-required lifecycle fixtures.

### **WR-E1-AR-M02: Make exact-Run lookup validation uniform**

Medium · Nonblocking

**Affected scope:** `COMPOSITION.md` §2.

The ambiguous-start reconciliation path explicitly validates Workflow type, queue and canonical mission payload. The separate exact-Run lookup description mentions identity, type and namespace without repeating the queue restriction.

The common admitted-profile contract already determines the correct scope, and the trusted local environment excludes hostile tenant isolation. No separate architectural decision is necessary.

**Disposition:** use uniform execution identity verification for both retrieval paths, including the selected queue. When reconciling a submitted request, also require the original canonical payload to match.

**Durable destination:** application client contract and focused client admission/reconciliation tests.

### **WR-E1-AR-L01: Consolidate provisional and resolved language**

Low · Nonblocking

**Affected scope:** `README.md`.

The entrypoint retains some initial investigation language describing decisions still to be settled even though `COMPOSITION.md` and `DEPLOYMENT.md` now contain the selected decisions.

The detailed documents and final evidence sections establish a sufficiently clear operative contract. This is not a contradictory architecture.

**Disposition:** during normal canonical promotion, distinguish settled architectural choices from remaining construction details and qualification obligations. No separate corrective Change or re-review.

**Durable destination:** promoted Worker Runtime technical owner and application README.

## **7. Preserved boundaries and remaining obligations**

The committee explicitly accepts the following exclusions:

| Excluded capability                  | Reactivation trigger                                             |
| ------------------------------------ | ---------------------------------------------------------------- |
| Real provider activation             | Explicit provider admission and financial-effect custody         |
| NestJS and Next.js playground        | Accepted application execution foundation                        |
| Conversation persistence             | Selected context and durable conversation ownership              |
| Autoscaling and separate pools       | Demonstrated capacity or isolation requirement                   |
| Production Worker versioning         | Requirement for overlapping incompatible generations             |
| Application OTLP enrollment          | Accepted producer and multiwriter identity contract              |
| Lean role-only developer environment | Existing full-slot dependencies become a demonstrated bottleneck |

These exclusions are not deficiencies in E1.

In particular, the current observability contract admits only specific producer names and restricts metric writer identity. The proposed local structured evidence respects that existing contract instead of silently impersonating an enrolled producer.

The designer/planner must transfer these limitations and the remaining proof obligations to the applicable permanent technical owners during promotion and closure. No separate Design is required for each residual item.

## **8. Progression and qualification gates**

1. **Architecture review**

   Complete · DEFENDED
2. **Owner ratification and canonical promotion**

   Persist this SHA-bound verdict and obtain explicit owner acceptance.
3. **Construction planning**

   Reconcile actual integrated source and prepare bounded Changes.
4. **Application construction**

   Composition, host observation, immutable artifact, client and optional-role lifecycle.
5. **Offline integration**

   Installed compilation, refusal paths, lifecycle fixtures, image closure and rendering preservation.
6. **Native joint qualification**

   Owned execution, replay, shutdown, resource measurements, replica compatibility and cleanup.
7. **E1 acceptance and integration**

   Only after required qualification and evidence reconciliation.

Durable Execution's joined source is available and compatible with the selected architecture. Its accepted main integration and relevant generic native evidence remain prerequisites to dependent dispatch and qualification.

Observability E2 source reconciliation remains an integration prerequisite where affected. Neither dependency is an unresolved architectural blocker.

The exact application integration must not inherit qualification-fixture assumptions as production contracts. Likewise, historical Agent Core native specimens must not be confused with completed qualification of every maintained lower-layer suite.

## **9. Final committee verdict**

# **DEFENDED**

**Worker Runtime E1**

Candidate: `b594e5f9028f94f40783b1957b0a982eb388de68`

Blocking architectural findings

**None**

Further pre-construction experiments required

**None**

Eligible for owner ratification

Yes

Native application qualification

**Outstanding**

The independent committee finds the selected E1 architecture sufficiently coherent, safe, economical and source-grounded. There are no unresolved Critical or High findings.

WR-E1-AR-M01, M02 and L01 are nonblocking dispositions. They do not require corrective design work or another committee pass.

**Recommendation: freeze the architecture and proceed to the implementation cycle.** The next valuable evidence should come from the actual application, not further refinement of the dossier.

### **Review delivery status**

| Operation                 | Status            |
| ------------------------- | ----------------- |
| Independent analysis      | Complete          |
| SHA-bound verdict         | Delivered         |
| Repository persistence    | Pending custodian |
| Owner ratification        | Pending           |
| Implementation commission | Not granted       |
| Repository mutations      | None              |
| Live operations           | None              |

Intended repository receipt:

`work/designs/open/worker-runtime/committee/pass-01.md`

The complete verdict above is delivered for custodian persistence. It must remain bound to the reviewed candidate, not silently reassigned to a later modified dossier. Installed runtime behavior and resource feasibility remain unverified until the assigned construction and native qualification obligations are satisfied.
