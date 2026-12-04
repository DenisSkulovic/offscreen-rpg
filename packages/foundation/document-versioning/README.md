# Document versioning

**Status:** E1 implemented, jointly offline- and native-qualified, Owner-accepted 2026-11-30; all seven DV-A1–A7 gates PASS at `c9216b2cd91ca466f033334b61a69f89b960ec99`; cleanup PASS. No app adoption, legacy migration or production scale/HA claim. [owner acceptance](../../../work/designs/archive/document-versioning-foundation/OWNER-ACCEPTANCE.md) · [qualification evidence](../../../evidence/runs/2026-11-30-document-versioning-e1.md). Server-only leaf; historical qualification predates the retired `@offscreen/documents` package (recovery baseline `efcdb3844f999ef393e56c1edc294c33af402989`). [Canonical Storyteller boundary](../../../docs/technical/storyteller/canonical-documents-and-packages.md#document-versioning-foundation-e1).

**Owns:** [logical and physical contract](CONTRACT.md): server-only `@offscreen/document-versioning`, immutable exact refs, restricted JCS + SHA-256, compressed snapshots and adaptive single-hop COPY/ADD anchor deltas, bounded origin reads, conditional writes and fail-closed reconstruction. The ref hashes the canonical logical record, not the physical bytes. No more than two cold GETs per exact read, one conditional PUT and four GETs per changed revise; per-instance four-operation admission. Private injected `ObjectStorage`; no second head, authorization, Library membership, campaign publication, SDK dependency, cache, service or SQL table. Domain schema meaning remains outside this foundation.

**Evidence:** [joint offline receipt](../../../work/changes/archive/2026-11/other/2026-11-29--dv-e1-04-source-qualification/CHANGE.md) (142/142, Node v24.19.0, pnpm 11.19.0); [qualification evidence](../../../evidence/runs/2026-11-30-document-versioning-e1.md) (SeaweedFS 4.54, SDK 3.922.0, actual conditional races, new Pod with retained volume, exact reconstruction, fail-closed missing/corrupt/outage and exact retry). The 11,000-revision synthetic lab remains [research provenance](https://github.com/DenisSkulovic/offscreen-rpg/blob/47fed995d1675d039b637aa99e9c4f26d63b614c/work/designs/open/document-versioning-foundation/REPRESENTATION-LAB.md). D02/D04 integration is not yet demonstrated; compose the proved store/transport and separately establish scope, authorization and publication. No E1 deletion/GC, production erasure, backup, HA or million-user capacity claim.

## Selected successor (not yet implemented)

DOC-D01 exact-text v2 was owner-ratified 2026-12-04 at `b289dd5c357d4d90590b1fd36ba2381f110700e9` ([review](https://github.com/DenisSkulovic/offscreen-rpg/blob/420376d23ddf3ff02f44bcc6448eed00f1ac973b/work/designs/open/text-versioning/committee/pass-01.md)); see [selected v2 contract](CONTRACT.md#selected-exact-text-v2-evolution). The source layout and accepted v1 guarantees below remain unchanged. H01 resolved for active source retirement by owner confirmation that no valuable project data needs preservation in the active runtime, and the main caller census. Preserve old physical data and recovery history; no inventory or deletion performed. No source change before readiness and commission; no native adoption before OBJ H02. No automatic application wiring or operational permission.

The review's remaining obligations have durable ownership here: M01 legacy v5-shaped SHA-256 identities must remain opaque and unchanged (content-packages/Library adoption); M02 raw-text savings and resource measurements before activation (DOC qualification); M03 reachability of shared full anchors for retention/erasure/restore (DOC with Library/OBJ, no GC now); M04 check allocation before copying and distinguish internal failure from corrupt storage (DOC implementation); M05 exact source import must preserve BOM or explicitly label normalization (content-packages/Library adoption); L01 refresh stale references and comments during authorized replacement. Current v1 evidence is not v2 proof.

## Source layout

```text
src/
  index.ts                 Public re-exports only
  document-versioning.ts   DocumentVersioning service (create / revise / read / compare)
  model.ts                 Types, error codes, format id, byte limits, MAX_ANCHOR_DISTANCE
  validation.ts            Defensive input capture, JSON/markdown budgets, ref/content rules
  logical/
    canonical.ts           Restricted canonical JSON bytes
    logical-record.ts      Encode/decode logical revision + content equality
  encoding/
    adaptive.ts            Snapshot vs delta selection policy
    delta.ts               Bounded COPY/ADD patch codec
    physical.ts            ODV1 zlib envelopes (snapshot and delta)
  storage/
    origin.ts              Object key layout and bounded get/putIfAbsent
    revision-reader.ts       Verified read, delta reconstruction, genesis winner
```

| Module | Responsibility |
| --- | --- |
| `model.ts` | Public tuple types, `DocumentVersioningError`, contract limits, `RECORD_FORMAT`, shared `MAX_ANCHOR_DISTANCE` (31) |
| `validation.ts` | Synchronous capture of caller DTOs, hostile-JS rejection, depth/node/byte budgets |
| `logical/*` | Canonical bytes and logical record digest binding |
| `encoding/*` | Physical representation: zlib, adaptive delta policy, patch algebra |
| `storage/*` | Keys under `document-versioning/v1/`, at-most-two-GET reconstruction |
| `document-versioning.ts` | Four-permit admission, orchestration of capture → encode → put → verify |

## Execution paths

**Create (generation 1):** `captureCreate` → `encodeRecord` + `encodeSnapshot` → `putPhysical` (genesis key) → `readGenesisWinner` → return ref iff bytes match, else `identity-conflict`. Uncertain put surfaces as `unavailable` only when readback cannot settle.

**Revise:** `captureRevise` → `readVerified(parent)` → content compatibility and no-op short-circuit → child `encodeRecord` → `chooseEncoding` (snapshot or verified delta vs parent anchor) → `putPhysical` → `readVerified(child)` → return ref iff logical bytes match.

**Read:** `captureRef` → `getPhysical` → `parseEnvelope` → snapshot inflate or single-hop delta reconstruction (`reconstruct`) → defensive copies of record and bytes.

## Tests

| Layer | Path | Discovery |
| --- | --- | --- |
| Unit | `test/unit/*.test.mjs` | `pnpm test` after `tsc` |
| Integration | `test/integration/*.test.mjs` | same (child-process portability) |
| Fixtures | `test/fixtures/` | shared helpers |
| Legacy verification | `verification/legacy/` | **not** in default `pnpm test` (rollout-era app-closure topology) |

## Deferred obligations

| Finding | Disposition |
| --- | --- |
| M01–M07, L01 | Unchanged from committee pass 01 (see prior revision of this README table in git history). |
| Content Packages identity | `@offscreen/content-packages` uses a UUID-v5-shaped document id convention; Document Versioning validates UUID **v4** document ids (`validation.ts`). Reconcile at Library ingestion — **not** in this package slice. |

No automatic successor commission. E1 completion is not production-scale acceptance.
