# OBS-03 | Independent implementation packet readiness receipt

Review date: 2026-12-09. Verdict: **PLANNER-BLOCKED (affected scopes only)**.

## Identity and authority

- Repository: `DenisSkulovic/offscreen-rpg`.
- Reviewed candidate: `30a27ffca1493d852df5e3749f93781a67f44698`.
- `implementation/agent-observability` resolved to the exact candidate. Published `main` at inspection: `5f5b90a115db223d970068d09f1164590004bb50` (four commits ahead; no identified overlap in the principal reviewed paths).
- Packet: `work/changes/open/agent-observability/obs-03-durable-trajectory/`.
- Packet blobs: CHANGE.md `dc72a57d081cb79b1e63810daecd670285bca2ab`; TASKS.md `8a63a8ac69ac5305bbc953118c520de5ddb35bd5`; SOURCE-MAP.md `a092f41d39b0027a1cfb72a7852995d81064877d`.
- Three documents, five tasks, 26,987 bytes. Read complete packet, group README, applicable root and reviewer instructions, relevant design §8 and affected source.
- Boundary A remains ratified. OBS-01/02 are not reopened. OBS-04 is independent. OBS-06 retains integrated provider-free acceptance.
- Read-only review. Local worktree/dirty paths, actual executable environment, upstream dependency internals and complete lock resolution were not independently verified. No tests, builds, implementation, paid calls, private content export or operation on any development stack. This receipt is for the local custodian to persist; no repository write was attempted.

All source paths below refer to the exact reviewed candidate unless an incoming revision is explicitly specified. Immutable root: https://github.com/DenisSkulovic/offscreen-rpg/tree/30a27ffca1493d852df5e3749f93781a67f44698

## Material findings

### OBS03-H01 — HIGH | T02: native invocation is not confirmed dispatch

Evidence: `packages/ai/models/src/execution/execute-generation.ts::stepOperation` constructs `sent:true` following attempted native invocation, including thrown/hung calls. `packages/ai/models/src/execution/transport.ts` checks/consumes the permit before `send`, and observes effect identity from response headers after the send. `packages/ai/models/src/execution/step-invoker.ts` maps native failures; `packages/domain/story-play/src/writing/steps/generate-step.ts` receives and reconciles effect identity and settlement facts. T02 currently maps `seen.sent` directly to sent and misses reserve/authorize early returns that never enter settleAttempt.

Correction: distinguish actual invocation, local permit/custody and positively observed transport response/effect evidence. `sent` requires positive non-conflicting authoritative response/effect evidence for this exchange; do not export the effect identity itself. Scripted response is separately identified by transport and is not paid dispatch. `not_sent` requires affirmative evidence that this invocation did not reach transport and no unresolved prior dispatch/custody ambiguity; otherwise `unknown`. A permit consumption, native entry, error, timeout, or missing effect identifier alone does not establish sent or not_sent. Conflicting identities are unknown. No extra invocation, database read, retry, or Models rewrite. Freeze trace facts on Activity completion/throw; late callbacks must not mutate already emitted facts. Explicitly decide early-path mapping and prove normal response, denied/absent permit, native throw, hung/native timeout, conflict, reserve/authorize uncertainty and unacknowledged recovery.

### OBS03-H02 — HIGH | T02: settlement and metering projection incomplete

Evidence: `packages/domain/story-play/src/writing/steps/generate-step.ts` (guard, reserve/authorize, settleAttempt and final return); `writing/steps/binding.ts::settlementObservationKind`; `writing/steps/settle.ts::financialDispositionOf`. Reservation and authorization may fail or be unknown before settleAttempt. Unsent authorized/unresolved and committed release branches are distinct from a settled charge. A thrown custody operation is made unacknowledged by guard. A compatible disposition is a state classification, not by itself proof that every submitted amount was the final accepted charge. Live final_charge requires qualified matching supplier metadata; unconfigured/unresolved/contradictory lookup cannot establish final cost.

Correction: use the following conservative projection, with no change to authoritative execution/recovery:

