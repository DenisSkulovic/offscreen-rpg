# Wave IV | Independent portfolio committee, review 01

**Overall:** the converged Wave IV portfolio is a **conventional, coherent and evolution-friendly agent foundation**. The in-process milestone (E1-A) and the portfolio architecture are **DEFENDED**: native AI SDK single-step generation inside an explicit loop, a host-neutral Workflow-safe turn core, explicit Workflow orchestration over ordinary Activities (option 4), five-class tool outcomes, structured terminal output, manifest/bindings composition and bytes-based skills. **Two new High findings block only the durable specimen (E1-B):** the durable owner is bound to an execution-chain identity that the Activity boundary cannot see and that Temporal carries into reset and continue-as-new runs (**WIV-H01**), and gates D3/D5/D7 do not yet fix where fixture state lives, so they could pass without proving recovery (**WIV-H02**). Both corrections are small and narrow the design. No Critical finding. E1-B remains evidence-gated on a host-binary provisioning route and the new dev importer. Eight Medium and five Low findings are deferred with owners.

## 1. Identity, revisions and evidence limits

| Item | Value |
| --- | --- |
| Repository / branch | `DenisSkulovic/offscreen-rpg`, `main`. Local `main` = `origin/main` = `e53f39a9390bcfc8f102a000ad54cff2706a541f` (fetched 2026-12-04). Primary checkout clean. |
| Frozen candidate | `94dd32a2a883dfda0a91f658d1cda76fb66f47c6`. The only later commit, `e53f39a93`, adds one Wave III session entry and touches no reviewed path. |
| Reviewed blobs at candidate | [Convergence record](portfolio-convergence.md) `ce3074174775`; TOOL E1 `6d58b57864f8`; CTX E1 `3c16988ea777`; SKL E1 `84ff0e6f6ca4`; CAP E1 `d2d14e1933c7`; AGT E1 `2ce72ddd5484`; LLM-D01 E1 `97e34323ac66` (predecessor, unchanged); twelve backlog READMEs under `work/designs/backlog/` (e.g. `durable-agent-execution` `90e6d5a4becf`). |
| Worktree custody | No worktree or branch holds Wave IV or `agent-*` work. No `change/llm-d01-*` branch exists. `packages/ai/models/src/execution/` contains only `model-result.ts`, so LLM-D01-01 has not landed. |
| Predecessor contracts read | LLM-D01 E1 §4 identities and LLM-IR-H01 custody, §10 durable workload; USG E1 execution binding and dispositions (`work/designs/open/usage/E1-DRAFT.md` line 162 and following); DEV-D01-07 CHANGE and DEV pass 01; canonical rule set listed below. |
| Installed interfaces inspected | `@temporalio/activity@1.24.0` `Info` (`lib/index.d.ts` 135–190); `@temporalio/workflow@1.24.0` `WorkflowInfo` (`lib/interfaces.d.ts` 85–131); `@temporalio/client`/`proto` 1.24.0 (`firstRunId` only in `WorkflowExecutionInfo`); `@temporalio/worker@1.24.0` replay, sticky and cache options and the sandbox globals (`lib/workflow/vm-shared.js` 90); `@temporalio/testing@1.24.0` `EphemeralServerExecutable` (`lib/ephemeral-server.d.ts` 83–104); `@temporalio/common@1.24.0` ID reuse/conflict policies; `@temporalio/vercel-ai-sdk@2.0.0` `src/provider.ts` 125–160 and `src/activities.ts` 300–345; `ai@7.0.183` exports, `toolSearch` (`dist/index-D1zb0Eh5.d.ts` 11571–11605; `dist/default-stop-condition-CKhd4H3S.js` 2416–2456); `@ai-sdk/provider-utils` `deferLoading` and `error-json`/`error-text` tool outputs. |
| Rules applied | Current `AGENTS.md`, `CLAUDE.md`, [architecture boundaries](../../../../../../.agents/rules/architecture-boundaries.md), [review policy](../../../../../../.agents/rules/review-policy.md), [target-driven renewal](../../../../../../.agents/rules/design.md) (design for change, committee protocol), [owner decision briefing](../../../../../../.agents/references/decision-briefing.md). |
| Role and independence | Independent portfolio reviewer, Claude Code (Opus 5.5), fresh context. Not an author of any candidate. No candidate, dossier, backlog item or prior receipt was edited. |
| Evidence limits | Source and installed-interface inspection only. No build, typecheck, bundling, test, Temporal server, install, provider call or credential. Every runtime claim below is labeled as inspection, not PASS. |

