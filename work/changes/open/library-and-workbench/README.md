# Library and Workbench E1 | proposed construction batch

**Standing:** Architecture owner-ratified `569841a32c7db72fb5f033e7d5916f56961b9d35`; verified main `32ee651bc613bbf97fcad23a767c288d614f74cc`; [owner decision](../../../designs/open/library-and-workbench/OWNER-ACCEPTANCE.md). Canonical [contract](../../../../packages/domain/library/CONTRACT.md) and [schema](../../../../packages/domain/library/SCHEMA.md). 12 proposed Changes, 43 bounded task cards. Independent implementation-readiness review pending; none commissioned. D01 accepted source `c9216b2cd91ca466f033334b61a69f89b960ec99`, DV-A1–A7 PASS including native; current main has actual exports. D02 all executable proof NOT RUN.

## Construction graph

| ID | Lasting source outcome | Source predecessors | Cards |
| --- | --- | --- | ---: |
| [LIB-E1-01](2026-11-30--lib-e1-01-package-contracts/CHANGE.md) | Three explicit package entry points; portable validated identity/knowledge/Workbench DTOs; exact domain commitments and golden vectors. | none | 4 |
| [LIB-E1-02](2026-11-30--lib-e1-02-persistence/CHANGE.md) | Exact 20-table D02 schema, explicit registry identity, additive reviewed migration/journal/snapshot. | 01 | 4 |
| [LIB-E1-03](2026-11-30--lib-e1-03-transaction-custody/CHANGE.md) | Mandatory authority ABI, registered managed policies, exact budget and scope binding, bounded permit/recovery transitions. | 01, 02 | 4 |
| [LIB-E1-04](2026-11-30--lib-e1-04-reference-releases/CHANGE.md) | Trusted authored genesis/successor/revocation with durable scoped preparation and admission. | 03 | 4 |
| [LIB-E1-05](2026-11-30--lib-e1-05-opening-admission/CHANGE.md) | Durable original opening scope and dual charge; SQL-only verification and one stage per admitted operation. | 03, 04 | 4 |
| [LIB-E1-06](2026-11-30--lib-e1-06-navigation/CHANGE.md) | Bounded list/browse/find/read/compare and private artifact inspection with exact selected membership and post-I/O authorization. | 03, 05 | 4 |
| [LIB-E1-07](2026-11-30--lib-e1-07-workbench-mutation/CHANGE.md) | Exact issued invocation, original pending custody, private versions/pointers and monotonic fencing. | 03, 05, 06 | 4 |
| [LIB-E1-08](2026-11-30--lib-e1-08-seal/CHANGE.md) | Body-bound sealed exact selected candidates and evidence, no scratch or later edit. | 07 | 2 |
| [LIB-E1-09](2026-11-30--lib-e1-09-prepared-adoption/CHANGE.md) | One reserved passage/root preparation and transaction-local sparse root/adoption writes with exact result binding. | 05, 07, 08 | 3 |
| [LIB-E1-10](2026-11-30--lib-e1-10-fixture-authority/CHANGE.md) | Test-only bounded authoritative tables, exact intent/invocation/consultation/body/result bindings and atomic selector caller. | 03, 05, 06, 07, 08, 09 | 4 |
| [LIB-E1-11](2026-11-30--lib-e1-11-joint-offline/CHANGE.md) | Maintained offline tests on exact joined source with package graph, migration and pure invariant proof. | 01, 02, 03, 04, 05, 06, 07, 08, 09, 10 | 2 |
| [LIB-E1-12](2026-11-30--lib-e1-12-native-harness/CHANGE.md) | Executable owned-target-only SQL/storage/restart and stress proof route for LIB-A2–A8; no live execution commission. | 10, 11 | 4 |

Group target `implementation/library-and-workbench`, only on explicit later commission. Each Change has own isolated branch/worktree. Serial children within Change. After 03, 04 can proceed independently of other neighboring Designs; local graph is ordered by shared source ownership and fixture dependency, not global sequence. 05–09 are deliberately bounded around shared files/transaction interfaces; no unsafe incomplete source exposed in production. 10–12 assemble fixture, offline proof and maintained native harness. Shared lockfile/registry/journal/DB telemetry serialized across Designs; resolve latest integration before join. No new queue or auto-next commission. No full production runtime or live qualification in construction commission. Native proof and cleanup exact target permission separate.

Read [CONSTRUCTION](CONSTRUCTION.md) for shared implementation choices; [SOURCE-MAP](SOURCE-MAP.md) for actual baseline and dependency boundaries; [PROOF](PROOF.md) for acceptance obligations. Every task has source/contract anchors, write ownership, decided edit, assigned check and stop. All proposed, not READY. Before submitting full readiness, independently verify exact source closure, generated migration shape, compiled test route, pinned S3/Smithy constructor and body settlement, native harness feasibility and actual task cards. No architecture reopening for ordinary seams; real D04/D05/D06/D03 integration held at affected paths only. M04 conservative disposition and M05 fixture count/cap are specified; other findings retained in package README.

## Proof schedule

- 01–09 implement actual D02 package, no consumer activation. Offline tests only at assigned boundaries; SQL/native proof deferred.
- 10 builds private fixture authority and exact compiled route; 11 joins and proves offline source closure/registry/negative contracts.
- 12 constructs maintained native harness. Separate owner/acceptance lead runs LIB-A2–A8 on owned target after source joins and explicit permission, records exact revision, actual results and cleanup. No production qualification or playable milestone inferred.

## Readiness boundary

This is the initial construction packet candidate, not an independent verdict. Recheck actual integration HEAD and uncommitted/shared work locally; verify exact native guard/runner ABI and resource plan before commissioning affected source or native proof. Independent readiness must classify all material findings and preserve dependency-gated work. No implementation permission is supplied by this group.
