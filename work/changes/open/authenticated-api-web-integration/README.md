# Authenticated API & Web Integration E1 | proposed construction batch

**Standing:** owner-ratified `eaa59a7a5f9b4115a1289283255fab1fb45142a5`, [pass-02](../../../designs/open/authenticated-api-web-integration/committee/pass-02.md) DEFENDED and [owner decision](../../../designs/open/authenticated-api-web-integration/OWNER-ACCEPTANCE.md). Source planning base `c8820f03cc2f787932faf0f8cec1ee6c07b41427` (`main`); canonical promotion accompanies this candidate. **12 proposed Changes / 34 draft task cards.** No independent readiness, implementation commission, source or native proof. Draft cards are not dispatchable until planner ABI/source/test-route audit is completed and independent readiness passes. [Construction contract](CONSTRUCTION.md). [Canonical proof](../../../../docs/technical/platform/verification-programmes.md#d08-authenticated-application-integration-e1).

## Construction graph

| ID | Lasting source outcome | Source predecessors | Cards | Status |
| --- | --- | --- | ---: | --- |
| [D08-E1-01](2026-11-30--d08-e1-01-api-wire/CHANGE.md) | Literal route policy, detached credential capture, fixture codec and native fixed writer | none | 3 | Proposed; planner audit pending |
| [D08-E1-02](2026-11-30--d08-e1-02-native-player/CHANGE.md) | Shared native proof extraction and fail-closed runtime binding | none | 3 | Proposed; planner audit pending |
| [D08-E1-03](2026-11-30--d08-e1-03-request-custody/CHANGE.md) | Exact per-request receiver/permit/settlement chain | 01, 02 | 3 | Proposed; planner audit pending |
| [D08-E1-04](2026-11-30--d08-e1-04-api-composition/CHANGE.md) | Explicit module and existing host shutdown ownership | 03 | 3 | Proposed; planner audit pending |
| [D08-E1-05](2026-11-30--d08-e1-05-web-wire/CHANGE.md) | Strict profile, route and bounded response contract | none | 3 | Proposed; planner audit pending |
| [D08-E1-06](2026-11-30--d08-e1-06-web-consumer/CHANGE.md) | Browser/SSR owner-bound proof page | 05 | 3 | Proposed; planner audit pending |
| [D08-E1-07](2026-11-30--d08-e1-07-slot-custody-record/CHANGE.md) | Strict launch selection, durable session metadata and frozen file codecs | none | 3 | Proposed; planner audit pending |
| [D08-E1-08](2026-11-30--d08-e1-08-slot-zero-barrier/CHANGE.md) | Owned positive quiescence and disabled-template CAS | 07 | 3 | Proposed; planner audit pending |
| [D08-E1-09](2026-11-30--d08-e1-09-slot-render/CHANGE.md) | Frozen launch rendering and disabled cold baseline | 07 | 3 | Proposed; planner audit pending |
| [D08-E1-10](2026-11-30--d08-e1-10-slot-lifecycle/CHANGE.md) | Existing DER launch/park/recovery integrates positive enable and revoke | 08, 09 | 3 | Proposed; planner audit pending |
| [D08-E1-11](2026-11-30--d08-e1-11-joint-source-proof/CHANGE.md) | Compiled cross-owner and transport/driver integration proof | 04, 06, 10 | 2 | Proposed; planner audit pending |
| [D08-E1-12](2026-11-30--d08-e1-12-native-harness/CHANGE.md) | Maintained explicitly authorized native qualification route | 11 | 2 | Proposed; planner audit pending |

Target `implementation/authenticated-api-web-integration`, create from verified main with accepted design and readiness packets only on later explicit commission. Each Change has its own `change/d08-e1-NN-<slug>` linked worktree, joins only recorded Design target with existing serialized join lock. No queue change or auto-next commission. Cards serial within Change; 01, 02, 05, 07 independent by writes, once readiness/commission permits; 03 after 01+02, 04 after 03; 06 after 05; 08 and 09 after 07, 10 after both; 11 joins 04/06/10; 12 after 11. 08 reads startup/renderer paths written by 09 but consumes frozen baseline interface, not their unlanded implementation; reconcile same target before join. No write overlap between those two. Cross-Design collisions: API app/identity/provider bootstrap, web route/profile and session transport, dev lifecycle/renderer and workload chart are shared across programmes; inspect actual active refs/worktrees and coordinate serialized affected writes. No concurrent generated/build artifacts in same worktree. No separate architecture approval between independent source edges.

## Proof and integration boundaries

01–10 source postconditions and their assigned focused offline tests; pending joint acceptance explicitly permitted on isolated Design branch only. No incomplete enabled composition or live slot. 11 owns joint compiled/installed dependency and legacy regression proof D08-A1–A3; 12 owns maintained native harness source, not native run. D08-A4/A5 actual session/DB/browser/C2/slot activation and recovery require separate owned-slot permission and evidence. Native adoption, main integration and source acceptance remain distinct. If a later explicitly authorized inactive source acceptance occurs, D07/M1 remains gated on actual selected path proof. Existing private operator 0/26 and Next C2 remain outstanding, not waived. No broad test swarm or provider/spend. No global barrier for other designs.

## Planner completion before readiness submission

Current batch is source-grounded proposed decomposition and draft cards, not the finished implementation-ready packet. Close the following in planner session, not by delegating investigation to workers:

- Exact internal API TS ABI and request-context ownership, config environment mapping from actual dev chart (API existing slot/namespace fields), exact request-event cleanup state and startup fallback call order; paper-execute 01–04 against actual compile/test import paths.
- Browser/SSR strict response ABI and shared owner retirement bridge, actual Next profile/config/matcher and private page behavior including disabled page and response bounds; exact focused test files/commands and existing owner fixture mapping.
- Environment codec canonical serialization, file/permission/atomic readback implementation, pendingSpawn restoration/forward/publication exact caller inventory, zero-barrier live adapter command/UID/RV/selector/ReplicaSet status mapping, lease/release idempotence; actual render and cold-start call path, existing inventory/operation lock and tests. Do not let executor decide a recovery contract. Validate positive ordinary no-selection path and default/optional role regressions.
- Native qualification harness exact maintained entrypoint, test-owned session creation/cookie transfer, permitted owned fault controls, actual C2 observed-request discriminator and cleanup/proof receipt. No arbitrary live mutation or implied native execution. A precise future harness is not a dependency readiness blocker; an unresolved actual harness/permission contract remains with planner.

No new architectural decision is reopened. If any mapping contradicts the selected architecture, stop affected scope and return exact evidence for owner/design decision. Preserve all six deferred findings and their promoted owners; no extra Changes merely for them. Recheck D04/D06/D09/D07 seams at real binding, not global ratification handshake.