## 2. Portfolio architecture assessment

### 2.1 Independent professional baseline

A competent team building a bounded tool-using agent on the selected stack (`ai@7.0.183`, Temporal TypeScript 1.24, Zod 4) would normally do the following:

1. **Use the SDK's agent loop when the SDK may own the loop.** When each model step must pass through the team's own policy and spend gate, and all proposed effects must be admitted before any runs, use a **manual loop**: one `generateText` step with schema-only tools, then the application executes tools and appends native `tool-result` messages. The AI SDK documents this manual pattern. Its native `ToolLoopAgent` delegates to `generateText`, which executes valid calls before step-end callbacks run.
2. **For durable agents on Temporal, run the loop in the Workflow, with each LLM call and each tool call as an ordinary Activity.** This is Temporal's standard orchestration pattern, and Temporal's own AI agent samples use this shape (not verified against a pinned sample revision here). The plugin is a convenience for the case where the SDK owns the loop and the provider call needs no application custody.
3. **Keep model-visible tool definitions separate from trusted execution.** Return recoverable tool errors to the model as native error results. Stop on authorization loss or on an uncertain effect.
4. **Treat skills as files** (the Agent Skills format) with content-addressed identity, loaded progressively.
5. **Compose capabilities with ordinary typed code**, not a registry. Expose a per-step tool subset through native `activeTools` or a filtered `ToolSet`.

**Verdict on the whole:** the converged candidate matches this baseline. Its custom parts are small, and each has a present reason that native behavior cannot meet:

| Custom mechanism | Present requirement native behavior cannot meet | Deletion test |
| --- | --- | --- |
| Explicit loop (~150 lines) | Each step must enter the LLM-D01 logical policy and the Usage fences. The whole batch must be admitted before any effect. The same code must run as a Workflow. Verified: `generateText` executes valid local calls before step-end handling. | Deleting it returns effects to SDK auto-execution and the per-step spend gate to `doGenerate`. This is the C01 bypass Wave III forbids. |
| Host-neutral ports (`generateStep`, `invokeTool`, `now`) | Two real hosts in E1: in-process (E1-A) and Workflow (E1-B). | These are function parameters, not a framework. Without them the durable host would become a second engine. |
| Explicit Activities instead of the plugin model Activity | The plugin Activity input is `{modelId, options}` on a Worker-level `ProviderV4` (`provider.ts` 132–143, `activities.ts` 316–330). It carries no operation or logical-attempt identity. The LLM validation lane runs at the `generateText` level, so it would have to be split into the Workflow sandbox. | Required. LLM-D01 §10 already chose an "ordinary Activity with native `generateText`" when the plugin cannot carry trusted identity. |
| Five tool outcome classes | Errors the model can correct (stale revision, validation, `not-available`) must not end the turn. Denied and unknown outcomes must stay sticky. | Without the class, any domain refusal ends the turn, which is premature simplification. |
| `AgentManifest` / bindings split | Workflow history may carry only data. Closures must be rebuilt per Activity. | Required by option 4. |
| Strict skill profile and SHA-256 digest | The portable format defines no identity, and durable activation needs an exact artifact. | Kept small: `yaml` (already locked) and `node:crypto`. |
| Closed-enum group selector | E1 fixture discovery under the explicit loop. | Justified for E1. However, the native `toolSearch` mechanism exists (see WIV-M03). |

The candidate also avoids premature simplification: serial effects, one logical attempt per step, 4 steps and 1/4/8 KiB bounds are correctly reclassified as fixture limits rather than architectural rules.

**Affirmed on specific questions in record §9:**

