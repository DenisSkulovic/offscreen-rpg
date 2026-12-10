# OBS-06 | Focused corrective readiness confirmation

## Review binding

- Repository: `DenisSkulovic/offscreen-rpg`; integration branch: `main`.
- Candidate and observed published HEAD: `cf5822108490a7d6f3b2ce5c8dae267ce176c673`.
- Original independently reviewed candidate: `400ccefe8ff0d69314adf2682ccc45d2c7ad2a4a` ([READINESS.md](plan-review-01.md), preserved).
- Revised CHANGE blob `dc81b5dd0982306848157000c61b11f7d6c4f468`; TASKS blob `67c0796aa610b67edfe304ff7abc3c82c8945d40`.
- Scope: H01, H03, H04, H05 only; H02 accepted previously and not reopened. Current AGENTS.md, CHATGPT.md, readiness review, review policy, architecture boundaries, code quality and session rules applied. Published source inspection only; local worktrees and native services not observed.
- Verdict: **REVISE (PLANNER-BLOCKED, one residual High: H03 real restart/retry/replay boundary)**. Not commissioned. R1–R5 NOT RUN. No runtime, browser, native experiment, provider, or protected-data operation performed.

## Corrective confirmation

| Finding | Disposition | Source-grounded conclusion |
| --- | --- | --- |
| H01 | CLOSED at plan level | Two PostgreSQL instances preserve separate Usage domains and avoid fixed database-role collisions. `packages/commerce/usage/src/operations.ts` open-live lane restriction and `db/queries.ts` unresolved-effect gate remain intact. Existing Story Play PostgreSQL/admission harnesses capture independent URLs and cleanup. `apps/worker/src/roles/story-play.ts` captures database settings before awaiting initialization; per-role DB, native Temporal client/worker and tracing composition. Distinct environments avoid the reconcile schedule collision. Actual mission association without local live permission is refused by Story Play writing authority before reservation/send; ordinary DB sponsorship does not imply mission authorization. No production bypass. |
| H02 | PRESERVED | Previous plan-level acceptance; no fresh proof claim. |
| H03 | PARTIALLY CLOSED; HIGH remains | Real two-Worker native overlap in one Node process across independent financial/Temporal domains is credible. Actual scripted transport permits asynchronous invocation, with a deterministic cross-domain barrier. W6-11 remains serial per lane, with held case last and disposal before healthy/fault scenarios. Dedicated ordinary Playwright route and narrow test-only Worker inputs preserve H02. However T03d still lacks the original review's required discriminating real restart/retry/replay boundary (below). |
| H04 | CLOSED at plan level | Separate clean committed native checkout at coherent candidate; private launcher custody excluded. Existing `packages/domain/story-play/test/integration/durable/run-traced-tree.sh` clean/ignored checks, read-only mount, env isolation, network-none retained; proposed closed selectors traced-tree, ordinary-live, ordinary-scripted, live-finality, finality-regression, with exact compiled targets; unknown/extra arguments rejected. No accepted connected-tree rerun. Bounded exact owned container cleanup; wedged daemon is an explicit limitation, not a claimed successful cleanup. |
| H05 | CLOSED at plan level | Actual affected-file baselines confirmed; forecast replacements, additions, deletions, final file sizes and rationale are given. No new production runtime/dependency surface, new orchestration framework or duplicated stack. Actual implementation delta still to be measured at closure. |

## Residual H03 (High): T03b/d real interruption and recovery witness

Original readiness demanded binding `stack.restart`/kill to a discriminating durable boundary and native history (actual retry/replay, not an idle graceful restart). The corresponding T03d sentence is unchanged between the reviewed and corrected candidates:

> Use real Worker restart with retained history (`Stack.restart`, existing durable recovery cases) and a bounded retry; preserve replay behavior, no duplicate durable tool effects, settlements or publications.

