# Library and Workbench

**Status:** E1 architecture independently DEFENDED and owner-ratified `569841a32c7db72fb5f033e7d5916f56961b9d35`, 2026-11-30. README-only workspace at promotion baseline `32ee651bc613bbf97fcad23a767c288d614f74cc`; no implementation, migration, production wiring or D02 qualification yet. [Owner decision](../../../work/designs/open/library-and-workbench/OWNER-ACCEPTANCE.md) · [construction](../../../work/changes/open/library-and-workbench/README.md).

**Owns:** [selected contract](CONTRACT.md) and [physical schema](SCHEMA.md): independently governed collections, captured exact roots and mounts, sparse historical membership, scoped access, private staged mutations, bounded recoverable effects, exact sealing and SQL-only prepared adoption. One package `@offscreen/library`, `./contracts`, `./server`, `./persistence`; no new service. D01 owns immutable revision bytes, D04 the campaign selector, D05 creative/context decisions, D06 invocation/runtime custody. Legacy lane remains unchanged. [Canonical technical boundary](../../../docs/technical/storyteller/canonical-documents-and-packages.md#library-and-workbench-e1). No provider calls, customer data, actual production adapter or app/API activation in E1.

## Durable deferred findings and integration holds

| Finding | Owner, disposition and trigger |
| --- | --- |
| LIB-E1-AC-M01 | Here and Library technical owner: linear roots only; before actual forks decide membership representation and preserve exact historical meaning. |
| LIB-E1-AC-M02 | Here / D05/D06: aggregate preparation workload and cancellation; before real mission integration bound total evidence/reads and settle cooperative cancellation. |
| LIB-E1-AC-M03 | Here / D01 lifecycle: conservative retained charges and physical dependencies; no reclaim until reachability, private/in-flight/export refs and anchors proven. |
| LIB-E1-AC-M04 | Construction shared custody and Workbench: explicitly settle exhausted effect, pending pointer and quarantine disposition, without new origin or stale eligibility. |
| LIB-E1-AC-M05 | Construction and LIB-A6: bound external fixture admission incl failed/losing keys, rows and receipts; no duplicate charge/refund or unbounded replay. |
| LIB-E1-AC-L01 | Promotion: historical checkpoints retained as provenance, not competing selected contracts. |
| LIB-E1-AC-L02 | Promotion/construction: no E1 reissue/regrant; names illustrative except pinned ABI and reserved semantics. |

R01 funded profile (D05/D06/D07); R02 opening/issuer (D04); R03 actual eligibility and recovery (D04/D06); R04 actual evidence/body/result (D05/D06/D04); R05 deployment/role/combined resource proof (D04/D06/D07/D08/D09). [Frozen reconciliation](https://github.com/DenisSkulovic/offscreen-rpg/blob/32ee651bc613bbf97fcad23a767c288d614f74cc/work/designs/open/library-and-workbench/RECONCILIATION.md). Fixture authority is not production authority; real integration must reconcile actual counterpart source/contract drift and prove joined paths. No automatic successor commission. All LIB-A1–A8 NOT RUN; [proof owner](../../../work/changes/open/library-and-workbench/PROOF.md).

## Persistence source navigation

Drizzle table definitions live under `src/persistence/` in five responsibility modules plus shared primitives. Import paths for package consumers stay on `./persistence` and the internal `schema.ts` barrel, which re-exports all twenty production tables in stable order.

| Module | Tables |
| --- | --- |
| `collections.ts` | scope, collection, root, member slot/version, release |
| `attachments.ts` | attachment set, attachment, grant |
| `workbench.ts` | stage, mutation, artifact version, active artifact |
| `publication.ts` | seal, preparation, adoption |
| `preparations.ts` | fixture budget, opening/reference preparation, budget charge |

`schema-primitives.ts` holds shared bounds and the `text COLLATE "C"` column helper; it is not re-exported from `schema.ts` or `index.ts`.