- **(a) Option 4 versus option 3.** Option 4 is correct. A plugin-compatible `ProviderV4` could read Activity `Info` for executor identity. However, it would still receive no step or logical-attempt identity except through `providerOptions` or headers, which reach the wire. It would also force the LLM proposal lane (finish/proposal validation, structured parsing) to run inside the Workflow. Option 2 is correctly kept as a permitted durable trigger for short tasks.
- **(c) Recoverable outcomes.** No unauthorized existence leak, because `not-available` covers both absent and undisclosable objects and task-level authority loss is `denied`. The retry storm is bounded by the shared attempt count, with no runtime retry.
- **(d) Structured terminal output** through a reserved tool-free final step uses LLM-D01's existing structured mode. This is sound and costs at most one extra request.
- **(e) Workflow safety.** The `./turn` closure is achievable: type-only `ai` imports are erased, `TextEncoder` is provided in the Workflow sandbox (`vm-shared.js` 90), and D1 bundling is the right discriminator. See WIV-M02 for the export-surface gap.

### 2.2 Durable execution against installed interfaces

| Concern | Finding |
| --- | --- |
| Activity-side identity | Activity `Info.workflowExecution` is `{workflowId, runId}`, optional, together with `workflowNamespace`, `activityId` and `attempt`. **There is no `firstExecutionRunId` in Activity `Info`.** That field exists only in Workflow `WorkflowInfo` (line 122) and, server-side, as `WorkflowExecutionInfo.firstRunId`, which needs a `describe` round-trip. → **WIV-H01** |
| Chain semantics | `WorkflowInfo` documents that a reset changes the Run ID but keeps the chain. The first run ID is shared across continue-as-new. A chain-bound owner therefore **automatically** passes ownership to reset and continue-as-new runs. This contradicts USG E1 ("for future durable path namespace/Workflow/Run/Activity/attempt identity; **no automatic replacement-run permission**") and record §2.4 itself ("Reset/terminate-and-restart is protected recovery, outside E1"). → **WIV-H01** |
| Exact-Run ownership | Exact `(workflowNamespace, workflowId, runId)` is attested by the server in every Activity task. It matches USG's binding, refuses reset and replacement runs by construction, and is sufficient for E1-B. Each E1-B turn fits in one run at about 170 KiB of history, so it never needs continue-as-new. |
| LLM-IR-H01 relation | LLM-IR-H01 governs *direct* custody: lexical owner context, and no readback-based custody. LLM-D01 §10 anticipates an "authoritative execution binding/fence" for durable work. A Usage-recorded executor binding checked against a server-attested Run identity is that fence. It is not a persisted token or lease, so it is consistent **if** the binding is the exact Run. |
| Logical vs physical attempts | Consistent with LLM-D01's `physicalDispatchKey = (operationId, logicalAttemptId, physicalOrdinal)` and USG's 1:1 mapping. With `maximumAttempts: 1`, Temporal never redelivers. A timed-out but still-running attempt shares the same Run, so the executor fence does not stop it. That case is stopped by USG state transitions: `definitelyUnsent` requires "sender fenced and final zero recorded", and a committed attempt never re-mints a permit. Readback must therefore be USG's fencing readback (WIV-L05). |
| Recovery cannot recreate ownership, allowances or dispatch authority | Holds after WIV-H01: a replacement Run fails the fence, counters and deadline are Workflow state, and permits are minted and consumed inside one Activity execution. **Under the chain binding as written it does not hold**, because reset passes ownership automatically. |
| Duplicate start | `WorkflowIdReusePolicy`/`WorkflowIdConflictPolicy` exist as cited. Permanent dedupe correctly stays with Usage `(taskNamespace, taskId, admissionDigest)`. |
| Open/close ambiguity | Close inside `CancellationScope.nonCancellable` is correct. Open as written ("existing → observation-only") makes Worker loss during open strand the operation (WIV-M05). This is fail-closed, so not a safety defect. |
| Retry defaults | `maximumAttempts` defaults to `Infinity` (`retry-policy.d.ts`). Explicit `1` on model and mutating Activities is required and selected. |
| Replay | `Worker.runReplayHistory(options, history)` exists. Combined with `fetchHistory()`, D4 is feasible offline. |
| Server provisioning | `EphemeralServerExecutable` is `cached-download` (default, downloads) or `existing-path`. DEV-D01-07 pins **container image** `temporalio/temporal:1.10.1@sha256:b228…`, which cannot run inside the `unshare --net` test namespace. The specimen needs a checksum-verified **host binary** passed as `existing-path`. Evidence gate EG-2 and WIV-M07. |
| Dependency changes | `@temporalio/testing` is absent from `pnpm-lock.yaml` (0 hits); `@temporalio/worker@1.24.0` is present only transitively. The specimen's Workflow, Activities and test also import `@temporalio/workflow`, `@temporalio/activity` and `@temporalio/client` directly, which strict pnpm requires to be declared (WIV-M02). |
| Synthetic vs real Usage | E1-A and E1-B use contract-faithful test Usage. D7 proves that the specimen *presents* Activity-derived identity to a fence. It is **not** evidence of the real USG executor-binding fence, which stays with the USG successor under C01/H02 through `durable-agent-execution`. The record states this correctly. |

