# D04 E1 | implementation construction register

**Corrective planning candidate; owner-ratified architecture, Pass 01 PARTIAL READY; focused Pass 02 pending.** [Pass 01](readiness/pass-01.md) · [Author correction](readiness/corrective-pass-01.md). `d393d956244753659401d019780fb7005a36d4c4`, [owner acceptance](../../../designs/open/campaign-scene-authority/OWNER-ACCEPTANCE.md), [Pass 03](../../../designs/open/campaign-scene-authority/committee/pass-03.md). Planning main `63b593469dcb47fbbb4962308df94767f7e1c618`. Target `implementation/campaign-scene-authority` on later explicit commission, from verified current main containing reviewed packets. One separate branch/worktree per Change. No branch or commission created by planning. [Permanent contract](../../../../packages/domain/campaign-authority/README.md) · [Construction](CONSTRUCTION.md) · [Source map](SOURCE-MAP.md) · [Proof](PROOF.md).

## DAG and source ownership

All 20 Changes / 47 task cards remain uncommissioned. Pass 01: 13 independently Ready/dependency-gated unchanged; 05,12,13,16,18,19,20 corrected for H01–H04 and await focused independent re-review; M01 deferred. numeric predecessors are D04-E1-NN. Parent dispatch one Change and one bounded child at a time by default. Dependency edges are source contracts; do not confuse acceptance with source readiness. Independent ready Changes may construct in parallel only on separate worktrees, verified source predecessors, disjoint files/generated artifacts and resource authority. No automatic successor commission. All actual P01–P07 pending, regardless of source joins.

| Change | Outcome | Source predecessors | Tasks | Proof |
| --- | --- | --- | ---: | --- |
| [D04-E1-01](2026-12-01--d04-e1-01-package-commands/CHANGE.md) | Private package and exact request codec | Root | 2 | P01 |
| [D04-E1-02](2026-12-01--d04-e1-02-read-contracts/CHANGE.md) | Exact receipt and reader DTO contracts | 01 | 2 | P01/P03/P05 |
| [D04-E1-03](2026-12-01--d04-e1-03-server-codecs/CHANGE.md) | Trusted exact tuple and bounded row codecs | 02 | 3 | P01 |
| [D04-E1-04](2026-12-01--d04-e1-04-permanent-schema/CHANGE.md) | Three permanent relation declarations | 01 | 1 | P02 |
| [D04-E1-05](2026-12-01--d04-e1-05-registry-migration/CHANGE.md) | Register and generate provisional D04 migration; canonical custody §2.1 | 04 | 2 | P02/P07 |
| [D04-E1-06](2026-12-01--d04-e1-06-authority-kernel/CHANGE.md) | Trusted actor, transaction and binding kernel | 03, 04 | 3 | P02/P03/P06/P07 |
| [D04-E1-07](2026-12-01--d04-e1-07-fixture-foundation/CHANGE.md) | Test-only SQL fixture, membership and origin | 06 | 4 | P01/P02/P05/P07 |
| [D04-E1-08](2026-12-01--d04-e1-08-fixture-admission/CHANGE.md) | Fixture permission, budget, opening prep and stage | 07 | 3 | P02/P03/P05 |
| [D04-E1-09](2026-12-01--d04-e1-09-command-admission/CHANGE.md) | Owner-key reservation, opening driving and decision admission | 08 | 3 | P02/P03 |
| [D04-E1-10](2026-12-01--d04-e1-10-transition-evidence/CHANGE.md) | Start, bind, classified mark and durable terminal evidence | 07 | 2 | P02/P06/P07 |
| [D04-E1-11](2026-12-01--d04-e1-11-dispatch-settlement/CHANGE.md) | One-use SQL-only invocation, dispatch and settlement | 07, 10 | 2 | P06/P07 |
| [D04-E1-12](2026-12-01--d04-e1-12-result-adoption/CHANGE.md) | Saved result, ordinary/private locked preparation and caller-transaction adoption | 07, 11 | 2 | P04/P05 |
| [D04-E1-13](2026-12-01--d04-e1-13-recovery-publication/CHANGE.md) | Bounded recovery including distinct authorized preparation and atomic publication | 09, 10, 12 | 3 | P04/P06/P07 |
| [D04-E1-14](2026-12-01--d04-e1-14-authorized-reads/CHANGE.md) | Current, history, collection and exact historical membership | 09, 12 | 2 | P03/P05/P07 |
| [D04-E1-15](2026-12-01--d04-e1-15-closed-composition/CHANGE.md) | Assemble component service and private test host | 08, 09, 10, 11, 12, 13, 14 | 2 | P01–P07 |
| [D04-E1-16](2026-12-01--d04-e1-16-native-harness/CHANGE.md) | Guarded PostgreSQL setup, populated upgrade and real query/IPC faults | 05, 15 | 3 | P02–P07 |
| [D04-E1-17](2026-12-01--d04-e1-17-offline-qualification/CHANGE.md) | Compiled contracts, exact fixtures and registry isolation evidence | 05, 15 | 2 | P01/source P07 |
| [D04-E1-18](2026-12-01--d04-e1-18-admission-proof/CHANGE.md) | Native populated upgrade/catalog, admission and contention scenarios | 16, 17 | 2 | P02/P03 |
| [D04-E1-19](2026-12-01--d04-e1-19-publication-proof/CHANGE.md) | Native atomic publication, recovery preparation and history scenarios | 16, 17 | 2 | P04/P05 |
| [D04-E1-20](2026-12-01--d04-e1-20-custody-proof/CHANGE.md) | Native dispatch, terminal, recovery preparation/consume custody scenarios | 16, 17 | 2 | P06/P07 |

01 first, then 02/04 independently; 03 follows 02, 05 follows 04; kernel 06 requires both 03/04. Registry 05 is not a dependency of core construction. Fixture foundation 07 enables 08 and 10; admission 09 requires 08; dispatch 11 requires 10; result 12 after 11; publication 13 and reads 14 can be separate worktrees after their own edges, not shared writers. 15 joins closed composition. 16 guarded harness and 17 offline qualification may proceed separately. 18–20 have distinct scenario source files; native runs require separate exclusive targets and operator authorization. Parent serialize within Change. No two writers to one file or build output. Cross-Design registry/journal/snapshot and pnpm-lock writes serialized; 05 generates only provisional suffix, integration custodian reconciles actual main prefix and regenerates if necessary (§2.1); changed bytes invalidate affected proof. 12 private locked helper -> 13 recovery wrapper, no 12 file writer in 13. 16 selected test-local query matcher/IPC and prefix-to-full setup -> 18–20 explicit fault/trace schedules. No new dependency on other Designs, no changed edges. Core/fixture port integration may be incomplete on isolated branch until 15; no exposed host.

Final selected component acceptance at exact integrated code revision: P01 actual compiled tests and P02–P07 native evidence, cleanup after separate owner authorization. G01/G02/P08/P09 held. No actual product activation. After correction publication, focused independent Pass 02 inspects exact candidate and H01–H04 affected routes only; preserve 13 unaffected dispositions and deferred M01. Then explicit commission of approved source Changes, not native run/spend.