| Evidence | Settlement projection | Cost |
|---|---|---|
| No settlement necessary/attempted, known unsent, or acknowledged unsent release | Omit; do not call it compatible | Omit |
| Explicit committed refusal | refused | Omit |
| Acknowledged held | held | Omit |
| Acknowledged unresolved / authorized but not resolved | unresolved | Omit |
| Unknown commit or thrown custody/settlement operation with unknown acknowledgement | unacknowledged | Omit |
| Acknowledged compatible | compatible | Only when qualified final-charge evidence is known to correspond to the accepted settlement of this exchange; otherwise omit |

Do not treat prior/replayed compatible state as proof that the current submitted amount was charged. Exact durable cost provenance beyond the reviewed Story Play classification is not independently established by this review; planner must bind it to a demonstrably authoritative result, or omit the cost for that case. No new Usage protocol or inferred charge. Use exact decimal string, never float conversion, no Phoenix rate estimate, no invented zero. For token counts use known `input_tokens`/`output_tokens` measurements, canonical nonnegative integer parsing and the admitted bound; absent/invalid/ambiguous count omitted rather than zero. Explicitly distinguish observed token counts from settled billed quantities. Do not silently treat contradictory evidence as authoritative metering. Emit the facts on early-return/throw paths as well as the normal settle callback. Observer failures must not enter the business guard and mark a real operation unacknowledged: use nonthrowing local fact recording or an independently caught observer. Test acknowledgement loss, refusal, release, qualified and unqualified live evidence, conflicting/missing counts, and observer exceptions in addition to the happy path. No new paid calls.

### OBS03-H03 — HIGH | T01/T02: closed admission and coverage contract

Evidence: `packages/foundation/observability/src/agent-tracing.ts` (`isValidAttributes`, `isAdmittedSpan`, `AdmissionSpanProcessor`, `startAgentTracing`); TASKS T01 steps 4–8. Existing native exporter reads ambient process environment. A test-only injected environment is not proof of actual exporter environment and cannot mask real variables. `observed` when sent plus any settlement conflates unacknowledged settlement with positively observed outcome. Model name source is configured route, not a model response; route-policy accepts bounded text, not an installed-model enum.

Correction: preserve existing drop-whole-span admission; use fixed span name/kind (`openinference.span.kind` required), exact typed value bounds, approved configured route allowlist with length bound, and named tool/hold/outcome/transport/dispatch/settlement enums. Wire the allowlist through the actual processor admission check, not only record(). Require `session.id` and attempt ID to agree when present; generation-only fields on generate, cost only on compatible. Omit invalid optional fields at structured record boundary; independently reject invalid raw spans. Define coverage precisely: unknown dispatch or unacknowledged/missing necessary settlement evidence is partial; confirmed unsent and positively evidenced sent with acknowledged disposition can be observed (not a claim of cleared finance); held/unresolved remain visible. Explicitly guard real `process.env` for both OTEL_EXPORTER_OTLP_HEADERS and OTEL_EXPORTER_OTLP_TRACES_HEADERS before exporter construction, regardless of optional injected test environment. A simpler option is no injected environment and an isolated subprocess test. Do not mutate global env, replace the global provider, or extend raw capture. Prove real nonempty ambient headers disable startup and cannot reach the collector; also test structured/raw invalid values, required kind and cross-field cases. Keep existing endpoint, timeout, exporter and batching bounds.

### OBS03-H04 — HIGH | T03: fail-open lifecycle not specified at the real composition boundary

Evidence: `apps/worker/src/roles/story-play.ts` creates resources and returns role start/close; `apps/worker/src/transports/temporal.ts` constructs NativeConnection, Worker and health listener before its try/finally around role.start/worker.run. `agent-tracing.ts::startAgentTracing` can throw during exporter/provider setup; existing shutdown catches asynchronous rejection but is not a proof of synchronous throw or a total time bound. T03 awaits tracer shutdown before essential resource cleanup.