### 2.3 Design for change, independently derived

| Next development | Lands as | Stable | Replacement risk |
| --- | --- | --- | --- |
| Streaming text and progress | Optional event sink beside `generateStep`. Durable host publishes through the installed native `@temporalio/workflow-streams@1.24.0` side channel; in-process host publishes through a callback. | Complete-step admission, outcomes | None |
| Parallel independent tools | Raise `maxConcurrentEffects`; `Promise.all` over Activities is deterministic. | Ordinal-keyed outcomes, upfront reservation | None |
| Durable conversations | Consumer-owned thread store holding plain-JSON completed turns | CTX format, window rules | None |
| Compaction | An admitted summarization logical attempt through the same LLM lane and envelope | Pair integrity | None |
| Stored skills | New artifact source behind `SkillRef {name, digest}` | Parser, digest | None |
| Delegation | Child turn invoked as a tool (in-process) or as a child Workflow, with allocation carved from parent counters | Turn core reused | Extends reservation and needs a USG sub-allocation; not a replacement |
| Approval continuation | Durable: Signal/Update between admission and invoke. In-process: terminal `awaiting-approval` plus continuation task. Native AI SDK `toolApproval` parts fit CTX messages. | TOOL classes, effect identity | Adds an outcome state |
| Large catalogs | Exposure selection backed by search | Manifest, admission, staging | None. Should start from native `toolSearch`/`deferLoading` (WIV-M03). |
| MCP | Named adapter producing pinned, versioned trusted bindings | Admission, outcome classes | None. The plugin's `TemporalMCPClient` is correctly rejected as an authority map. |
| Code Mode | Isolated executor; inner calls go through `invokeTool` against a carved sub-allowance | Domain authority | Nested admission path. Native `experimental_toolCallers` is the first candidate. |
| Long-running durable task, continue-as-new, reset | Usage-owned explicit executor transfer between Runs | Turn core, ports | **Present boundary needs correction now (WIV-H01).** Otherwise the first long task inherits an unsafe owner rule. |

Only one present boundary would force replacement rather than extension: the chain-owner rule. The export-surface plan (WIV-M02) would force a re-cut of the package surface at construction, but it does not affect the architecture.

## 3. Per-Design dispositions

| Design | Disposition | Affirmative basis | Open items |
| --- | --- | --- | --- |
| **AGT-D01** (turn core, hosts, durable architecture) | **DEFENDED** for the in-process turn core, explicit loop, structured terminal output and option-4 durable architecture. **REVISE AND RE-DEFEND (focused)** for the durable owner binding and E1-B gates only. | Manual loop matches documented SDK practice and is needed for LLM/Usage custody. Option 4 is the Temporal mainstream pattern. Plugin rejection was verified against installed source. | WIV-H01, WIV-H02, WIV-M01, WIV-M05 |
| **TOOL-D01** | **DEFENDED** | Schema-only map and trusted binding; three identities; five classes with owner-proved no-effect recoverables | WIV-M04 |
| **CTX-D01** | **DEFENDED** | Native `ModelMessage` and native `error-json`/`error-text` outputs verified installed; pure Workflow-safe assembly; complete-group pairing | None blocking |
| **SKL-D01** | **DEFENDED** | Open format; parsing from bytes; digest identity; Node-only parser outside `./turn` | None blocking |
| **CAP-D01** | **DEFENDED** | Ordinary typed composition; manifest/bindings split required by option 4; narrowing only | WIV-M03, WIV-M06 |
| **Portfolio** | **E1-A and architecture: DEFENDED. E1-B: REVISE AND RE-DEFEND (focused), then EVIDENCE-GATED for readiness.** | | |

