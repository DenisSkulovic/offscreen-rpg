# DOM-E3-04 | Task queue

Base SHA `0822bd20fe1022a635a397c7f6e84bd9a0838d1f`; actual branch/HEAD must be refreshed. State: draft; selected task: none. Shared path custody and cross-Change dependencies: [group register](../EPIC.md). Cards use current paths; final structural integration is 06. No child staging/commit, no unassigned tests or independent architecture research. Contract anchors: [source map](SOURCE-MAP.md), [proof](VERIFICATION.md).

| Task | Result                                                            | Source prerequisites (not a blanket Change wait)                                   |
| ---- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| T01  | Define exact acknowledged Activity wire and deterministic handoff | none                                                                               |
| T02  | Validate and replace the exact tracker state                      | none                                                                               |
| T03  | Compose native signal and enforce fresh invocation gate           | T01/T02 postconditions; 03 locked fence and marker contract, 05 SealContext agreed |
| T04  | Author native cross-worker and cancellation discriminators        | T01–T03; 03/05 source contracts; actual execution at G-E/G-P                       |

## T01 | Define exact acknowledged Activity wire and deterministic handoff | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** none. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/activities/types.ts, src/workflows/attempt.workflow.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** activities/types.ts:ToolActivityInput/StoryPlayActivities; attempt.workflow.ts:proxyActivities/ports.invokeTool; writer/run.ts:WRITER_EXECUTION; working/read-observations.ts:ReadObservation.

**Algorithm:** Extend tool input with prior acknowledged readonly ReadObservation[]; result envelope {outcome:ToolOutcome, observations:readonly ReadObservation[]} for invokeTool/seal. Workflow starts empty, sends previous snapshot on each serial call, adopts only returned result and gives Agents outcome alone; thrown/lost result never advances. Preserve existing maximumAttempts=1, lost read failure and lost write unknown, native names, no provider/Agents input change. No missing snapshot accepted on new wire; old history compatibility remains explicit G01 gate. Keep 8 MiB soft step threshold, 120 tools, existing deadlines.

**Test:** source gate only; G-E/G-I.

**Negative:** Lost Activity ACK does not adopt metadata; no new model input, no arbitrary history reset.

**Stop:** A necessary existing active-history compatibility requirement conflicts with chosen replacement scope; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T02 | Validate and replace the exact tracker state | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** none. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/working/read-observations.ts, test/unit/read-observations.test.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** read-observations.ts:ReadObservation/clear/record/observations/needsReRead; writer/file-reads.ts:settledFileRead; working/views.ts:EffectiveDocument revision; E3 §5 tracker contract.

**Algorithm:** Add small internal validator/restore operation using existing tracker. Require array <=120, scope only working:candidate or working:scratch, UUID document identity, nonnegative safe integer revision (0 valid), unique scope/document keys. Reject malformed/missing/oversized incoming and outgoing snapshots, no truncation. Clear then record precisely validated input; return exact post-call observations including native clears and recoverable refusals; only settled working-body read records new state. Keep revision/CAS and identity semantics. Unit tests valid zero revision and max, malformed/duplicate/foreign scope, clear/seed equivalence.

**Test:** source gate only; G-E unit.

**Negative:** No list/search/grep-derived read permission, stale/recreated document requires reread.

**Stop:** Native tracker state bound differs from assumed <=1 new working doc per read; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T03 | Compose native signal and enforce fresh invocation gate | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T01/T02 postconditions; 03 locked fence and marker contract, 05 SealContext agreed. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/activities/index.ts, src/writer/compose.ts (only SealOperation context wiring if needed). Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** activities/index.ts:46–85,122–227,229–305; writer/compose.ts:SealOperation/WriterMission; db/tables.ts:deadline/erasurePendingAt; E3 §5 H01/H02.

**Algorithm:** Extend actual runtime with native start-to-close and schedule-to-close timestamp data, derive exact Run as now. facts/owned include marker and persisted deadline, keep control recovery identity-only. Fresh bind composition/tool/model early check rejects marked or malformed trusted deadline (no metadata restoration); locked 03 fences remain authority. At seal Activity entry create local cutoff min(90_000,startToCloseTimeoutMs-30_000), shorten by finite positive earlier native schedule-to-close and persisted deadline; AbortSignal.any with native cancellation and per-invocation timer, cleanup finally, heartbeat unchanged. No cached timer. Pass persisted deadline and exact identity to submit context; reuse signal via existing writer binding. Restore validated snapshot before invoking actual tools even on cache hit, return validated post-call snapshot; retain exact cache key/cap/rejection cleanup. Do not gate control close/settlement/readback with fresh predicate.

**Test:** source gate only; essential G-E/G-P.

**Negative:** Marker committed before invocation, no compose/restore; missing trusted deadline fails closed; old authorized recovery still usable.

**Stop:** Actual pinned runtime timing field or signal contract differs; no guessed started timestamp; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T04 | Author native cross-worker and cancellation discriminators | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T01–T03; 03/05 source contracts; actual execution at G-E/G-P. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** test/integration/durable/attempt.integration.ts, test/integration/durable/recovery.integration.ts, test/integration/durable/setup.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** durable/setup.ts:Worker/TestWorkflowEnvironment/POLICY/script; durable/attempt.integration.ts:funded launch; durable/recovery.integration.ts:Worker dies and erasure cases; E3 §5 Safety/proof gate; H02 Discriminators.

**Algorithm:** Extend actual scripted fetch harness: read then edit across cold Worker/restart, same-batch serial handoff, clear/stale/revoked/foreign/malformed/list-only and lost read ACK. Use explicit barriers and result-only erasure with unchanged working revision, source erase and marker; no new work, existing close/unknown. Native seal Activity signal cancellation scenario coordinates 05 preflight/transaction stall via controlled test injection and confirms no late writes or duplicate publication. Capture exact encrypted history size, largest batches and useful near-bound turn; native replay evidence or explicit nonactivation G01. Use unique owned task queue/resources; no paid calls.

**Test:** author only; joint G-E/G-P run with TEMPORAL_CLI and disposable DB.

**Negative:** Cross-worker same behavior, no erased content restored, no fake no-effect from timeout, already authorized finance preserved.

**Stop:** Native premise fails; stop affected lane, not invent new tracker/cancellation architecture; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.