Correction: use existing role lifecycle, not another host abstraction. Recommended precise composition: create optional tracing in role.start after ensureReconcileSchedule, catch all tracing startup failures into fixed diagnostic codes, and use a locally held optional recorder closure for Activities. No tracer startup before Worker creation/health initialization. Essential resource cleanup must run independently of optional shutdown; put bounded best-effort tracing shutdown after core cleanup/in finally and catch both synchronous throw and asynchronous rejection. Name an overall deadline within the existing worker stop budget; native per-export timeout is not a total shutdown bound. Absent/malformed configuration and tracing startup failure cannot prevent ordinary worker start; hung exporter cannot hold core cleanup or alter settlement. Test construction throw, rejected/synchronous/hung shutdown, normal cleanup, no-op absence and malformed values. No modifications to main/temporal transport needed for this correction; if that turns out false, return exact source contradiction to planner.

### OBS03-H05 — HIGH | T04: checked projection discarded, then reread unbounded after Worker secrets loaded

Evidence: `infra/development/config.mjs`; `scripts/dev-actions.sh::{load_role,observability_capture,observability_projection,run_worker,phoenix_state}`. load_role uses mapfile/process substitution and calls refuse on failure. T04 checks load_role agentTracing in a bounded child with output discarded, then rereads using load_role immediately before exec. The second read is outside the bound, can fail the worker and can consume changed unvalidated credentials/endpoint. It occurs after worker environment is loaded.

Correction: one private, bounded capture of the exact admitted projection from clean child before Worker credentials are loaded. Reuse existing observability_capture conventions (overall timeout/kill-after, capped private scratch, strict success sentinel, exact NUL framing and key whitelist, no duplicates/extra/unterminated records). Validate exactly endpoint/key once, against the same ownership-checked Phoenix endpoint snapshot; strict printable bounded credential. No second config read, no eval, no stdout/stderr secret, no inherited Worker env in projection subprocess. Export only those two validated values at final Worker exec, after other child operations; clear scratch on all paths. Missing/invalid/stopped/foreign/half-pair/malformed/hung/changed configuration fails open without either value. Ownership check is a startup observation, not a permanent guarantee against subsequent service replacement. Test replacement/deletion between capture and final exec, hung config read, bad framing, duplicate/extra key, mode and symlink rejection, ambient exporter headers scrubbed and final Worker-only environment. Preserve existing Grafana/DWB/Temporal launcher behavior.

### OBS03-H06 — HIGH | T05: synthetic full-content fixture isolation not executable as specified

Evidence: `packages/domain/story-play/test/integration/durable/{attempt.integration.ts,setup.ts}`, `test/integration/launch-admission.harness.ts`, `test/fixtures/postgres.ts`, `test/fixtures/starter.ts`. PostgreSQL fixture creates fixed cluster-global roles (`game_migrate`, `game_runtime`, `usage_composition_runtime`) and a fresh random database; loopback admin URL plus refusal of preexisting roles does not prove a disposable cluster. Temporal fixture already uses `TestWorkflowEnvironment.createLocal`, explicit CLI and loopback; scripted SSE completion carries 4/3 tokens and no reasoning. Existing tracked starter and fixed synthetic seed are the proper input boundary, not an existing player's state. TASKS T05 optional raw loopback Phoenix URL/key cannot establish ownership or separate store. Plain node test launch does not scrub exporter/provider environment or establish network isolation. Ratified design §8 requires no host stories/mounts, provider secrets or external egress, and separate owned Phoenix store/key.