## 4. Findings

### Blocking (High), scope E1-B and the durable owner contract only

**WIV-H01 | Durable owner bound to an execution chain that the Activity cannot verify and that Temporal passes to replacement runs.**

- **Evidence.** Record §2.4 *Owner lifetime* and `durable-agent-execution` *Inherited constraints* both bind the owner to `(namespace, workflowId, firstExecutionRunId)`, "verified per Activity" from `Context.current().info.workflowExecution`. Installed Activity `Info` (`@temporalio/activity` `lib/index.d.ts` 169) carries only `{workflowId, runId}`. `firstExecutionRunId` exists only in `WorkflowInfo`, and the reset and continue-as-new successors share it (`@temporalio/workflow` `lib/interfaces.d.ts` 119–131). USG E1 forbids automatic replacement-run permission. Record §2.4 itself places reset outside E1 as protected recovery.
- **Consequence.** As written, the fence can be implemented only by (a) trusting a chain ID passed in Activity input, which another Workflow in the namespace can forge, or (b) an extra `describe` call from inside every Activity. Either way, an operator reset or continue-as-new run silently inherits task ownership and financial dispatch authority. That violates the user's requirement that recovery cannot recreate ownership. It also forces the implementer to invent the verification mechanism.
- **Correction (narrows the design).**
  1. Bind the durable executor to the exact Run `(workflowNamespace, workflowId, runId)` read from Activity `Info`, and refuse when `workflowExecution` or `workflowNamespace` is absent.
  2. E1-B Workflows never continue-as-new. If history grows unexpectedly, the core returns a limit outcome instead.
  3. Move continue-as-new and reset handoff to `durable-agent-execution` as an explicit Usage-owned executor transfer.
  4. Extend D7 with a second negative: a different Run of the same Workflow ID (a new execution after termination) is refused.
- **Closure criterion.** Record §2.4 owner row, AGT amendment §8 and the `durable-agent-execution` inherited constraint state exact-Run binding and the continue-as-new exclusion. D7 lists both negatives.

**WIV-H02 | E1-B recovery gates are not yet discriminating.**

- **Evidence.** D3 requires a "fresh Worker B (new process)" and "fixture counters show each completed model/tool operation executed exactly once". D5 requires killing the Worker process "after the fixture commit". The specimen constraints (record §5) do not say where the scripted model, fixture Usage, fixture tool store and counters live, how the crash point is controlled, or what the captured history must show.
- **Consequence.** If the natural default is used (fixtures injected into the Worker process), the gates cannot be trusted:
  - Worker B either cannot see A's opened operation, so D3 fails spuriously, or is given a lenient fixture that treats an unknown operation as owned, so D3 and D7 pass without proving custody.
  - D5's commit disappears with the killed process.
  - Graceful shutdown with sticky caching can mask replay.

  E1-B's only purpose is this proof, so a non-discriminating PASS would misstate durability.
- **Correction.**
  1. Host all fixture authority (Usage fixture, tool record store, scripted-model step counter, operation counters) **outside Worker processes**, either in the test parent over loopback inside the same network namespace or in a file-backed store. It must survive `SIGKILL`.
  2. Run Workers A and B as child processes with distinct `identity`.
  3. Control crash points with fixture barriers: hold step-2 generation until A is stopped (D3), and hold the write acknowledgement until after the durable commit, then `SIGKILL` A (D5). Configure A so that replay on B is unavoidable, for example with a short `stickyQueueScheduleToStartTimeout` or `maxCachedWorkflows: 0`.
  4. Assert on `fetchHistory()`:
     - D3: exactly one `ActivityTaskScheduled` per completed operation, and `WorkflowTaskStarted` identity switching from A to B.
     - D5: `ActivityTaskTimedOut` for attempt 1, no second attempt, and a scheduled readback Activity.
     - D4: replay uses these captured histories.
