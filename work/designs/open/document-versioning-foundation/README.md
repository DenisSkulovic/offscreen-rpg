# FPC-D01 | Document Versioning Foundation E1

**Standing:** OPEN, owner-selected 2026-11-29; proposed E1 architecture, designer self-defense recorded; independent architecture committee and owner ratification pending. No implementation commission, promotion or live permission. **Owner:** repository owner; Design author: ChatGPT (read-only); persistence: authorized local custodian. **Integration/design branch:** `main`. **Inspected source baseline:** [`401316275c5f4641bbd5448cd7f4f903c8acd3c6`](https://github.com/DenisSkulovic/offscreen-rpg/commit/401316275c5f4641bbd5448cd7f4f903c8acd3c6). Candidate SHA is the subsequent custodian commit, not this baseline. [Original launch stub](https://github.com/DenisSkulovic/offscreen-rpg/blob/401316275c5f4641bbd5448cd7f4f903c8acd3c6/work/designs/backlog/document-versioning-foundation/README.md). [Undertaking](../../../undertakings/open/first-playable-campaign/UNDERTAKING.md#candidate-design-horizon).

**Posture:** clean-slate generic revision model; evolutionary reuse of physical immutable object transport and sound legacy patterns. No cutover or conversion of legacy history in E1. New package at existing candidate `packages/foundation/document-versioning`, identity `@offscreen/document-versioning`. Old package and all existing consumers continue unchanged.

## Direction and selected evolution

A reusable document is a stable logical identity plus immutable full-content revisions with explicit parent identity. Exact reads need no replay or current root. A revision is not automatically the selected Library version, a published scene, an authorization grant or executable state. One independent service instance can create, derive, retrieve and compare exact Markdown or structured JSON revisions through the same persistent store used by another instance.

| Included E1 | Deliberately excluded |
| --- | --- |
| Stable UUID identity, unique genesis, single-parent immutable lineage, exact revision references | Named branches, multi-parent merge, global latest, document discovery/listing |
| Full snapshot content; Markdown exact string, schema-labelled JSON value; deterministic bytes and SHA-256 | Patch chains, CRDT, compression/packing, semantic diff, editor, arbitrary executable content |
| Conditional create, verify exact persisted bytes, deterministic replay of identical input, explicit refusal | Library membership/path/role/visibility, business idempotency ledger, permissions, scene/publication CAS |
| Injected physical store, selected S3-compatible adapter, local fixture support; bounded export bytes | New database/schema, network service, cache, migration of legacy hashes, GC/deletion, backup/restore certification |

## Reading route

- [ARCHITECTURE](ARCHITECTURE.md): selected representation, exact interfaces, authority, persistence and failure semantics; alternatives and practical specimen.
- [SOURCE-AND-PROOF](SOURCE-AND-PROOF.md): actual source facts, retention and adoption boundaries, integration map, discriminating source/native acceptance.
- [DEFENSE](DEFENSE.md): designer critique, decisive evidence and limits, independent review trigger.

## Decisions and boundary coordination

D02 may inspect and design concurrently. It consumes an exact `RevisionRef` and immutable record; it must not use hash possession as permission or treat generation as a unique revision. D02 owns root membership, reachability, policy, staged draft custody and the choice of parent from an authorized captured root. D04 owns the atomic publication selector and stale-root/operation refusal, in conjunction with D02. Neither domain must call a D01 mutable-head API because none exists. D03 and other independent investigations remain unaffected. No package or legacy caller is changed by this dossier.

**Next decision/review:** independent committee after custodian persists this exact dossier and verifies current main and candidate SHA (next checkpoint 2026-11-29 or first available review after persistence). If a material issue is found, revise the owning sections and re-review affected scope. Persist verdict unchanged, obtain explicit owner ratification, then promote the agreed generic guarantees to the technical owner and package README; reconcile canonical envelope and exact citation terminology without weakening legacy guarantees. Only then plan bounded source Changes and independent readiness. Later actual native proof needs separate operational authorization. No automatic successor commission.

**Later candidates:** if workload demonstrates need: delta/packing, bounded ancestry traversal, rich diff/merge, offline portable bundle import, derived cache, retention/deletion with D02 reachability and privacy policy, representation migration. Carry still-relevant limits to the durable package/technical owner at promotion. E1 is not the final storage engine or gameplay migration.
