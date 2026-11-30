# Independent implementation-readiness committee | FPC-D08 E1 | Pass 02

**Disposition: READY for all 12 Changes within existing source dependency gates.** No implementation commission or native permission. Three original High findings closed at the packet-contract level; no new confirmed Critical or High finding in the inspected correction. All construction and native execution evidence remains NOT RUN.

## 1. Identity, authority and scope

| Item | Evidence |
| --- | --- |
| Repository | `DenisSkulovic/offscreen-rpg` |
| Integration/planning branch | `main` |
| Corrected frozen candidate | [`a434291a1b3e6870c8a17fef4b99f43b1de0c78b`](https://github.com/DenisSkulovic/offscreen-rpg/commit/a434291a1b3e6870c8a17fef4b99f43b1de0c78b) |
| Original reviewed candidate | `f8857d5a47268f68a270de10c5d5e8bd702c0d14` |
| Ratified architecture | `eaa59a7a5f9b4115a1289283255fab1fb45142a5` |
| Observed main | `410edccc8b91853f9cc0c6ca9bf1a350bc57abae` |
| Date | 2026-11-30 |
| Role | Independent corrective readiness reviewer; read-only |
| Prior verdict | [pass-01.md](pass-01.md), PARTIAL READY |

GitHub commit and compare observations establish original -> corrected (ahead 5, behind 0), architecture -> corrected (ahead 16, behind 0), and corrected -> observed main (ahead 1, behind 0). Each earlier SHA is the corresponding merge base. The original-to-corrected compare reports 143 changed files across concurrent planning programmes; no executable source, migration, package manifest or lockfile changes were listed. Nine files in this construction group changed: CHANGE, PROOF, SOURCE-MAP and TASKS for 12; CONSTRUCTION, NATIVE-PLANNING, PLANNER-AUDIT, README and added prior readiness verdict. The corrective commit also updates session minutes. The subsequent main advance concerns D06 planning, shared registers and minutes, not D08 contracts, source, pins or agent rules. This is a frozen-candidate verdict, not approval of arbitrary later revisions.

The persisted [owner decision](../../../designs/open/authenticated-api-web-integration/OWNER-ACCEPTANCE.md) identifies the architecture SHA and independent [architecture pass 02](../../../designs/open/authenticated-api-web-integration/committee/pass-02.md). The latter blob is `d6743342d4dd357ca30063625f064dcd8cb40fa5`, matching the ratification. The architecture remains defended; no new architectural decision, broader product adoption, production authority or paid operation is inferred.

Read current AGENTS.md and CHATGPT.md, and retrieved applicable review policy, packet readiness, planner investigation, packet design, task execution, artifact quality, verification, Git lifecycle and session continuity standards. The corrective review applies the impact-based method and reuses unaffected pass-01 evidence. The governing source and task evidence is at the frozen candidate unless otherwise stated. Local checkout dirtiness, active linked worktrees, installed packages and actual runtime are not observable from this read-only review; recheck before dispatch. The connector's tool-call limit prevented completing independent reinspection of all migration files and all external pinned dependency internals. This report does not claim those inspections or executable compatibility. It evaluates their precisely assigned and fail-closed construction/proof boundaries using inspected repository interfaces and prior unaffected evidence.

## 2. Corrective closure findings

### D08-E1-IR-H01 | CLOSED at construction contract level

**Scope:** 12 T01/T04 and consumers T02/T03. No change to 10 or 11 required.

Evidence: [NATIVE-PLANNING.md](../NATIVE-PLANNING.md) P2a, P2b transport, P2d; [SLOT-CONSTRUCTION.md](../SLOT-CONSTRUCTION.md) S2/S4a; [12 source map](../2026-11-30--d08-e1-12-native-harness/SOURCE-MAP.md), [task cards](../2026-11-30--d08-e1-12-native-harness/TASKS.md) and [proof](../2026-11-30--d08-e1-12-native-harness/PROOF.md).

Original failure: S4a returned only role UIDs/generations, not a native exec target. Its selected-launch observer could not establish an ordinary disabled seed or cleanup target. Existing ordinary label-selected observations were not a substitute.

The amendment chooses exactly one private observer in Change 12: `observeNativeScope` with private `selectNativeApiTarget`, using S2 raw inventory and S4a only for the selected path. It supplies a concrete in-memory target ABI, explicit failure, and an observed mode rather than a caller-selected privilege. Both paths require current registry/session owner, matching checkout, ports, namespace UID, live Tilt and forwarder incarnations, no pending or conflicting authority. Selected path checks active same-launch handoff and fresh S4a; ordinary path proves disabled templates/serving Pods and current owned web graph without calling selected-only readiness. An old owned RS may persist only at positively observed zero with no residual Pods/endpoints.

The frozen selection predicates cover exact owned Deployment and Service, canonical selectors/labels, observed generation, one current RS and one serving Pod, controller owner chain, no deleting or terminating residuals, all EndpointSlices tied to exact Service UID and exactly one ready serving endpoint with matching Pod name/namespace/UID. The API target retains Deployment and RS generation/UID, Service UID, Pod UID/name, container name/ID, image ID, restart count, runtime generation, mode/launch and process incarnations. Positive image-config digest evidence replaces tag-only matching. No first-Pod or deployment-selected exec shortcut is permitted.

Independent source anchors: [`dev-status.mjs`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a434291a1b3e6870c8a17fef4b99f43b1de0c78b/tools/dev-environments/src/application/dev-status.mjs) exports `DEV_RUNTIME_FRESHNESS_ROLES` as an array, `resolveDevImageConfigIds(image,runCommand)`, `parseRemoteRuntimeObservation(execResult)` and `readinessFromRemoteObservation(roleSpec,observation,evaluate,expectedEnvironmentId)`. The proposed `.find(spec=>spec.role==='api')` and argument order match these interfaces. The actual resolver uses CRI image inspection; the runtime parser refuses unreadable output and evaluator path refuses legacy, concurrent-update and dead-loaded-process observations. [`runtime/status.mjs`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a434291a1b3e6870c8a17fef4b99f43b1de0c78b/tools/dev-environments/runtime/status.mjs) accepts the exact receipt-role, compiled-entry, receipt-dir and environment-id flags. S2's proposed raw inventory return supplies namespace/items, while S4a remains a synchronous roles-only result. The predecessor implementation is not yet proven.

Fresh current-owner and inventory re-observation after the receipt command, before each helper exec, after client-open/immediately before proceed and after ordinary completion make prior observation insufficient on its own. Drift discards read-only results; possible mutation retains uncertainty. No fabricated Pod UID environment field. The deliberately lost target during A5 stop is explicitly isolated: positive original borrower settlement, drain order and same-owner park must substitute for the ordinary postcondition, otherwise uncertainty remains. This is observation/fail-closed custody, not a claim that Kubernetes exec provides an atomic UID-precondition operation or that a future native run cannot experience races.

**Closure reasoning:** the worker has the exact predicates, existing source interfaces, target shape, bounded execution and failure disposition. No new upstream export or architecture choice is left open. T01 injected tests cover both modes and stale, foreign, residual, restarted, replaced and runtime-drift cases; T04 owns the actual orchestration contrast. Native proof is still required.

### D08-E1-IR-H02 | CLOSED at construction contract level

**Scope:** 12 T01–T04. P2a durable receipt, P2b finite operations and cleanup, P2c case order, P2d custody.

Original failure: the packet had neither a closed native revoke operation nor exact identity/receipt transitions, ordered use of the three sessions, or a workable claimed uncertain-seed recovery route.

The amended closed op set is `preflight|seed|verify|expire|revoke|cleanup|fault|http`. Reserved emails and names derive from runId, no arbitrary supplied fixture IDs. Before seed, exact absence is observed and durably recorded. Two native test users and three native logins are sequentially created. Each actual returned token is used privately in a parameterized exact session query; one expected owner row, unique session ID and valid expiry are required. Native signed cookie pairs stay in memory. Receipt contains exact user/session IDs and states but no token/cookie/secret. The immutable scope and identity map, operation UUID, operation kind, session key, phase, compiled helper digest and prior-byte CAS are specified. Exclusive private receipt creation, fsync/readback, atomic replacement and same run/scope check provide custody rather than an authorization grant.

Independent source: [`api-only-auth.ts`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a434291a1b3e6870c8a17fef4b99f43b1de0c78b/tools/api-integration/test/helpers/api-only-auth.ts) uses actual `testUtils()`, strict init wrapper, `saveUser(createUser(...))` and `login({userId})`; its declared login return is Headers + token, not a session ID. The fixture itself is restricted to disposable `offscreen_auth_test`, so only the pattern is reused, not its host. [`identity-persistence/src/auth.ts`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a434291a1b3e6870c8a17fef4b99f43b1de0c78b/packages/identity-persistence/src/auth.ts) establishes separate text session ID and unique token, userId FK, timestamp expiry, unique user email and account FK. The proposed parameterized token lookup resolves the actual distinct identity. It does not rely on a token being the ID.

| Case | Frozen rule |
| --- | --- |
| All three valid | All valid HTTP cases and both retained-shell C2 replacements occur before any expiry or revocation. |
| A1 expiry | Lock exact user/session, require valid known state, update only exact ID+owner to fixed past expiry, row count one, verify and commit; record expired only on positive acknowledgement. Actual captured cookie/tag must return 401. Only positively expired A1 may subsequently be absent through housekeeping. |
| B1 revocation | Exact locked known B1, dependent session references absent, exact ID+owner delete count one, verify absence, commit and acknowledge; actual captured B1 cookie/tag returns 401; row must stay absent. |
| A2 | Retains valid original session for fresh positive proof, fault and disabled restart. No replacement login. |
| Cleanup | Verified disabled restart and complete known receipt, exact two locked users and session census; A2 present, A1 expired or absent, B1 absent, no accounts or extra sessions. Fixed inbound FK inventory and dependent-row checks before deletion; exact guarded delete counts, in-transaction absence, commit and fresh absence check. |
| Lost acknowledgement | Durable intent before proceed, uncertain phase retained; no automatic retry, reconstruction, inferred rollback or destructive cleanup. |
| Complete repeat | Exact read-only absence verification only. |

The receipt stores a pending operation before mutation admission and clears it only after matching positive result plus fresh target evidence. A pre-proceed refusal may retain prior known state; uncertainty after possible effect is not cleared on absence of output. The packet explicitly removes the claim of automatic uncertain-seed recovery, deferring it to separately owner-authorized recovery. This is a safe scope exclusion for the qualification harness, not a waiver of exact known-state cleanup or permission to leave a run classified complete. A run with uncertain custody remains incomplete. Unknown identity recovery must not be improvised by T02 or T04.

The fixed cleanup map explicitly names known inbound references and requires refusal on unknown schema/composite/FK or unexpected dependent row; exact row locks fence concurrent FK insertions. The migration journal at the candidate lists 0000–0024, ending `0024_terminal_player_auth`. The actual auth schema confirms the core cascade relationships. Independent reinspection of every SQL migration's individual FK edge was not completed because the connector call budget was exhausted; the proposed explicit map is not independently certified here as a complete live census. This limitation is contained by mandatory live inventory comparison and refusal before destructive effects, as well as T02/T04 exact guard checks; do not substitute a broad cascade or silently accept new dependencies if the actual inventory differs. The mismatch returns to planner. No successful native cleanup is claimed.

P2c names three closed host callbacks, requires actual nonprefetch RSC request/response and retained-document evidence, and explicitly orders both C2 replacements before A1 expiry and B1 revocation. Same-account replacement is proven by changed tag rather than reused A label. Existing browser-session source exposes actual cookie-header conversion and Playwright contexts. Prior pass-01 actual RSC source inspection is reused; no fresh browser run is claimed. The proof map and T03/T04 now distinguish mutation evidence from a guessed row state.

**Closure reasoning:** the original missing operation, identity mapping, finite transition/order and cleanup decisions are supplied, and the unimplemented recovery capability is explicitly excluded with conservative custody. The child has no authority to invent recovery. T02 compiles the helper, T04 supplies exact injected gate/state/cleanup tests, T03 supplies the case ordering and actual-observation discriminator. Native expiry/revocation and cleanup remain mandatory observed proof.

### D08-E1-IR-H03 | CLOSED at construction contract level

**Scope:** 12 T01/T02/T04 and T03 closed callbacks. P2a capacity, P2b physical connection and frame gate, P2d fault.

Original failure: the previous ordinary one-shot stdin/response protocol could not observe a real opened helper connection and re-evaluate headroom before DB effects.

The correction chooses one host-side two-stage gate with a private fixed read-only SQL snapshot (not a new shared catalog adapter or production privilege). It checks actual owned CNPG Cluster and primary Pod, exact derived tenant DB/role, server version, global/reserved limits, role and database limits, connection counts and exact helper backend incarnation. The host accounts for its observation connection and conservatively for global walsenders. Unlimited role/database limits only when verified -1. Unknown or malformed values refuse. Role login/non-superuser and no reserved-slot use are required.

Independent source: [`dev-sql-catalog-probe.mjs`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a434291a1b3e6870c8a17fef4b99f43b1de0c78b/tools/dev-environments/src/adapters/dev-sql-catalog-probe.mjs) exports a fixed query list and `assertReadOnlyCatalogSql(queries)`; existing route invokes kubectl exact context/namespace/Pod and `psql -U postgres -d postgres -v ON_ERROR_STOP=1 -A -F '|' -c`. A private extra fixed SELECT validated with that exported guard matches the existing interface without extending it. [`infra/platform/postgres/config.mjs`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a434291a1b3e6870c8a17fef4b99f43b1de0c78b/infra/platform/postgres/config.mjs) exports `kind-offscreen-dev`, `offscreen-dev-postgres`, `dev-pg`, declared cap100 and pool2. [`dev-sql-tenant-contract.mjs`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a434291a1b3e6870c8a17fef4b99f43b1de0c78b/tools/dev-environments/src/rendering/dev-sql-tenant-contract.mjs) derives exact `dev_N` and `dev_N_run`, validates identifiers, declares runtime role cap8, pool2, no elevated role membership. These are not actual headroom.

| Stage | Required headroom across global, role and database dimensions |
| --- | --- |
| Before helper connection | >=3: one helper + one potential native borrower + one spare |
| After opened connection | >=2: helper already counted + borrower + spare |

After-open correlation must match exact target role/database/client backend PID plus backend-start microseconds, not merely an increase in total connections. The observer is counted rather than subtracted. This is an instantaneous admission observation, not a guarantee of global reservation against other tenants. Actual hard limits and conservative refusal remain backstops. No limit changes or borrowing capacity from another slot.

The executable wire path is now request -> opened -> proceed/abort -> result/refused/aborted (HTTP has no DB gate). The child first acquires one actual checked-out client and performs read-only identity/schema checks. No auth init, transaction, write or lock before valid proceed. Host re-observes exact target, checks headroom, durably records mutation intent, then sends one correlated proceed or abort. All responses correlate operation ID and artifact digest. Ordinary deadline 30s, opened-to-proceed <=15s, bounded frame sizes and subprocess reads. Fault adds locked and finite observe/terminate/release frames, bounded count and <=10s lock watchdog. Invalid or missing gate before effect, abort or EOF before proceed closes without effect. Any malformed/duplicate frame after a valid proceed must be treated as potentially effected, not an inferred rollback; the existing uncertainty rule supplies that outcome. Killing kubectl alone is not rollback evidence.

Independent DB/API source: [`packages/db/src/database.ts`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a434291a1b3e6870c8a17fef4b99f43b1de0c78b/packages/db/src/database.ts) creates one pg Pool and returns `db: drizzle(pool)` plus managed runtime; [`config.ts`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a434291a1b3e6870c8a17fef4b99f43b1de0c78b/packages/db/src/config.ts) maps DB_POOL_MAX to `max`, permitting 1. Pool construction alone is not a checkout. The chosen `database.db.$client.connect()` path is consistent with existing raw-client use and avoids managed borrower acquisition. [`auth.ts`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a434291a1b3e6870c8a17fef4b99f43b1de0c78b/apps/api/src/modules/auth/auth.ts) consumes `database.db` only, passing it to drizzleAdapter with the actual identity schema; authOptions does not itself start a server. The selected test-only facade uses `drizzle(client)` and a narrowly explicit Database['db'] type assertion, without altering production types or using other facade methods. The real pool retains release/end ownership. No second checkout, pool.query, reconnect or retry. The existing strict testUtils init pattern is compatible with the intended nonserved composition at the repository interface level.

[`tools/api-integration/package.json`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a434291a1b3e6870c8a17fef4b99f43b1de0c78b/tools/api-integration/package.json) declares direct Drizzle 0.45.2, Better Auth 1.7.5 and Playwright 1.63.0; API manifest declares Better Auth and adapter 1.7.5, pg 8.23.0, Drizzle 0.45.2, Nest 12.0.3 and Express 5.2.1. API auth/auth-config exports exist, integration tsconfig NodeNext/rootDir '.'/outDir dist and test/**/*.ts matches helper emission. No relative imports are proposed in copied helper. The actual installed package implementations and compiler were unavailable, so precise client-backed Drizzle/Better Auth runtime compatibility is not independently executed or certified. T02 must compile against the actual pins, and T04 must demonstrate one checked-out client, no pool query or second checkout, no effects/auth init before proceed. A material adapter mismatch stops for planner; no hidden fallback connection. This is a decided implementation path with a focused dependency gate, not delegation of a choice between architectures.

**Closure reasoning:** the missing two-stage physical-connection admission is now executable from the contract. The source interfaces support the selected ownership and transport boundary; actual pinned behavior remains a source/native proof obligation. The corrected harness can refuse safely without claiming a native PASS. T01/T04 cover pre/after-open insufficient capacity, unknown state, correlation, no proceed/effect and lost acknowledgement; T02 owns compile, T04 the integrated injected client/gate proof.

## 3. Change 12 task dispositions and bounded dispatch

| Task | Verdict | Decided source action and proof |
| --- | --- | --- |
| 12 T01 | READY (dependency-gated on 11) | `d08-native-owner.mjs` and its test: exact plan/receipt/scope/target, bounded exec, two capacity observations, mutation intent CAS and failure. `node --test tools/api-integration/scripts/d08-native-owner.test.mjs`; both modes, target drift, insufficient headroom and no proceed/effect. |
| 12 T02 | READY (after T01) | `test/helpers/d08-native-fixture.ts` only: closed operation/frame interface, one checkout and client-backed auth, exact token mapping, expiry/revoke/cleanup guards and fault. `pnpm --filter @offscreen/api-integration build`; compile gate and stop on material adapter mismatch. Behavioral injected proof assigned T04. |
| 12 T03 | READY (after T02) | `d08-native-browser.mjs` and its test: actual native proof driver using closed session callbacks; C2 before consumption, actual expired/revoked 401, retained A2. `node --test tools/api-integration/scripts/d08-native-browser.test.mjs`; no network source test, no fabricated RSC. |
| 12 T04 | READY (after T03) | Runner, runner test and package script: wire predecessor interfaces, existing CLI, seed/park/selected/fault/partial rollout/disabled restart/exact cleanup, uncertainty stop. Joined build and three named source suites; never native entry during source construction. |

Serial order T01 -> T02 -> T03 -> T04 is justified by exact transport/helper/browser ABI and final composition. No child starts another task, acquires live authority, joins Git, changes production, adds provider activity or resolves architecture. Read contract slices and SOURCE-MAP with each card; no need to reload the entire design corpus. Parent verifies predecessor receipts, clean appropriate worktree, exact source target and cross-programme writer collisions before dispatch. Although T01 covers several private custody concerns, the boundaries and failure predicates are decided and the proof is bounded; no new task split is required for readiness. T04 integrates existing chosen operations; not a broad rediscovery assignment.

## 4. Regression and remaining findings

No confirmed new Critical/High blocker in the inspected correction. The exact-Pod observer is private, upstream roles-only S4a unchanged, no extra production auth plugin, DB migration, pool for application traffic, schema, dependency or generic executor. One extra temporary test connection is the already selected native proof resource, with positive admission. P2a/P2b/P2c/P2d align with T01–04 and the proof map. No source change in the corrective commit. Prior 3 Medium and 1 Low remain deferred with their original pass-01 destinations: Web typecheck at 11/acceptance; distinguish actual ingress from normalized/controlled cases at 12; artifact-profile and runtime freshness evidence at 10/12; optional editorial proof cleanup. No reopening as blocking findings. Architecture residuals retain their ratified owners.

Evidence limits are important: no independent full migration FK enumeration, installed dependency internals, local worktrees, native PG privilege/capacity, Kubernetes runtime identity or actual RSC observation. The review is a packet-contract verdict using actual repository-owned interfaces and reuse of unaffected evidence. No actual driver/compiler result is substituted for these. If actual dependency or schema contracts contradict the frozen packet, stop affected dispatch/qualification and return exact evidence to planner. No authority to work around a refusal. In particular do not report uncertain recovery, actual image/compiled runtime proof, connection settlement, partial rollout or cleanup as successful merely because the design specifies a route.

## 5. Full batch disposition and dispatch graph

| Change | Cards | Source predecessors | Verdict |
| --- | ---: | --- | --- |
| D08-E1-01 | 3 | none | READY |
| D08-E1-02 | 3 | none | READY |
| D08-E1-03 | 3 | 01,02 | READY (dependency-gated) |
| D08-E1-04 | 3 | 03 | READY (dependency-gated) |
| D08-E1-05 | 3 | none | READY |
| D08-E1-06 | 3 | 05 | READY (dependency-gated) |
| D08-E1-07 | 3 | none | READY |
| D08-E1-08 | 3 | 07 | READY (dependency-gated) |
| D08-E1-09 | 3 | 07 | READY (dependency-gated) |
| D08-E1-10 | 4 | 08,09 | READY (dependency-gated) |
| D08-E1-11 | 2 | 04,06,10 | READY (dependency-gated) |
| D08-E1-12 | 4 | 11 | READY (dependency-gated) |

37 total cards; 33 unaffected prior dispositions reused, four corrected cards reviewed. Four initial candidates (01/02/05/07); eight dependent. No new edge to 10/11. First eligible wave after explicit commission: 01,02,05,07, subject to actual disjoint writer/worktree verification. 03 after 01+02; 04 after 03; 06 after 05; 08/09 after 07; 10 after 08+09; 11 after 04+06+10; 12 after 11. No actual launch is authorized by this report. Target `implementation/authenticated-api-web-integration`; individual isolated Change branches and serialized joins only on later commission. Group register still says correction pending; this verdict is supplied for custodian persistence and reconciliation, not remote mutation.

## 6. G0–G7 corrective committee summary

| Gate | 01–11 | 12 corrective disposition |
| --- | --- | --- |
| G0 authority | PASS (reused) | PASS for review identity/ratification; execution NOT AUTHORIZED |
| G1 source truth | PASS (reused) | PASS for inspected repository interface and packet mapping; installed/runtime and full migration census evidence limited as above |
| G2 decisions closed | PASS (reused) | PASS: target, receipt, session transitions, finite admission and uncertainty route settled |
| G3 bounded context | PASS (reused) | PASS: four actual cards and P2 slices, explicit ABI, paths and proof |
| G4 parent dispatch | PASS (reused) | PASS subject to explicit commission and actual predecessor receipts |
| G5 dependencies | PASS (reused) | PASS: private target seam, no Change 10 ABI extension; same graph |
| G6 proof ownership | PASS (reused) | PASS for assignment, all executable results NOT RUN |
| G7 cost/closure | PASS (reused) | PASS: finite serial tasks, assigned focused tests, no broad audit or invented recovery |

These are planning review dispositions, not a claim of executed software tests. The external pinned implementation and full migration census limitations are expressly retained; no live verification can be inferred from source evidence.

## 7. Retained proof and acceptance boundaries

- Changes 01–10: assigned focused source checks and receipts before dependent dispatch. 11: actual compiled/installed API composition, raw transport, source Web and driver tests, legacy guards; no fake dev-slot Next server or claim of actual ingress from controlled transport. Check actual declared pins and stop mismatches. Web typecheck remains prior deferred assurance at appropriate consolidated boundary.
- 12: dependency build if needed (`pnpm exec turbo run build --filter=@offscreen/api-integration^...`), `pnpm --filter @offscreen/api-integration build`, and `node --test tools/api-integration/scripts/d08-native-owner.test.mjs tools/api-integration/scripts/d08-native-browser.test.mjs tools/api-integration/scripts/d08-native.test.mjs`. All NOT RUN. Compile and injected tests prove source/transport predicates only, never live session or DB behavior.
- Native A2 ingress/C2 and A4: actual selected slot, real cookie/session/tag and HTTP/browser/SSR ingress, both real retained-shell replacements, actual expiration/revocation contrast, verified disabled ordinary legacy path; no controlled/synthetic substitute. A5: real backend/capacity observation, exact blocker and borrower identity, termination/settlement, valid A2 recovery, actual drain before DB close, observed partial rollout and disabled quiescence, exact cleanup and absence. Actual headroom/privileges/timing may refuse; no widening, escalation, foreign resources, forced deletion or success inference. The native entry requires separate exact SHA/slot/operation authorization. All native proof NOT RUN.
- Existing private operator 0/26 and legacy Next C2 remain outstanding; D07/M1 selected-path adoption remains gated. No real OAuth, production, release or hostile-tenancy certification. Any uncertain seed/session/fault/cleanup requires separately owner-authorized recovery; native completion must remain blocked until custody is resolved. Do not erase receipts or retry blindly.
- This review performed GitHub read-only inspection and comparison only. No repository mutation, branch creation, code implementation, compile, test execution, cluster command, database operation, provider call or spend. Local state and full installed evidence remain unobserved. No new architectural decision or permission granted.

**Final SHA-bound receipt:** `a434291a1b3e6870c8a17fef4b99f43b1de0c78b`, observed main `410edccc8b91853f9cc0c6ca9bf1a350bc57abae`. **READY: 12/12 Changes, all 37 card dispositions (33 reused, four corrective); H01–H03 closed at packet-contract level.** No new confirmed material blocker. Construction readiness is not implementation commission, source integration, native qualification or owner acceptance. Persist unchanged at `work/changes/open/authenticated-api-web-integration/readiness/pass-02.md` and reconcile the operational register through the authorized custodian.