Correction: specify actual fresh owned PostgreSQL SERVER (not merely new database), fresh Temporal local server, test-only fixed/committed synthetic inputs, random fixture keys and in-memory claim-check, clean process environment and verified isolation. Provision all relevant services within the owned disposable isolation boundary, with exact startup/teardown ownership, connection parameters, no existing stack credentials, no ambient OTEL/provider/ordinary Phoenix settings, and bounded time/output/trace retention (design §8 limits). Existing Models `test:agent-durable` and `test:step-invoker-tracing` scripts demonstrate network namespace and env-i patterns; reuse an applicable owned harness rather than invent a new framework. The optional exporter must either be absent (in-memory witness) or use a freshly provisioned fixture-owned Phoenix endpoint/store/key, verified before exporting any content; reject half pair and foreign listener. Do not merely accept any loopback URL. Ensure cleanup even when setup/test/other cleanup throws. No operations on the existing development stack. Fix exact runnable command and resource lifecycle in packet, including no fallback to ordinary environment. In-memory source construction can remain independent of ordinary T01–T04; actual fixture execution remains gated on custody. Reasoning absence is a property of the fixed completion, not a new exclusion proof: Models `test/integration/step-invoker-tracing.test.ts` already owns positive/filter/control evidence. Do not add a second reasoning middleware or require a reasoning-bearing synthetic completion.

### OBS03-H07 — HIGH | T05/concurrency: dependency and proof execution contract incomplete

Evidence: `packages/domain/story-play/package.json`, `packages/ai/models/package.json`, `packages/foundation/observability/package.json`, existing tracing and durable fixtures; SOURCE-MAP/TASKS plugin composition. T05 imports native telemetry registration from `ai` but Story Play has no direct ai dependency; resource composition also needs the directly imported `@opentelemetry/resources` if using resourceFromAttributes. Native workflow sink and Activities need the same tracer/provider/resource/processor, not merely the same plugin class. T02 test removes `build` while T05 compiles into it. Incoming DWB-E3 modifies pnpm-lock.yaml, an additional shared write not called out by the packet.

Correction: specify fixture-only direct devDependencies at demonstrated pins (`ai@7.0.183`, `@opentelemetry/resources@2.12.1` where imported) with existing exact pinned telemetry/Temporal packages. Verify plugin constructor and actual installed peer/lock resolution before commission; no runtime dependency or upgrade. Specify exact native sink/provider/resource/processor wiring, one in-memory exporter, optional isolated Phoenix export only, same Client/Worker plugin, one registration, flush/teardown ordering and nonempty assertions. Assert root and parent reachability for the selected attempt's trace and native LLM descendant of generateStep; no unrelated process spans conflated, no assertion that empty spans pass. Discriminating negative removes Worker plugin and fails intended hierarchy assertion, not a compile or setup failure. Use independent worktrees/build outputs or serialize T02/T05 compile/test, and coordinate lockfile join with DWB. T05 does not need ordinary tracing changes. Complete dependency lock and local native plugin execution are unverified, not represented as a failed runtime test.

### OBS03-H08 — HIGH | T02: Activity outcome mapping conflates wrapper completion and business outcome

Evidence: `packages/domain/story-play/src/activities/{create-activities.ts,types.ts,index.ts}`, `packages/ai/agents/src/turn/ports.ts`. recover returns absent/unsent/content-erased/unknown/terminal; abandon currently returns void both for foreign no-op and after close result discarded; admitOpening input is admission ID and result may carry new attemptId; reconcile counts include failed; publish throws on commit unknown/not committed. Generic thrown failed/completed labels cannot be read as durable success/noncommit.

Correction: fix exhaustive closed mapping at source seam, without changing public Activity contracts. Bind and generate use explicit result kind; tool/seal use nested outcome.kind (applied/none/unknown not silently inferred); cancellation remains cancellation of invocation, not proof no effect. Recover terminal uses actual terminal status, unknown remains unknown, content-erased is failed/unavailable, absent/unsent are completed observation only. Release released=ok, dispatched=unknown. Close maps returned sealed/published/failed_known/held and bounded hold reason; confirmed refusal vs unacknowledged mutation must remain distinguishable, if not evidenced use unknown. Publish returned published/refused/blocked map published/refused/held; unknown commit must not become confirmed failed. Abandon no-op/void may be completed only as wrapper observation, not confirmed close; optionally preserve existing acknowledged close result in telemetry without changing return contract. Opening admitted/exists completed with actual returned opening attempt ID if available; blocked held, refused refused, not_due completed observation only; never alias initializationAdmissionId as attemptId. Reconcile positive actual changes are completed; failed-only is not successful changed work, represent failure explicitly or omit idle and retain existing diagnostic. recordNotInvoked and genuinely idle reconcile remain omitted per selected contract. Tool call contains ordinal/effectKey, not stepId; don't fabricate step ID or parse arbitrary string as durable identity. For thrown mutations without acknowledgement prefer unknown, while confirmed refusal/nonmutating failure can be failed. Span error status may describe invocation error without asserting authoritative financial/business outcome. No raw text/IDs exported. Add table-driven mapping and exception/hold tests, including no-op, failed-only reconciliation, opening attempt identity and unacknowledged publish. Do not introduce new business queries to enrich spans.

