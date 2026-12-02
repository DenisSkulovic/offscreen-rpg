# Independent Implementation-Readiness Committee | FPC-D06 E1 | Pass 03

**Date:** 2026-11-30 (Europe/Vilnius). **Role:** independent, read-only, impact-based corrective reviewer.

**Verdict: READY.** Residual D6-E1-IR-H06 CLOSED at construction-contract level. 0 Critical, 0 High; no newly established Critical/High. All nine original readiness High findings closed. All 16 Changes READY (01/02 independent roots; 03–16 dependency-gated); 40 ordered tasks, of which five affected cards re-executed on paper in this pass. Three readiness Medium and one Low retained. Six architecture Medium and one Low retained separately. Architecture remains DEFENDED and owner-ratified. A1–A8 NOT RUN; J1–J4 HELD. No commission or operational authorization.

## 1. Identity, authority and scope

- Repository `DenisSkulovic/offscreen-rpg`; integration/planning branch `main`.
- Exact reviewed candidate and observed remote main: `410edccc8b91853f9cc0c6ca9bf1a350bc57abae`. Candidate-to-main comparison identical, 0 ahead/0 behind.
- Previous reviewed candidate: `e60f85461c9ea03aec4d31137ada6fc98594a12d`; candidate is four commits ahead, zero behind, merge base the exact previous candidate.
- Owner-ratified architecture: `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`; candidate is sixteen commits ahead, zero behind, merge base the exact architecture candidate.
- Original construction review candidate: `9c3270582f2618e2141fae6d918fedf382e8ab57`; original and pass-02 dispositions retained. No re-review of unchanged architecture or unaffected tasks.
- [Corrective commit](https://github.com/DenisSkulovic/offscreen-rpg/commit/410edccc8b91853f9cc0c6ca9bf1a350bc57abae); [aggregate comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/e60f85461c9ea03aec4d31137ada6fc98594a12d...410edccc8b91853f9cc0c6ca9bf1a350bc57abae); [persisted pass 02](https://github.com/DenisSkulovic/offscreen-rpg/blob/410edccc8b91853f9cc0c6ca9bf1a350bc57abae/work/changes/open/durable-story-execution/committee/readiness-02.md); [owner acceptance](https://github.com/DenisSkulovic/offscreen-rpg/blob/410edccc8b91853f9cc0c6ca9bf1a350bc57abae/work/designs/open/durable-story-execution/OWNER-ACCEPTANCE.md).

Actual candidate commit changes twenty Markdown paths: the twelve affected Change/task/source/proof files, shared construction/source/register, previous receipt, and four catalog/session/undertaking paths. Aggregate comparison includes other D08/PX planning and product documentation changes; no D06 runtime source or applicable agent rule changes. Prior graph edges retained. Permanent D06 contracts unchanged in this correction. Reviewed AGENTS.md and CHATGPT.md at current main, current review policy and readiness manual, applicable planner/packet/task/artifact/verification/authority/lifecycle instructions and session continuity. Reused independent pass 02 for previously decided matters. Read actual candidate construction ABI and affected task/source/proof documents, compared corrective hunks, and spot-rechecked current underlying managed transaction and Temporal host/admission anchors. No local worktree, dirty path, installed-pin, process, DB or native target observation. Read-only reviewer; no repository write.

## 2. Residual D6-E1-IR-H06 | CLOSED

Pass 02 found that nullable native inputs to SQL composition could not provide the mandatory factory route or per-Activity trusted origin, and that the fault ABI had an unmatchable beforeStart and no selected history-unavailability injection. The correction closes all three seams in the existing owner files without changing the architecture, weakening custody or moving work to downstream proof authors.

### 2.1 SQL-only trusted route and invocation context — PASS

**Evidence:** CONSTRUCTION §§3, 3.1, 5.2, 5.2.1 (especially lines 137–145), 14 T03, 15 T02/T03, respective source/proof maps. Permanent CONTRACT Native route tuple `[namespaceId,namespaceName,workflowId,workflowType,queue,bundleSha]` and publication ordering remain unchanged.

- Admitted SQL suite alone requires null namespace admission and bundle receipt and constructs one custody from the actual wrapped managed DB and fixture authority. Fixed route is `00000000-0000-4000-8000-000000000001`, `offscreen-agent-poc-00000000000040008000000000000001`, SHA256 `e007a70298efb87bbf91c57a6ab927809b4658019406db419b9b485cf2b8bb1a`. Independently recomputed SHA256 of UTF-8 `d6-sql-only-route.v1` with sha256sum: exact match. Valid native-shaped UUID and name syntax do not assert actual admission or bundle verification. Real native route requires both verified inputs; mixed/unrecognized mode refused before factory construction. SQL route cannot reach real native transport, Worker, bundle verifier or native evidence; native sqlRoute/sqlActivity null.
- `sqlActivity({snapshot,runId,method,cross},...args)` is a fixed test-only invocation adapter for the nine existing Activity closures. Exact option shape, arity and first argument scope, issued dispatch snapshot, derived Workflow ID/type/queue and fixed route checked. Synthetic Run chosen once per operation, consistent with candidate/bound Run; pending gate alone may use chosen Run while both stored IDs null. The normal route index 2 is the actual Workflow ID. Activity args/ref are forwarded unchanged. No second custody or capability book, no caller-selectable native origin.
- Base origin has all eight fields; method determines actual fixed Activity type and `fixture.<method>.v1` ID. Scenario-local transaction invocation scope established exactly once; private AsyncLocalStorage origin cell active only while actual promise outstanding; finally deactivated even on rejection. Concurrent invocations have independent cell/ordinal; nested active scope refused; absent or escaped inactive scope throws actual `CustodyRefusal('provenance')`. Synchronous supplier returns detached copy, not a mutable shared global. The separate withOperation helper remains transaction-only. SQL-shaped calls cannot consume native attempt-specific edges.

**Paper execution (14 T03 / 15 T02):** admit operation → actual issued initialize snapshot → matching shaped absent observation → private Negative → confirmed reservation and one-use send permit → shaped accepted observation → sticky positive → exact shaped verify → permanent bound snapshot. Pending gate with correct synthetic origin but no bound Run reaches actual gate denial; correctly bound gate reaches existing authority under same factory. A second factory or native Context.current outside an Activity is no longer required. Issued snapshots, negatives and permits remain same-instance objects; shape does not create authority. Offline 14 checks exact route, mixed-input refusal, missing/escaped scope, interleaving origin and ordinal, exact forwarding and native-null adapter. Actual SQL proof remains with 15.

### 2.2 Genuine saved result and one-field provenance crossing — PASS

**Evidence:** CONSTRUCTION §§3.1, 4.1, 5.2.1, 7.2; CONTRACT §3; SCHEMA §3 step 6; QUALIFICATION A4/A5/A6; 15 T03 and 16 T01.

Paper execution: use exact original bound operation snapshot and same custody for gate → prepare → read → stage → freezeTerminal → buildBody → seal → saveResult → publish. Retain actual returned ResultRef R and exact original publication receipt/version. Publish subsequent operation to advance head. Original exact origin with R returns same safe historical receipt, with no fresh frontier eligibility. Eight isolated tests reuse identical R, actual original snapshot and otherwise identical origin. Only the selected origin field is changed, not arguments or retained result bytes. Valid alternate namespace UUID/name, mission-shaped Workflow ID, canonical Run, wrong Workflow type, different deterministic Activity ID/type, and isLocal=true are selected in the ABI; alternate fallback avoids equality. Wrapper deliberately does not reject the crossed origin on identity grounds. Actual custody must reject before historical disclosure; no decoder/malformed-ref or wrapper-only failure is acceptable. Raw actual publish outside sqlActivity separately demonstrates absent-origin refusal. Revoked current disclosure separately uses exact origin. Assert no receipt disclosure, unchanged original owner receipt/version, newer head, scenes/effects and no extra publication. These are real SQL predicates when executed, not claimed native Activity context.

| Cross field | Independent discriminator |
|---|---|
| namespaceId | Different valid native-shaped UUID, all seven other fields exact |
| namespaceName | Alternate valid-shaped name, original UUID unchanged |
| workflowId | Alternate valid fixture-format ID, original Run retained |
| runId | Alternate canonical non-nil UUID, original Workflow retained |
| workflowType | `storyExecutionFixtureWrongTypeV1` |
| activityId | Different fixed valid fixture Activity ID, same type |
| activityType | Different fixed valid Activity name, same ID |
| isLocal | true instead of false |

Native 16 T01 uses actual SDK context, admitted namespace and verified artifacts; actual A retry after later head, actual wrong B invoking well-formed R, and proof generation isolated from ordinary host. Real B necessarily differs in native identity; 15's eight single-field discriminators are reported separately, not represented as independent native one-field tests. No SQL adapter attached to actual native generation, no substituted namespace/artifact in saved A route. The actual SDK context, pin and native history are still required at assigned qualification gates.

### 2.3 Fault edges and unavailable observation — PASS

**Evidence:** CONSTRUCTION §§3.2, 4.2, 5.2, 5.2.2 (lines 149–151), 5.3; 14 T03, 16 T02; QUALIFICATION A7. Previous real rollback hook and after-commit/after-Activity/accepted-start lost-response boundaries remain owned by 06/14. The unused beforeStart hook is removed, before-start rejected as unknown; no new barrier after spending start permit. Remaining closed arm schema retains per-edge identity, allowed action, one-shot matching, deadline/abort, actual borrower settlement. No alteration to submit or start permit semantics.

New `observe-bound-unavailable` edge is recovery-suite-only, closed exact operation ID, Workflow ID, bound Run ID and snapshotVersion, action `substitute-unavailable`. 14 wraps actual transport observeBound used by the existing 12 runReconcileOnce. A matched edge consumes synchronously once, journals safe injection coordinates, returns `{snapshot,kind:'unavailable'}` with identical issued snapshot, without underlying observe RPC. Not a pause, no fabricated terminal or accepted start, no modifying clock, reservation or result. Unmatched observations forward original arguments and await actual settlement; wrong coordinates do not consume; an unconsumed arm fails. No intercept of discover/verify/start/cleanup or actual remote terminal reads. Reject SQL/transport/joint arm, wrong edge/action/coordinates. Offline tests verify exact match, no underlying observe, wrong op/run/version, unarmed forwarding and SQL refusal; actual runtime evidence remains separately assigned.

**Paper execution (16 T02):** native admitted bound Run has exact completed saved result and current authority. Do not run reconciliation on that scenario since bind; initial due_at remains due. Hold actual publish Activity before its SQL work via existing bounded before-activity barrier, exact attempt coordinate. Stop other reconcile iterations, verify actual next eligible row and issued version V. Arm V+1, run one actual reconcile iteration. Existing nextDue increments observation count/version under lock, commits and returns issued observation snapshot; wrapper consumes only exact V+1 and returns unavailable for that same object. Real applyBoundObservation locks and checks reservation/scope/Run; complete eligible result transitions to publication-only, initializes one pub window and due=now (not delayed observation cadence). The subsequent real iteration reserves exact saved result with fresh opaque permit and runs actual recovery publication. Assert observation/publication counters, unchanged saved envelope, no new observation reservation after lane switch, no new start/effect, exact receipt and safe release of actual held Activity; independent real terminal and cleanup evidence. Missing timing, wrong next row, version drift, no consumed event or exceeded barrier/deadline is a failed scenario, not permission to force selection, alter clock, extend deadlines or manufacture pass. Existing incomplete/terminal branches remain separately assigned. The injected response is simulated observation unavailability, **not** actual native history loss, retention expiry, transport failure, or terminal proof.

The existing schedule is sufficient: publication recovery due is immediate upon eligible unavailable observation, so no necessary 5s/10s observation wait is introduced while publish is held. Actual completion within existing bounded barrier is an acceptance discriminator, not proven by this paper trace.

## 3. Affected task and Change verdicts

| Change / card | Impact verdict | Exact construction responsibility / consumer |
|---|---|---|
| 14 T01/T02 | READY, retained | Existing manifest, lease and DB admission; unchanged algorithm, not re-executed. |
| 14 T03 | READY | Owns `composition.mjs`, `faults.mjs`, host/runner and offline host tests. Implement fixed SQL route, scoped origin/crossing and exact native observation wrapper; no predecessor runtime edit required. |
| 15 T01 | READY, retained | Actual catalog/outbox/constraint scenarios; unchanged. |
| 15 T02 | READY | Consume 14 sqlRoute/sqlActivity and same dispatch instance for shaped binding, pending/bound gate and race evidence. |
| 15 T03 | READY | Actual managed effect/terminal/publication sequence and exact eight crossings + absence, SQL assertions and separate disclosure. No alternate factory. |
| 16 T01 | READY | Actual native A/B contexts and artifact/profile isolation; reference 15 SQL discriminator receipt at qualification tier, not a claim of already executed source proof. |
| 16 T02 | READY | Existing actual reconciler plus 14 exact V+1 injection; same-Run replacement and actual terminal/cleanup cases retained. |
| 16 T03 | READY, retained | Final native journey and import/lifecycle closure, unchanged substantive algorithm; consumes corrected predecessors. |

| Change | Predecessors (unchanged) | Individual verdict |
|---|---|---|
| D6-E1-14 qualification harness | 04,06,11,13 | READY (dependency-gated) |
| D6-E1-15 SQL proof | 14 | READY (dependency-gated) |
| D6-E1-16 native/joint proof | 15,14 | READY (dependency-gated) |

All three have three serial cards T01 → T02 → T03; no new parallel wave or source collision. Affected five cards are sufficiently decided for bounded execution. 14 owns all new interfaces and offline tests; 15/16 are consumers, not inventors of earlier composition; 16 runner update follows 14. Individual source maps and proof allocations point to these owners and selected ABI. 15/16 source construction is not blocked on real SQL/native acceptance that their own maintained suites are to provide. Source build/tests and exact postconditions precede source joins; heavy qualification stays separately authorized.

## 4. Preserved batch and dependency schedule

| Change | Tasks | Predecessors | Verdict |
|---|---:|---|---|
| 01 Package contracts | 3 | none | READY |
| 02 Managed outbox | 1 | none | READY |
| 03 Custody schema | 2 | 01 | READY (dependency-gated) |
| 04 Registry migration | 2 | 03 | READY (dependency-gated) |
| 05 Fixture admission | 2 | 01,02 | READY (dependency-gated) |
| 06 Fixture authority | 3 | 05,07 | READY (dependency-gated) |
| 07 Execution kernel | 3 | 01,02,03 | READY (dependency-gated) |
| 08 Dispatch custody | 3 | 07,02 | READY (dependency-gated) |
| 09 Invocation custody | 2 | 07,06,08 | READY (dependency-gated) |
| 10 Terminal chain | 2 | 09 | READY (dependency-gated) |
| 11 Publication/recovery | 3 | 10,08,06 | READY (dependency-gated) |
| 12 Native dispatch | 2 | 11,05,02 | READY (dependency-gated) |
| 13 Workflow/profile | 3 | 11,12,05 | READY (dependency-gated) |
| 14 Qualification harness | 3 | 04,06,11,13 | READY (dependency-gated) |
| 15 SQL proof | 3 | 14 | READY (dependency-gated) |
| 16 Native/joint proof | 3 | 15,14 | READY (dependency-gated) |

Count 16 Changes/40 tasks. 01–13 and original H01–H05/H07–H09 are retained from independent pass 02, not falsely represented as a new full audit. H06 now closed. Pass-02 valid topological order remains 01,02,03,04,05,07,06,08,09,10,11,12,13,14,15,16. 07→06 class dependency preserved; 04/05 shared lockfile and shared writer/join serialization retained; no migration number reservation or source target main. First eligible source dispatches after separate explicit commission and target creation: 01 T01 and 02 T01, independently subject to actual custody/branch guard. 03–16 release only upon exact predecessor source postconditions. One parent per Change, bounded serial children, target `implementation/durable-story-execution`, not main. Local branch/worktree/lease conditions remain unobserved and must be verified by custodian. No launch authorized by this receipt.

## 5. Gate review and proof allocation

| Gate | Disposition | Reason |
|---|---|---|
| G0 identity/authority | PASS | Observed main exact candidate; preserved ratified scope, read-only; local custody deferred. |
| G1 source truth | PASS | Existing factory, Activity, transport, scheduler and DB/host mechanisms have specified ownership; new test composition owns missing seam. Existing source checks and unchanged evidence reused. |
| G2 closed decisions | PASS | Exact synthetic route, invocation-local origin, genuine saved R and one-field negatives; fixed observation injection and action matching. |
| G3 child context | PASS | Five affected paper executions closed; existing other task evidence retained. |
| G4 dispatchability | PASS | 14–16 now dependency-gated rather than planner-blocked; no uncommissioned dispatch. |
| G5 dependencies | PASS | Same DAG/writers, no new core dependency or loop. Actual local custody still to be checked. |
| G6 assigned proof | PASS for allocation/executability | Offline checks and actual SQL/native cases explicitly separated; all A gates NOT RUN. |
| G7 cost/closure | PASS | Focused correction only; retained Medium/Low dispositions, no unrelated redesign or new review cycle required. |

| Acceptance gate | Assigned owners | Status |
|---|---|---|
| A1 contracts/scope | 01,13,16 | NOT RUN |
| A2 outbox/migration | 02–04,15 | NOT RUN |
| A3 execution SQL | 07,08,15,16 | NOT RUN |
| A4 effects/terminal | 05,06,09,10,15 | NOT RUN |
| A5 publication | 06,10,11,15,16 | NOT RUN |
| A6 native transport/host | 12–14,16 | NOT RUN |
| A7 native recovery | 11,12,14,16 | NOT RUN |
| A8 integrated fixture | 14,16 | NOT RUN |

No missing proof consumer remains at construction-contract level. Actual managed rollback vs postcommit suppression, actual accepted native start and physical stream evidence, actual SDK context and same-Run interruption, actual bound SQL rows and authorized historical receipt remain indispensable. Preserve 30min suite / 12min scenario / 10min native horizon / 60s cleanup observation bounds and existing shorter Activity/barrier limits; no extensions to manufacture proof. No waiver of final gate or local resource authorization. Actual injected observation unavailable only component discrimination. Owner qualification later separately authorized on fresh disposable targets with actual SHA and receipts, including actual remote terminal/borrower settlement.

## 6. Retained nonblocking findings and scope exclusions

Readiness M01 late-task reading route size (construction planner), M02 conservative 15→16 dependency (register), M03 qualification assignment size (qualification planner), L01 repeated boilerplate (packet authoring): retain original pass 01/02 durable dispositions, no new cycle. No new Medium/Low established requiring additional disposition in this focused review.

Architecture M01 fixture ABI not agent ABI (CONTRACT/J1/J2), M02 raw native payload/artifact (RECOVERY/A6), M03 public status mapping (D04/D09/J1), M04 interruption/recovery proof limits (A3/A6/A7; Worker/DER), M05 generated SQL (SCHEMA/A2), M06 identical choice key across distinct bases (A4/A8/J1), L01 retained historical superseded wording (dossier/archival) unchanged. J1 real D04/D02 authority; J2 real D05/Core; J3 authenticated browser/ordinary deployment/profile; J4 funded inference/financial custody HELD. No provider credential/call, production adapter, public route, ordinary activation, deployment, migration generation, native run or separate commission.

## 7. Evidence anchors and limitations

Frozen candidate sources: [construction ABI](https://github.com/DenisSkulovic/offscreen-rpg/blob/410edccc8b91853f9cc0c6ca9bf1a350bc57abae/work/changes/open/durable-story-execution/CONSTRUCTION.md), [register](https://github.com/DenisSkulovic/offscreen-rpg/blob/410edccc8b91853f9cc0c6ca9bf1a350bc57abae/work/changes/open/durable-story-execution/README.md), [source map](https://github.com/DenisSkulovic/offscreen-rpg/blob/410edccc8b91853f9cc0c6ca9bf1a350bc57abae/work/changes/open/durable-story-execution/SOURCE-MAP.md), [14 task cards](https://github.com/DenisSkulovic/offscreen-rpg/blob/410edccc8b91853f9cc0c6ca9bf1a350bc57abae/work/changes/open/durable-story-execution/2026-11-30--d6-e1-14-qualification-harness/TASKS.md), [15 task cards](https://github.com/DenisSkulovic/offscreen-rpg/blob/410edccc8b91853f9cc0c6ca9bf1a350bc57abae/work/changes/open/durable-story-execution/2026-11-30--d6-e1-15-sql-proof/TASKS.md), [16 task cards](https://github.com/DenisSkulovic/offscreen-rpg/blob/410edccc8b91853f9cc0c6ca9bf1a350bc57abae/work/changes/open/durable-story-execution/2026-11-30--d6-e1-16-native-joint-proof/TASKS.md), their respective CHANGE, SOURCE-MAP and PROOF files. Permanent [CONTRACT](https://github.com/DenisSkulovic/offscreen-rpg/blob/410edccc8b91853f9cc0c6ca9bf1a350bc57abae/packages/domain/story-execution/CONTRACT.md), [SCHEMA](https://github.com/DenisSkulovic/offscreen-rpg/blob/410edccc8b91853f9cc0c6ca9bf1a350bc57abae/packages/domain/story-execution/SCHEMA.md), [RECOVERY](https://github.com/DenisSkulovic/offscreen-rpg/blob/410edccc8b91853f9cc0c6ca9bf1a350bc57abae/packages/domain/story-execution/RECOVERY.md), [QUALIFICATION](https://github.com/DenisSkulovic/offscreen-rpg/blob/410edccc8b91853f9cc0c6ca9bf1a350bc57abae/packages/domain/story-execution/QUALIFICATION.md).

Current actual source spot-rechecks: `packages/db/src/transaction/attempt.ts::runOneAttempt` managed callback/COMMIT/ROLLBACK (blob f594436336907c5ee032b8cdb731de69bb33629c); `packages/foundation/temporal-runtime/src/host.ts::startWorker,stopWorker,closeOwned` actual generation termination (blob c46f87a105b6aaf2dea5e98865c244b49763ad4e); `infra/platform/temporal/namespaces.mjs` qualification prefix syntax (blob 0506e1b6d3f6c748092e8c83d5fe025f4c4d0028); `apps/agent-worker/package.json` SDK 1.24.0 declarations (blob d42094843863c644d74461e36b95e53b13ef704b). Previous pinned SDK/source inspection reused, no new installed dependency or target verification. Planned 07/08/11/12/13/14 files and APIs are future predecessor postconditions, not existing source implementations. Only standalone literal digest recomputation performed; no repository tests, build, migrations, actual SQL/native qualification or remote mutation. Current main observed during review, not assurance against later concurrent pushes. This is a planning readiness verdict, not a runtime correctness or qualification receipt.

## 8. Final disposition and persistence

**READY** exact candidate `410edccc8b91853f9cc0c6ca9bf1a350bc57abae`. All nine High findings closed; all sixteen Changes READY, fourteen dependency-gated. No architecture reopening or comprehensive re-audit. Persist this receipt unchanged at `work/changes/open/durable-story-execution/committee/readiness-03.md` by authorized local custodian after exact base and affected-path drift check. Current repository register/cards still carry pre-review pending status; this receipt does not claim they are updated, nor does it perform promotion. Reconcile readiness status separately before commissioning; no implementation authorization inferred. A1–A8 NOT RUN; J1–J4 HELD.

Proposed session-minutes entry (not persisted): FPC-D06 E1 independent corrective readiness pass 03 at 410edccc (observed main identical): READY 0 Critical/0 High, 3 retained readiness Medium/1 Low; H06 closed by fixed SQL-only route and invocation-local actual-custody provenance, exact one-field ResultRef crossings, removed beforeStart and exact unavailable-observation wrapper through real reconciler. 16/16 Ready (01/02 roots; 03–16 dependency-gated), all nine original High closed. Prior graph, architecture and held scope unchanged. Actual SQL/native qualification NOT RUN, J1–J4 held, no commission. Read-only receipt delivered for custodian persistence.
