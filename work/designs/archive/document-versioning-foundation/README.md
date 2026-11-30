# FPC-D01 | Document Versioning Foundation E1

**Standing:** CLOSED, Owner-accepted 2026-11-30; all seven DV-A1–A7 gates PASS at `c9216b2cd91ca466f033334b61a69f89b960ec99`; cleanup PASS. No app adoption, legacy migration or production scale/HA claim. [Original architecture committee](committee/pass-01.md); [retired implementation record](implementation-record/README.md); [owner acceptance](OWNER-ACCEPTANCE.md); [qualification evidence](../../../../evidence/runs/2026-11-30-document-versioning-e1.md). Ratified architecture `47fed995d1675d039b637aa99e9c4f26d63b614c`; seven Medium and one Low architecture dispositions retained in the permanent package owner. Implementation branch `implementation/document-versioning-foundation`; accepted source `c9216b2cd91ca466f033334b61a69f89b960ec99`. Archived dossier provenance; no new commission.

**Posture:** clean-slate generic revision model; evolutionary reuse of physical immutable object transport and sound legacy patterns. No cutover or conversion of legacy history in E1. New package at existing candidate `packages/foundation/document-versioning`, identity `@offscreen/document-versioning`. Old package and all existing consumers continue unchanged.

## Direction and selected evolution

A reusable document is a stable logical identity plus immutable logical revisions with explicit parent identity and representation-independent hashes. Compressed snapshots and adaptive single-hop anchor deltas reconstruct exact canonical bytes in at most two cold object GETs, independent of history length; no current root lookup. Owner-selected design horizon: one million active users with large campaigns, not a capacity certification. A revision is not automatically the selected Library version, a published scene, an authorization grant or executable state. One independent service instance can create, derive, retrieve and compare exact Markdown or structured JSON revisions through the same persistent store used by another instance.

| Included E1 | Deliberately excluded |
| --- | --- |
| Stable UUID identity, unique genesis, single-parent immutable lineage, exact revision references | Named branches, multi-parent merge, global latest, document discovery/listing |
| Adaptive compressed snapshots and bounded COPY/ADD anchor deltas; Markdown exact string, schema-labelled JSON value; deterministic logical bytes and SHA-256 | Recursive patch chains, global deduplication, CRDT, packing/compaction, semantic diff, editor, arbitrary executable content |
| Conditional create, verify exact persisted bytes, deterministic replay of identical input, explicit refusal | Library membership/path/role/visibility, business idempotency ledger, permissions, scene/publication CAS |
| Injected physical store, selected S3-compatible adapter, local fixture support; bounded logical export bytes; physical dependency custody | New database/schema, network service, cache, migration of legacy hashes, GC/deletion, backup/restore certification |

## Reading route

- [Permanent selected contract](../../../../packages/foundation/document-versioning/CONTRACT.md) and [package owner](../../../../packages/foundation/document-versioning/README.md) now own the ratified generic guarantees and limitations. [ARCHITECTURE](ARCHITECTURE.md) is the frozen reviewed proposal retained as provenance; its original proposed status is historical, not a second authority.
- [SOURCE-AND-PROOF](SOURCE-AND-PROOF.md): actual source facts, retention and adoption boundaries, integration map, discriminating source/native acceptance.
- [REPRESENTATION-LAB](REPRESENTATION-LAB.md): scale scenario, alternatives, reproducible scratch experiment and measured results. [Specimen](representation-lab.mjs) is research only, not product code.
- [DEFENSE](DEFENSE.md): designer critique, decisive evidence and limits, independent review trigger.

## Decisions and boundary coordination

D02 may inspect and design concurrently. It consumes an exact `RevisionRef` and immutable record; it must not use hash possession as permission or treat generation as a unique revision. D02 owns root membership, reachability, policy, staged draft custody and the choice of parent from an authorized captured root. The injected private namespace is a required isolation boundary; physical anchors are internal dependencies, not visible source membership or authorization. Retention must preserve reachable logical revisions and their physical anchors; no deletion/GC in E1. The public RevisionRef and logical record/API are unchanged from the earlier candidate; D02 does not consume physical keys or encodings. D04 owns the atomic publication selector and stale-root/operation refusal, in conjunction with D02. Neither domain must call a D01 mutable-head API because none exists. D03 and other independent investigations remain unaffected. The accepted implementation adds the generic revision package; legacy callers remain unchanged.

**Implementation and acceptance (2026-11-30):** DV-E1-01–04 all Done and archived (13 tasks); joint offline DV-A1–A5/A7 PASS, 142/142 package tests. Native DV-A6 PASS, acceptance lead reviewed the 12 receipts, owner accepted E1 and authorized exact disposable cleanup; cleanup PASS. See [qualification evidence](../../../../evidence/runs/2026-11-30-document-versioning-e1.md) and [owner acceptance](OWNER-ACCEPTANCE.md).

**Successor boundary:** D02/D04 may consume the accepted generic contract; their actual domain integration, authorization and atomic publication proofs remain separately owned. No automatic successor commission. Historical selected architecture and readiness verdicts remain bound to their original reviewed SHAs.

**Later candidates:** [E2 physical storage lifecycle](../../backlog/document-storage-lifecycle/README.md) and [E3 storage at scale](../../backlog/document-storage-scale/README.md) are explicit deferred investigations; the Undertaking records pre-external-scale and retained-data triggers. Alternative delta codecs/CDC, rich diff/merge, ancestry audit and schema/import/export remain workload-triggered; see permanent package owner. E1 is not the final storage engine or gameplay migration.