T03b now sensibly requires script selection from durable tool/history inputs rather than a volatile call counter. It does not specify when the first Worker is terminated. `apps/web/e2e/support/stack.ts::restart` sends SIGTERM and starts the managed process; `apps/web/e2e/support/processes.ts::ManagedProcess.kill` waits for exit with bounded escalation. Existing durable `recovery.integration.ts::coldWriter` cases 7/8 exercise fresh tool execution contexts and recovery/failed read, not the native process interruption required here. A completed workflow followed by a restart, or a graceful drain followed by unrelated work, is not this witness. The packet leaves the actual interruption/retry boundary for the executor to invent. R2's established proof obligation is therefore not yet fully bound.

Required planner correction: choose one reproducible observable durable boundary on a funded unheld scenario, specify the stop/kill trigger and expected native history events/actual replacement execution, preserve the workflow identity and compare the authoritative effect/settlement/publication state before and after. Require a bounded failure if the intended interruption/retry/replay does not occur. Keep deliberate unresolved-dispatch cases held and isolated; do not make a financially held lane healthy to pass recovery. Reuse existing controls and native history; no production hooks, new orchestration, new architecture defense, or broad experiment. Bind the existing `buildWorkspace("ordinary")` preparation before the first `startStack(...,{build:false})`: `createStackDatabase` loads compiled Usage test fixtures, and a production Turbo build alone does not compile them. This is a local execution-binding correction within H03, not an independent High finding.

## Footprint and structure (H05)

Physical baseline lines independently counted at the candidate for affected existing executable files. Forecast from revised CHANGE (not implementation evidence):

| Area | Baseline | Add | Delete | Net | Forecast final |
| --- | ---: | ---: | ---: | ---: | ---: |
| Worker proof | 0 | 294 | 0 | +294 | 294 |
| Story Play durable tests/runner | 2374 | 69 | 51 | +18 | 2392 |
| W6-11 test support/spec | 889 | 253 | 0 | +253 | 1142 |
| Observability/Models tests | 1635 | 42 | 14 | +28 | 1663 |
| Total affected executable files | 4898 | 658 | 65 | +593 | 5491 |

Existing file baselines by the same groups: 758/523/298/468/108/219; 423/174/292; 1104/531. Five new test/proof files and eleven existing executable files in the forecast. Replacing the duplicate contradictory live-finality request and replacing the single fixed runner invocation with a closed selector are actual planned replacements. Growth is localized to missing witnesses; no production runtime growth is planned. Existing large files and the justification for changes are documented. Final measured file sizes, gross additions/removals, retained complexity and structural assessment still required, especially if the remaining binding needs a fixture edit. This confirmation is not permission for additional unbounded growth.

## Focused G0–G7 disposition

| Gate | Result | Basis |
| --- | --- | --- |
| G0 | PASS for published binding; local preflight UNVERIFIED | Exact main/candidate, current repository governance and scope; local state not accessible. |
| G1 | PARTIAL / BLOCKED | Financial, native concurrency and custody source claims supported; restart method does not itself witness interrupted execution. |
| G2 | BLOCKED for H03 | Observable recovery trigger and proof criterion not chosen. Other corrected decisions closed. |
| G3 | BLOCKED for T03b/d | Executor would still need to choose the discriminating restart witness; bind ordinary fixture build preparation. |
| G4 | BLOCKED | No named joint qualification commission released. |
| G5 | PASS for corrected dependency and concurrency arrangement | Native pair separate domains; ordinary cases serial; held disposal and cleanup retained. |
| G6 | BLOCKED for R2 | Actual recovery continuity remains insufficiently specified. H02 and all prior accepted evidence preserved. |
| G7 | PASS at plan level for H05 | Replacement-first baseline verified; implementation footprint remains an explicit closure obligation. |

This is a focused confirmation, not a repetition of unaffected gates, architecture defense or accepted native experiments. No R1–R5 result, release or Boundary B authorization. No production source/dependency/migration edits. Deferred prior limitations remain as recorded. No new independent blockers found in H01, H04, H05 or the independent-domain concurrency correction. Return only the residual T03b/d correction for focused confirmation; then, if resolved, release immediate named qualification commission subject to existing owner authority and local preflight. Do not send another full review or mechanism experiment.