## Nonblocking notes

- M01 | ordinary coverage: independent root spans grouped by attempt are deliberately not a connected native tree. Preserve this limitation in Observability and Worker README; don't resurrect suppressed ordinary raw producers or create custom propagation. OBS-06 owns actual Phoenix grouping/readback and general SDK off qualification.
- M02 | footprint: current 150–250 source lines, 150–250 test lines and ~40 documentation lines are estimates; re-estimate after corrections. Keep one plain record, one explicit mapping and native exporter, avoid a generic telemetry framework. No separate review per finding.
- M03 | documentation/retirement: old offscreen.input_tokens/output_tokens admission keys, tests and docs must be removed when standard token keys replace them. Retain the single metadata-only path. Keep historical receipt distinct from living corrected packet. Group README/Change closure after acceptance per repository procedure.

## Concurrent ownership

- TEMPORAL-OPS-01 ref `change/temporal-ops-01-operator-visibility` at `336eb6d3856c826b56b2ac06a2a9607167ae8815`. Incoming overlaps: activities/create-activities.ts, report.ts, types.ts, writing/steps/generate-step.ts, settlement-report.ts, attempt.workflow.ts and scripts/dev-actions.sh. Its factsOf/outcomeOf/settlementReport are logging surfaces, not the closed Phoenix admission. Reuse narrow authoritative enum/source facts where safe; never forward its arbitrary codeWord/providerGenerationId to Phoenix. Incoming reportSettlement callback inside custody guard needs deliberate isolation at reconciliation; don't blindly route it into the new exporter. Preserve incoming log and Workflow ownership; recheck abandon return shape. Coordinator/planner reconcile shared symbols before affected join, not paid worker improvisation.
- DWB-E3 ref `change/dwb-e3-01-embedded-workbench` at `a89ff4b59e007007af15cdff66aaa76083ea154c`. Incoming overlaps config.mjs, dev-actions.sh and pnpm-lock.yaml. Preserve E3 role opt-ins/launcher behavior and locked packages. Coordinator owns lockfile integration and focused combined tests. No dependency on sensitive-detail or preview qualification.
- Neither branch is a global prerequisite. Exact incoming revisions and ownership must be rechecked at commission/join. T02/T05 shared build directory requires separate worktree outputs or serialized tests.

## Task and dispatch disposition

| Scope | Readiness | Condition |
|---|---|---|
| T01 bounded record/admission core only | Eligible for explicit partial commission | Existing fixed enum/value validation, native span record, old token key removal and focused isolated tests. No exporter activation/ambient guard or coverage promotion until H03 corrected. No incomplete task accepted as complete. |
| T01 remainder | Planner-blocked | H03 |
| T02 | Planner-blocked | H01 H02 H03 H08; incoming-source reconciliation |
| T03 | Planner-blocked | H04; final composition join follows T01/T02 interfaces |
| T04 | Planner-blocked independently | H05; after correction can be built against frozen endpoint/key interface without waiting for T03 join. Coordinate launcher owners. |
| T05 | Planner-blocked independently | H06 H07; after correction source can run independently of T01–T04, execution only in owned isolated fixture. No dependency on OBS-04. |