- **Closure criterion.** These four points appear in record §5 E1-B specimen constraints. Exact files and commands are planner work.

### Evidence gates (not findings): E1-B readiness

- **EG-1.** LLM-D01-01 is commissioned and landed. The Wave IV proposal lane extends `execute-generation.ts`, which does not exist yet. This also gates E1-A step 1.
- **EG-2.** A pinned, checksum-verified Temporal CLI **host binary** route is settled, provisioned outside the test run and supplied as `existing-path`. No `cached-download` at test time.
- **EG-3.** The dev importer and module-graph check for `@temporalio/testing`/`worker`/`workflow`/`activity`/`client` 1.24.0 are run by the lockfile custodian.

### Deferred (Medium / Low), with durable owners

| ID | Severity | Finding and evidence | Owner / destination |
| --- | --- | --- | --- |
| **WIV-M01** | Medium | AGT §6 step 6 (line 179), the §6a sentence "No general recoverable model-visible errors in E1" (line 201) and the §6a specimen (`if (result.kind !== 'projected-success') return stopFrom(result)`, line 223) still require stop-on-any-non-success. The AGT amendment names §6a for *limits* only, while the TOOL and CTX amendments explicitly select `recoverable`. Record §3.2 is unambiguous, so this is bounded. | Central custodian at canonical promotion into `docs/technical/platform/agent-core.md`: state the five-class turn handling once. |
| **WIV-M02** | Medium | `./turn` cannot be both Workflow-safe (record §3.3) and the single cross-package surface for the Node-side `assembleAgent`, `resolveBindings`, `prepareSkillBundle` and tool binding used by the Models joint test and the E1-B Activities (AGT §9b). The root export is protected until H01. The source shape also omits E1-B Activity placement, the tool readback Activity and direct dev dependencies on `@temporalio/workflow`, `activity` and `client`. | Wave IV packet planner at readiness: two curated subpaths (Workflow-safe `./turn` plus one Node-side subpath); test-only Activities file; complete dev-importer delta. |
| **WIV-M03** | Medium | `ai@7.0.183` ships native, provider-neutral `toolSearch` with `deferLoading` (next-step exposure), `toolApproval` and `experimental_toolCallers`. The record's discovery row (§3.5, "no portable native equivalent without provider lock-in") and CAP §2/§4 do not consider them. The E1 selector stays justified because native `toolSearch` must be bound by an SDK-owned multi-step generation (`execute` throws otherwise, `default-stop-condition-*.js` 2450–2452). | CAP canonical promotion (correct the evidence row). Backlogs `agent-tool-discovery`, `agent-approval-continuation` and `agent-code-mode` should start from these native mechanisms. |
| **WIV-M04** | Medium | E1-A case (1), stale revision → recoverable → re-read → edit once, depends on the single write slot binding its facts only on an applied or unknown effect. TOOL line 73 ("Same slot + identical facts … different facts … refuses") leaves open whether a recoverable stale refusal binds the slot. If it does, the second edit is a `duplicate-conflict`. | TOOL at packet readiness: a positively no-effect refusal does not bind slot facts. |
| **WIV-M05** | Medium | Durable open: "existing → observation-only" (record §2.3) means a Worker lost after Usage commits the open strands the operation. Under exact-Run binding, a same-Run re-open that returns the same owner is safe, because the identity is server-attested. A different Run gets observation only. | `durable-agent-execution` / USG successor. E1-B may stay fail-closed. |
| **WIV-M06** | Medium | The durable host carries `AgentManifest` as Workflow input, which any namespace client can write. `resolveBindings(manifest, scope)` must verify that the manifest is the admitted composition, for example by a digest bound at domain admission, rather than trusting it. Per-effect domain authorization still bounds effects. | `durable-agent-execution`, before any non-test namespace. Not material for E1-B. |
| **WIV-M07** | Medium | Record §3.1 says "align with DEV-D01-07's Temporal CLI v1.10.1 pin". DEV-D01-07 pins a container image; the specimen needs a host binary inside `unshare --net`. Version alignment is fine; reusing the artifact is not possible. | Central Wave IV Change and DEV owner (EG-2). |
| **WIV-M08** | Medium | Seam vocabulary: `ToolOutcome` has no `cancelled` kind, and the ports carry no cancellation contract, although D6 expects outcome `cancelled`. Activity `Info.workflowExecution` is optional. | Packet readiness, AGT/TOOL seam types. |
| **WIV-L01** | Low | The record's inputs describe LLM-D01 as "DEFENDED, ratification pending". Per the LLM E1 header and LLM-D01-01, complete generation is owner-ratified at `e2c486663` (pass 05); streaming awaits its focused correction review. | Central custodian at promotion. |
| **WIV-L02** | Low | Future placement "promote specimen Workflow host to `src/durable/`" (record §4) differs from the architecture vocabulary `src/workflows/` (`./workflows`) and `src/activities/` (`./activities`). | `durable-agent-execution`. |
| **WIV-L03** | Low | Option-3 comparison lists "full prompt per step in history" as a cost, but option 4's `StepRequest` also carries messages every step. This does not change the selection. | Record at promotion. |
| **WIV-L04** | Low | No backlog owner for (a) combined tools plus structured output in one request or an "answer tool", mentioned as "later options" in record §1, or (b) multimodal file/image parts in agent context and tool results (CTX text/json-only fixture limit). | Add to `agent-conversations` / AGT future section at promotion. Not a new dossier. |
| **WIV-L05** | Low | Any lane that may regenerate after an Activity timeout must treat readback as USG's fencing `definitelyUnsent`, never as an unfenced "not sent". | `durable-agent-execution` inherited constraints. |