No whole original T-ID is unconditionally released. The narrow T01 core is an explicitly identified eligible subset, not commission or permission to activate ordinary tracing. First legal work after named partial commission: verify exact worktree/ref/dirty state and select only this source/test subset. No other tasks start implicitly. Correct living packet in place, then one focused confirmation of H01–H08 and affected contracts, no further architecture review. OBS-06 remains assembled provider-free qualification, not an excuse for missing indispensable task-level safety evidence.

## Review worksheet

| Gate | Result | Reason |
|---|---|---|
| G0 | PASS (repository identity); local guard UNVERIFIED | exact candidate/target/main and incoming refs established; actual local dirty state cannot be seen |
| G1 | PASS | source mapping is generally accurate but dispatch/settlement/Activity contradictions identified H01 H02 H08 |
| G2 | FAIL | material mapping/closed admission contracts not decided safely |
| G3 | FAIL | lifecycle and launcher algorithm not executable fail-open as written |
| G4 | FAIL | fixture custody, direct dependency/native proof contract incomplete |
| G5 | FAIL | shared build/lock and ownership reconciliation not fully represented |
| G6 | FAIL | proof negatives and isolated execution not yet sufficient; OBS-06 correctly remains separate |
| G7 | FAIL | no full packet readiness while High findings open; partial independent source subset identified |

Owner checks: professional necessity PASS for selected native architecture; no new custom queue/db/propagation; small domain-owned mapping and thin Worker adapter justified. Replacement scope only obsolete token keys, no second execution path. Placement broadly appropriate. Readability requires explicit exhaustive state projection rather than clever generic object copying. Tests require focused discriminating negatives above. Parallelism should avoid artificial T03→T04 source wait and preserve T05 independence. Documentation and archive ownership remain existing packet/group/OBS-06 boundaries. Estimated footprint not measured; no implementation conducted.

## Source and test evidence anchors

- Packet: https://github.com/DenisSkulovic/offscreen-rpg/tree/30a27ffca1493d852df5e3749f93781a67f44698/work/changes/open/agent-observability/obs-03-durable-trajectory
- Models lane: https://github.com/DenisSkulovic/offscreen-rpg/blob/30a27ffca1493d852df5e3749f93781a67f44698/packages/ai/models/src/execution/execute-generation.ts
- Models transport: https://github.com/DenisSkulovic/offscreen-rpg/blob/30a27ffca1493d852df5e3749f93781a67f44698/packages/ai/models/src/execution/transport.ts
- Story Play generation: https://github.com/DenisSkulovic/offscreen-rpg/blob/30a27ffca1493d852df5e3749f93781a67f44698/packages/domain/story-play/src/writing/steps/generate-step.ts
- Activity wrapper: https://github.com/DenisSkulovic/offscreen-rpg/blob/30a27ffca1493d852df5e3749f93781a67f44698/packages/domain/story-play/src/activities/create-activities.ts
- Admission/exporter: https://github.com/DenisSkulovic/offscreen-rpg/blob/30a27ffca1493d852df5e3749f93781a67f44698/packages/foundation/observability/src/agent-tracing.ts
- Worker role: https://github.com/DenisSkulovic/offscreen-rpg/blob/30a27ffca1493d852df5e3749f93781a67f44698/apps/worker/src/roles/story-play.ts
- Launcher: https://github.com/DenisSkulovic/offscreen-rpg/blob/30a27ffca1493d852df5e3749f93781a67f44698/scripts/dev-actions.sh
- Durable fixture: https://github.com/DenisSkulovic/offscreen-rpg/blob/30a27ffca1493d852df5e3749f93781a67f44698/packages/domain/story-play/test/integration/durable/attempt.integration.ts
- PostgreSQL fixture: https://github.com/DenisSkulovic/offscreen-rpg/blob/30a27ffca1493d852df5e3749f93781a67f44698/packages/domain/story-play/test/fixtures/postgres.ts
- Existing reasoning test: https://github.com/DenisSkulovic/offscreen-rpg/blob/30a27ffca1493d852df5e3749f93781a67f44698/packages/ai/models/test/integration/step-invoker-tracing.test.ts

End receipt. Candidate-bound historical evidence; not a commission, implementation or owner ratification.