**Backlog completeness.** All twelve dossiers exist. Each names its originating Design and blob, an E1 boundary, dependencies and a reactivation trigger, and each inherits C01/H01/H02, LLM-IR-H01/H02/H03, USG, AUTHZ and ENT gates without restating or relaxing them. Activation stays with canonical owners. No duplicated ownership was found. Gaps: WIV-L04 only. The H01 correction must also reach `durable-agent-execution`.

**Preserved gates.** C01, H01, H02, LLM-IR-H01/H02/H03, AI M01–M07/L01, USG monetary/ACL/recovery, AUTHZ G-AUTHZ-01–04, ENT and historical mission identities remain mandatory qualification gates. Nothing in this verdict treats them as optional.

## 5. Construction order, custody and held scopes

1. **Predecessor:** LLM-D01-01 (Wave III) commissioned and landed (EG-1).
2. **Models proposal lane and structured terminal output** in the private `execute-generation.ts`, with native no-egress proof.
3. **TOOL/CTX/SKL/CAP component functions** in `packages/ai/agents`. These can run in parallel once the WIV-M02 export decision is fixed.
4. **AGT turn core and in-process host**, then the **joint E1-A** in the Models isolated harness. These can be commissioned after owner ratification, without waiting for E1-B.
5. **E1-B durable specimen**, only after the WIV-H01/H02 focused re-defense and EG-2/EG-3.

One Wave IV Change group with one lockfile custodian is appropriate. Production Workflows, Worker roles, namespaces, funded bindings, plugin use for new work and every backlog item stay held.

## 6. Consolidated owner decision briefing

**Decision header.** Wave IV agent foundation (TOOL/CTX/SKL/CAP/AGT), design ratification gate. Candidate `94dd32a2a` (`main`, baseline `e53f39a93`). Status: E1-A and the architecture are DEFENDED. E1-B needs a focused correction of two clauses. **Recommended: ratify now, excluding E1-B; ratify E1-B after its focused re-defense.**

**Before → after.**

| Area | Today (source) | After Wave IV E1 construction (source; native proof separate) |
| --- | --- | --- |
| Agent loop | Legacy missions: `generateText` with SDK auto-executed tools inside Workflows, no Usage custody (kept until H01) | One explicit turn core in `@offscreen/agents/turn`. Each step goes through the Models LLM lane; the whole batch is admitted before effects; native messages throughout. |
| Tool errors | Not designed | Model can correct stale/invalid/not-available outcomes; denied and unknown outcomes stop the turn |
| Answers | Plain text | Text or a validated object |
| Durability | Plugin-based legacy only | Same core as a Temporal Workflow over ordinary Activities. Test-only specimen; no production Worker. |
| Skills / composition | None | Portable skill bundles with digest identity; typed composition returning a serializable manifest plus bindings |

```text
domain admission ──> turn core (deterministic, host-neutral)
                       │ generateStep ──> Models LLM lane ──> Usage fences ──> provider (C01-held)
                       │ invokeTool  ──> TOOL binding ──> domain operation (current authz)
host: in-process (E1-A)  |  Temporal Workflow + Activities (E1-B, test-only, exact-Run owner)
```

**Physical footprint at design resolution.** Nothing changes on ratification except canonical promotion text.

- **Added later in `packages/ai/agents/src/`:** `turn/`, `context/`, `composition/`, `tools/local-tool.ts`, `skills/`, and two curated export subpaths.
- **Changed later in `packages/ai/models/`:** private `src/execution/execute-generation.ts` (lane, after LLM-D01-01); test-only `test/integration/agent-turn.test.ts`, `agent-turn-durable.test.ts` and `durable/` Workflow and Activities; devDependencies.
- **Unchanged:** `pnpm-lock.yaml` until the single custodian's delta, and all of `apps/*`, `packages/domain/*` and `packages/commerce/*`. Legacy `src/index.ts` and `src/workflow.ts` stay protected.

**Evidence and risks.** This review rests on source and installed-interface inspection only. Nothing was built or tested.

| Risk | Mitigation |
| --- | --- |
| Highest risk is in the durable owner rule | WIV-H01 narrows it to exact-Run |
| The specimen could prove less than it claims | WIV-H02 makes it discriminating |
| Usage executor fence is only modeled by fixtures | Real fence stays with the USG successor under C01/H02 |

**Decision options.**

- **A (recommended).** Ratify Wave IV E1 at `94dd32a2a` as converged, **excluding E1-B and the durable owner clause**. Direct the custodian to correct WIV-H01/H02 in record §2.4/§5, the AGT amendment and `durable-agent-execution`, and obtain a focused re-defense limited to those clauses. Permit canonical promotion and implementation planning for E1-A.
- **B.** Ratify E1-A only and defer E1-B to `durable-agent-execution`, keeping the core Workflow-safe and proven only by D1 bundling. This is cheaper now. It weakens the claim that durability is an extension, because no real Activity, replay or recovery proof would exist.
- **C (not recommended).** Ratify everything as written. This keeps chain ownership, which conflicts with USG's ratified binding.

**Not authorized by any option:** construction commission, LLM-D01-01 commission, production Workflow/Worker activation, provider or funded calls, C01/H01/H02 release, plugin use for new work, or any backlog launch.

**Exact decision wording (option A):** *"Ratify Wave IV E1 as converged at `94dd32a2a883dfda0a91f658d1cda76fb66f47c6` (portfolio-convergence.md and the five amended dossiers): native AI SDK explicit single-step loop through the Models proposal lane, host-neutral Workflow-safe turn core, option-4 durable architecture, five-class tool outcomes, structured terminal output, manifest/bindings composition and bytes-based skills, excluding the E1-B durable specimen and the durable owner clause pending focused re-defense of WIV-H01/WIV-H02; permit canonical promotion and implementation planning of E1-A only."*

## 7. Completion state

- Analysis completed.
- Verdict delivered and persisted by this reviewer to `main`, together with one session entry. No candidate, dossier, backlog item or prior receipt was edited; candidate identity `94dd32a2a` is preserved.
- Owner ratification remains separate. No implementation commissioned.
- Any follow-up review is limited to the WIV-H01/H02 clauses (record §2.4 owner row, §5 E1-B constraints and D7, AGT amendment §8, `durable-agent-execution` inherited constraints) and their regression effect.
