# DOC-D01 | Exact UTF-8 revision storage renewal

**Standing:** proposed target for independent review and owner ratification; no source commission. Reviewed `main=f2cb74638afd9e74da67c32d34fd752f6d958a3c` in `DenisSkulovic/offscreen-rpg` (2026-12-04). Local checkout, private/live storage inventory and unpushed branches unobserved. [Assignment](README.md) · [OBJ-D01 counterpart](../object-storage/README.md).

## 1. Selected evolution

Store and retrieve immutable, exact UTF-8 text revisions, including empty text, arbitrary valid Unicode, JSON/YAML/code/Markdown/plain text without interpreting their syntax. Support independent children of any verified historical revision. Keep a single generic server-only package, proposed name `@offscreen/text-versioning` under `packages/foundation/text-versioning`. Rename is part of the future scoped construction only after the consumer/custody gate below; no new parallel workspace merely for symmetry. No app activation, SQL tables, separate service, cache, head pointer, named branches, merge, editor, Git repository, GC, publication or domain metadata.

The professional baseline is one immutable compressed full snapshot per revision, with native Node crypto and compression and ordinary S3 immutable writes. Independent historical versions and fork edges do not intrinsically require delta compression. However the owner explicitly wants economical nearby changes, and actual earlier comparisons show meaningful savings. Retain the already bounded, previously qualified single-hop COPY/ADD codec as a narrow exception to the standard-library-first rule, not a generic diff framework. Remove the structured JSON/JCS machinery from the new write/read contract. This is a semantic format evolution, not a rebranding of v1.

## 2. Source and ownership map

| Current path under `packages/foundation/document-versioning/` | Facts and proposed disposition |
| --- | --- |
| `src/document-versioning.ts` | `create`, `revise`, `read`, `compare`; four permits, immutable genesis, verify winner after conditional write, deterministic retries. Keep orchestration and admission, simplify positional text API; remove compare (callers can compare two texts). |
| `src/model.ts`, `src/validation.ts` | v4-only UUID, Markdown and structured JSON/schemaId, complex hostile-JS recursive capture, 512 KiB Markdown and 1 MiB logical cap. Replace in new format with primitive text and small exact reference validation; no recursive DTO/content walk. Keep early byte bounds, well-formed Unicode, immutable captured inputs, sanitized errors. |
| `src/logical/canonical.ts`, `src/logical/logical-record.ts` | Handwritten JCS serialization, strict canonical re-encode, SHA-256 over full record. Replace JCS in v2 with a fixed primitive tuple plus raw text; preserve strict hash and byte identity. |
| `src/encoding/delta.ts`, `adaptive.ts`, `physical.ts` | 64-byte greedy source-block COPY/ADD, bounded work/patch/op count, one async zlib stream, 13/53-byte headers, cap 31 generations, 65% compressed-size threshold. Reuse actual byte codec/framing; adapt refs and use one logical format per namespace. Do not gratuitously rewrite tested code. |
| `src/storage/origin.ts`, `revision-reader.ts` | Bounded GET, conditional PUT, fixed genesis key, single-hop verified anchor, no fallback. Preserve bounded origin and exact persisted-winner verification; simplify redundant copies only after measurement and alias tests. |
| `src/index.ts`, `package.json` | Curated root only, private server package; sole runtime dependency `@offscreen/object-storage`. Maintain one workspace and deliberate exports. |
| `test/unit/{adaptive,delta,physical,history,logical-codec,revision-races,revision-store,cross-storage-isolation}.test.mjs`, `test/integration/portability.test.mjs` | Existing tests cover exact hash, thresholds, malformed patch, inflate/trailing garbage, histories, anchor loss, race, uncertainty, aliasing, permits, isolation and cross-process portability. Preserve relevant assertions; replace JSON/JCS-specific v2 expectations with raw text fixtures. Keep v1 goldens for compatibility if retained. |

Published tree enumeration: 2,324 entries, nontruncated. Reviewed all 19 app/package/tool workspace manifests (including the subject) and root manifest: no other manifest declares `@offscreen/document-versioning`. Apps API/web/worker do not depend on it. `packages/domain/content-packages` prepares authored documents, does not persist; its README references this foundation, and its domain `src/shared/document-schema.ts` owns file extensions and path validation. Its deterministic document IDs are a known v4-only seam per current versioning README. Other domain consumers are not currently admitted. Search returned no indexed matches; do not treat that as a full import/path scan. Before rename, run exact local `git grep -n -e '@offscreen/document-versioning' -e 'foundation/document-versioning' -e 'document-versioning/v1'` at actual candidate; map scripts, lockfile, build filters, docs, legacy verification, undeclared imports, and in-flight branches; review all hits, don't replace historical provenance blindly. The current manifest map is strong evidence for no declared runtime adoption, not proof no persisted refs exist.

## 3. Revision and byte contract

Proposed public surface (TypeScript specimen, not source):

```ts
type TextRevisionRef = Readonly<{
  format: 'text-v2';
  textId: string;
  generation: number;
  revisionId: string;
}>;

type TextRevision = Readonly<{
  ref: TextRevisionRef;
  parent: TextRevisionRef | null;
  text: string;
}>;

class TextVersioning {
  constructor(store: ObjectStorage);
  create(textId: string, text: string): Promise<TextRevisionRef>;
  revise(parent: TextRevisionRef, text: string): Promise<TextRevisionRef>;
  read(ref: TextRevisionRef): Promise<TextRevision>;
}
```

Trusted caller mints a canonical lowercase UUID v4 (random) or v5 (stable namespaced identity), validates domain ownership before invoking, and retains ID/input across retries. Do not make a filename a key or grant. UUID is identity, not authorization. Generation is positive safe integer depth, genesis 1, child exactly parent+1; siblings may share generation; reject overflow. No cross-lineage parent or new genesis over an existing different genesis. A branch is simply a distinct exact descendant; independent mutable selectors belong to the domain. No branch registration call. No-op exact content relative to verified parent returns that parent; a later restoration of older content from a different parent creates a distinct revision. Same parent+text gives the same ref across processes/compression policy; distinct parent or text changes the ref. Caller cannot select physical encoding.

**Logical v2 byte format:** one short ASCII header line, followed by literal UTF-8 body bytes, without a separator after the body or any normalization. Header = native `JSON.stringify` of the exact four-element primitive array `['offscreen.text-revision.v2', textId, generation, parentRevisionIdOrNull]`, followed by one ASCII LF byte. Fixed tuple eliminates object-key ordering/JCS; all header strings are fixed ASCII or strictly validated UUID/hex, numbers safe integers. `parent` ref reconstructed with same textId, generation-1, format text-v2, and stored hash. Genesis iff generation=1 and parent=null; otherwise parent is lowercase 64-hex digest. Identity = lowercase SHA-256 of exact header+body; expected ref must match derived digest, format, textId and generation. No timestamp, path, schema, user or encoding in identity. Example (shortened displayed hashes only):

```text
["offscreen.text-revision.v2","123e4567-e89b-42d3-a456-426614174000",2,"<64 hex of R1>"]
Harbor
Gate open
```

Actual raw text may have CRLF, final LF absent, leading BOM, NUL, decomposed Unicode, JSON whitespace, duplicate keys or invalid JSON syntax; all are retained as text. It is not necessarily a valid structured document or safe executable/display markup. A domain can independently parse/validate and sanitize. `read` returns exact string; `Buffer.from(text,'utf8')` recreates original bytes for export. Domain filenames/MIME stay outside. Strict valid UTF-8 only; invalid bytes, overlong UTF-8, surrogate sequences and unpaired JS surrogates refuse (no replacement characters inserted). Input string is a primitive; reject nonstrings and length above 524,288 code units before scanning, `isWellFormed()` then `Buffer.byteLength(text,'utf8') <= 524288`. Empty body allowed; immutable strings and a small copied/validated ref suffice; do not accept hostile generic nested JS objects or invoke accessors. Use bounded own data descriptors for ref fields and refuse proxy/exotic shapes; package is a trusted internal API, not untrusted HTTP admission.

Max header length 256 bytes excluding LF, max body 512 KiB (same former Markdown ceiling, not a general file size promise), max logical bytes 1 MiB retained for existing codec; actual v2 maximum 524,545 bytes. Find first LF only within 257-byte prefix; refuse missing/overlong header, invalid ASCII, wrong tuple shape/format/identifier/generation, noncanonical header bytes (exact native re-encode), wrong hash/tuple, body over cap or invalid UTF-8. Decode with `TextDecoder('utf-8', {fatal:true, ignoreBOM:true})` to preserve body BOM. No trim, Unicode normalization, JSON parse of the body or line-ending conversion. Hash verified reconstructed bytes before returning. Cap and hash guard are independent; hash is integrity, not authorization or a signature.

## 4. Physical objects and algorithm

Private caller-bound storage namespace; new keys `text-versioning/v2/<textId>/genesis.bin` and `text-versioning/v2/<textId>/revisions/<revisionId>.bin`. Only generation 1 uses genesis; all revisions one object; no additional manifest, head or object listing. The format prefix and logical version are distinct from v1; never probe another namespace/format as fallback. Use `application/octet-stream` because these objects are internal compressed records, not directly downloadable `.md` files. Keep the existing ODV1 binary physical framing (same exact magic/fields/algorithm; it describes encoding, not logical version); `targetBytes`, `payloadBytes`, encoding tag and optional anchor generation and SHA. Preserve current 1,114,112-byte read ceiling, strict single zlib stream, `maxOutputLength`, `rejectGarbageAfterEnd:true`, exact lengths, input caps and strict COPY/ADD bounds. Native Node 24.19.0 `deflate`/`inflate`, level 6; no second compression dependency. Reuse current `delta.ts` with its bounded aligned 64-byte source-block index, first-match only, max 16,384 ops and 1 MiB patch, cooperative work slices; no fuzzy text patch or arbitrary output copying. Keep 31 max generation distance to anchor and select delta only if full serialized compressed delta object <=65% of full serialized compressed snapshot (integer comparison); threshold prices a second GET and fragility. Not empirically optimal for all users; retain existing evidence-backed defaults and remeasure on raw text. Patch roundtrip verified byte-for-byte before storing; expected inability to form small patch falls back to snapshot; invalid encoder output is an internal defect, not hidden fallback. Never write a delta against a delta, only against the verified parent's full snapshot or the parent's verified anchor.

```
Logical edges: R1 -> R2 -> R3 -> R4 -> R5
                    \-> F1 -> F2
Storage:       S1    D2    D3    S4    D5
                     |     |           |
                     +--S1-+           S4
                     F1(delta against S1), F2(snapshot if rewrite)
```

R1 initial snapshot. R2 small edit and R3 further edit: both may reference S1 directly. R4 full rewrite or distance/ratio failure: snapshot. R5 may delta against R4. F1 branched from R2 can use S1; F2 full rewrite becomes independent anchor. The logical parent and physical anchor are different relationships. Tiny texts often choose snapshot because compression/header overhead dominates. F1/F2 are sibling lineage choices, not second text IDs. Fork does not copy objects or mutate earlier revisions; caller creates its own branch pointer outside the package.

Read target once; if snapshot inflate and validate; if delta read exactly the named same-text full anchor, verify digest/tuple and strict earlier distance 1..31, reject anchor delta, reconstruct via bounded patch and verify full target. The reader validates the immediate logical parent shape but does not walk parent objects or prove that a physical alternate anchor is an ancestor; correct writers derive only from verified parent/anchor. Integrity of requested bytes is the guarantee, full history traversal is not. A missing non-anchor ancestor need not prevent reconstruction; a missing/corrupt anchor fails its dependents, while independent snapshots remain readable. No 'latest' substitution, cache fallback or repair write. Retention must preserve all referenced revisions and physical anchors; no deletion exposed or authorized.

| Operation | Logical storage calls (excludes SDK attempts) |
| --- | ---: |
| create | 1 conditional PUT + 1 verification GET |
| revise unchanged | 1-2 GET, 0 PUT |
| revise changed | 1-2 parent GET + 1 conditional PUT + 1-2 winner GET |
| read snapshot | 1 GET |
| read delta | 2 GET |

## 5. Concurrency, failures and OBJ-D01 seam

Minimum requested byte-store capability (existing signatures in `packages/foundation/object-storage/src/object-storage.ts`): `get(key, maxBytes): Promise<Uint8Array>` with bounded actual received bytes; `putIfAbsent(key, bytes, contentType): Promise<'written'|'already-exists'>` implemented atomically at origin. No `exists`, overwrite, delete, presign or list needed. OBJ owns SDK, credentials, private namespace, bounded settlement, timeouts, retries, actual conditional semantics and transport diagnostics. DOC owns key derivation, immutable logical content and readback verification. DOC owner accepts the published [OBJ-D01 E1 proposal](../object-storage/E1.md) at `ff0926bfe4facec90ec7a81f37f07a0ce3cbad18` (blob `bbca6ced8527d91f7e0d144e9af5172d4f14d0bc`), including its optional final `AbortSignal` parameters, native per-operation deadline and truthful outcome contract. No DOC public cancellation API is required for this dormant E1 component; DOC awaits actual settlement, including readback after an unknown PUT, without racing a detached promise or using a cancelled signal for verification. A 30-second per-call OBJ budget can imply up to 150 seconds of sequential transport for a changed revise (five calls, excluding local computation); this is not an end-to-end SLO. Before future request-path activation, the consuming host must establish a suitable total budget and cancellation/reconciliation semantics. DOC does not create a second S3 client or fake conditional precheck. API can change signature as long as exact guarantees remain. Native S3 `If-None-Match: *` and correctly interpreted conflict/unknown outcomes must be demonstrated on actual selected S3-compatible backend. Never use ETag as logical hash. SDK retry attempts and deadlines may differ from logical GET/PUT count; no unbounded retry loop inside DOC. A confirmed `NoSuchKey` may map to `missing`; a missing bucket, generic ambiguous 404, denial or unavailable transport must not. 412 means already present, never equality; 409 and unsettled remote write outcomes are unavailable. DOC compares verified actual logical bytes, not ETags or compressed representation. Keep the 1,114,112-byte DOC cap inside OBJ's 32 MiB cap; caller holds the supplied byte array unchanged until settlement. Bind the actual namespace once, never duplicate the capability prefix or fall back between v1 and v2. This accepts the two-operation semantic offer, not native qualification or OBJ infrastructure approval.

**Coordinated source seam:** `test/integration/portability.test.mjs:12` imports `LocalObjectStorage` from the OBJ root; line 18 resolves `../../../object-storage/dist/index.js` for the fresh child, and lines 35–36 load it. Both routes move together to `@offscreen/object-storage/testing` and `../../../object-storage/dist/testing.js`, respectively, when OBJ exports that subpath; retain actual built-process isolation. Remove fixture-only `exists` assumptions where no longer needed, after census of all typed callers. If old v1 reader remains, its tests receive the same mechanical seam correction. Do not remove exports before callers have moved or merge an intermediate broken workspace. OBJ owns the export and implementation; DOC owns its fixture/consumer adaptation. Native joint verification remains separately gated.

Every create/changed revise conditionally inserts only, then reads actual persisted winner and verifies exact logical bytes; `already-exists` isn't equality. On uncertain PUT, do the same bounded readback once; equal verified winner is success, missing/unavailable winner (including anchor) is unknown/unavailable, not 'definitely didn't write'; replay exact intent to settle. Different valid genesis = identity-conflict, different logical bytes at requested child key = corrupt, malformed winner = corrupt. No unconditional overwrite or fresh ID to recover. Concurrent identical children converge, divergent children both persist and neither wins publication; domain separately compares and swaps authoritative head (e.g. PostgreSQL transaction) after exact write succeeds. Failed CAS may leave immutable unreachable objects; no automatic deletion because other requests/branches could reference them. Domain operation identity, permission checks, quotas, branch names and reachability are not DOC.

Keep one instance-local max four admitted top-level operations, reject saturated before large allocation/I/O; ordinary counter and `finally` around awaited actual settlement, no queue or distributed semaphore. It is not a fleet rate limit; application composition controls concurrency and deadlines. If later host provides an equivalent proven resource boundary, simplify then. CPU-bound delta loop cooperative yields remain. Native zlib is asynchronous, threadpool not infinite; record max-size and concurrent latency/RSS before app adoption. Errors: invalid-input, too-large, missing (before attempted write or ordinary read), corrupt (invalid persisted bytes), identity-conflict, busy, unavailable (origin outage or uncertain write); unexpected internal programming/codec failure is a safe internal error distinct from persisted corruption, no raw path/body/credential in response. Diagnostics operation/failure class/latency/size only; no text or raw identifiers in labels. Do not turn DOC into a readiness dependency of dormant apps.

## 6. Alternatives and existing evidence

Mainstream comparisons, checked 2026-12-04:

- [Git pack format](https://git-scm.com/docs/pack-format), [git-pack-objects](https://git-scm.com/docs/git-pack-objects): full and delta objects with COPY/insert, search window and delta-depth tuning. Logical object identity independent of physical packing. Pack indexes, offsets, local random-access and maintenance are designed for a VCS; object-store individual requests favor one-hop anchors instead. Do not use Git subprocesses, repositories, Git object format, refs, checkout or merge to store text.
- [Fossil delta format](https://fossil-scm.org/home/doc/trunk/www/delta_format.wiki), [technical overview](https://fossil-scm.org/home/doc/server-docs/www/tech_overview.wiki): SCM uses delta+zlib as physical optimization; [fossil-delta JS](https://github.com/dchest/fossil-delta-js) provides native JS binary create/apply with standard Fossil format, but release cadence is weak ([maintenance signal](https://security.snyk.io/package/npm/fossil-delta), last shown 2.0.0 Apr 2024). No new dependency selection based on README only; output allocation, sync work and malformed-input caps would need proof.
- [jsdiff](https://www.npmjs.com/package/diff) is maintained and useful for user-visible diffs; has timeout/maxEditLength controls. Text patch application supports fuzzy placement and line-ending conversion, unlike exact byte-storage requirements. Could build strict adapter/hash checks but no demonstrated simplification over bounded existing codec for storage; no need to couple user-visible diff to durable bytes.
- [xdelta3](https://jmacd.github.io/xdelta/) maintained C/CLI VCDIFF (RFC 3284); interoperability valuable if an external VCDIFF consumer exists. Here native/WASM packaging, safe output limits, parser complexity and event-loop/CPU integration are added obligations, no interoperability requirement. [Ably JS VCDIFF codec](https://github.com/ably/delta-codec-js) is a decoder-oriented candidate; not a selected encoder+decoder dependency. No claim to have benchmarked these third-party packages.
- [Node v24.19.0 zlib](https://nodejs.org/download/release/v24.19.0/docs/api/zlib.html): native async convenience APIs and strict output/garbage bounds; full compressed snapshots are the simplest baseline. Preset dictionary is a compelling smaller code alternative but DEFLATE window is 32 KiB and past append workload degraded. A single prefix/suffix replacement is simple for one clustered edit but can repeat essentially the whole middle for scattered edits; no measured reason to add another dialect. Content-defined chunks/packs create extra metadata, multiple fetches and GC/location authority; defer until real object-count/throughput evidence. S3 bucket versioning manages physical overwrites, not domain historical fork edges or adaptive deltas.

Historical lab (not rerun): [11,000-revision lab at 47fed995](https://github.com/DenisSkulovic/offscreen-rpg/blob/47fed995d1675d039b637aa99e9c4f26d63b614c/work/designs/open/document-versioning-foundation/REPRESENTATION-LAB.md). Seed 123456789, synthetic repeated text and structured JSON, Node 22.16 scratch. Bytes include compressed framing; not actual production costs, current raw-text results or network timings.

| Workload | Compressed snapshots | Prev delta chain comparator | Single-hop COPY/ADD | Single-hop dictionary |
| --- | ---: | ---: | ---: | ---: |
| 10,000 small | 57,657,852 | 3,153,884 | 12,518,818 | 8,928,902 |
| 300 append | 3,138,871 | 98,891 | 375,008 | 2,773,947 |
| 300 scattered | 1,739,603 | 243,186 | 719,971 | 437,274 |
| 300 JSON | 1,942,838 | 102,472 | 383,734 | 303,119 |
| 100 rewrite | 579,362 | 578,955 | 579,362 | 579,362 |
| Total | 65,058,526 | 4,177,388 | 14,576,893 | 13,022,604 |

Single-hop COPY/ADD saves 77.6% against compressed snapshots in this edit-heavy mix; dictionary saves 80.0% aggregate but requires 7.4x the bytes of COPY/ADD for appends. Previous-chain comparator is smaller but can need many dependent GETs (not a measured latency claim). Full rewrites choose snapshot. One object per revision in every policy, so compression does not solve object-count or S3 request costs. At 1,000 campaigns x 100 texts x 20 retained revisions, 2M immutable objects regardless of encoding; at 1M x 700 x 17 the earlier stress case is 11.9B (not forecast). Costs/retention/backup/tenant erasure and packing require separate future evidence and governance, not another speculative abstraction now.

Historical actual bounded E1 [qualification receipt before demolition](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/evidence/runs/2026-11-30-document-versioning-e1.md): D01 142/142; native SeaweedFS 4.54, AWS SDK 3.922.0, conditional races, retained PVC replacement Pod, exact historical reads, damage/outage/retry and disposable cleanup PASS. Receipt says no app adoption, no migration, no production capacity claim; acceptance lead did not independently rerun operator proof. Existing E1 acceptance is real provenance, not proof of v2 or changed OBJ interface. Current README points to some now-removed historical paths, so link frozen SHA rather than pretend live evidence exists. No current source test run or live storage inspection in this design session.

**Author-side logical specimen (2026-12-04):** isolated scratch Node 22.16.0 exercise of the proposed primitive header, native Buffer encoding, fatal TextDecoder and SHA-256, not the existing or proposed package. PASS: nine exact text cases (empty, leading BOM and CRLF, NUL, decomposed/precomposed Unicode, distinct formatted JSON, 512 KiB ASCII and 512 KiB emoji); three input refusals (lone surrogate and two oversize cases), invalid UTF-8 refusal, lexical/hash distinction, sibling and different-parent identity, repeated same-input digest. Max-safe-generation header with 64-hex parent was 153 bytes excluding LF; 512 KiB body yielded 524,442 bytes. This supports format feasibility only, not a complete parser, codec, concurrency, pinned Node 24, performance or native provider proof.

**Decision:** keep one proven codec, not two. Existing algorithm is a narrow justified durable-format exception, with explicit performance falsifiers: if the new raw-text comparison cannot beat compressed full snapshots by at least 35% on representative small/append fixture histories, or bounded max-input/event-loop behavior is materially worse, stop and return to DOC design (full snapshots/dictionary/maintained codec reconsideration). Do not silently drop requested delta support. A later policy can tune ratio/interval without changing valid physical format or logical refs; no re-encoding existing keys.

## 7. Compatibility, scope and target tree

No v1 ref is a v2 ref. v1 stored canonical JSON bytes (Markdown wrapped; JSON structured canonical value) cannot in general recover original authored JSON whitespace/key ordering, so no claimed lossless original JSON migration. Do not reinterpret old hashes or keys, use old namespace as fallback, overwrite a v1 object or delete any old objects. Historical qualification used a disposable namespace that was cleaned up; this does not establish no other v1 data exists. Before a replacement/rename is commissioned, local custodian verifies exact current import/reference graph and read-only inventory/authority for all persistent storage and published/staged refs in scope (separate authorization if live access needed). If any live v1 ref, object custody or unresolved inventory exists, block removal of old reader and resolve with DOC owner: preserve old exact read contract and keys in a scoped compatibility plan or verified copy with explicit domain reference cutover and retention; no dual write, in-place rewrite, deletion or silent conversion. If verified no live v1 references/obligations, replace old workspace in one source Change, preserve old source/evidence at pinned Git revision; leave all physical objects untouched. No source removal now. The first v2 design is independent of v1 disposition; no release or old-format retirement before gate.

**Custody refresh at `ff0926bfe4facec90ec7a81f37f07a0ce3cbad18`:** the 11-commit comparison from original reviewed main includes no DOC or OBJ production source changes. The DOC file changed is `verification/legacy/isolation-app-closure.test.mjs`, explicitly outside default package discovery, now describing the revised two-image app topology; preserve its historical standing rather than revive obsolete topology assertions. Current API, Web and Worker manifests still declare neither DOC nor OBJ; root `repo:module-graph` remains available. The current evidence supports dormancy, not absence of persistent objects or references. Local custodian first runs `git grep -n -e '@offscreen/document-versioning' -e 'foundation/document-versioning' -e 'document-versioning/v1' -- .` at the intended main and classifies live code, active tests/tools, historical docs/fixtures and staged/other-branch obligations. Also check OBJ root and fixture imports. Separately establish the authorized inventory of old bindings, known retained buckets/prefixes/volumes and published/staged refs using existing recovery records and only specifically authorized read-only access. No secrets in receipts. Explicitly record whether each binding is disposable and already retired, retained with recoverable data, or unresolved; missing inventory is not zero. No new storage inventory tool or blanket live listing is commissioned. Independent review can judge the bounded v2 design and this fail-closed exclusion; actual retirement/rename remains evidence-gated. If that gate cannot be resolved, bring back a compatibility decision, not a paid-agent research task or implicit dual-format implementation.

Proposed small tree (existing codec files are reused, names subject only to mechanical packaging):

```text
packages/foundation/text-versioning/
  README.md                 # purpose, exports, limits, refusals
  CONTRACT.md               # selected permanent exact format and guarantees
  package.json
  tsconfig.json
  src/
    index.ts                # curated class, refs, errors
    text-versioning.ts      # create / revise / read; immutable orchestration
    revision.ts             # ref, bounded raw UTF-8 record, hash, validation
    model.ts                # types/limits/error codes if cohesive
    encoding/
      adaptive.ts
      delta.ts
      physical.ts
    storage/
      origin.ts
      revision-reader.ts
  test/
    unit/                   # codec, text, history, races, failures, resource
    integration/            # fresh process storage portability
```

Keep `@offscreen/object-storage` only runtime workspace dependency, native Node `crypto`, `zlib`, `Buffer`, `TextDecoder`, no new SDK or app/config/DB/Redis/Temporal dependency. No reason for a `text-core`, separate codec workspace, repository class, SDK wrapper or provider service. Exact package rename touches workspace directory/manifest, lockfile importer, current owner references and verified consumers/build graph; don't update unrelated legacy records. Permanent contract and package README only after ratification and implementation plan; this open dossier does not supersede accepted v1.

## 8. Proof and next gates

Before freeze: independent review of the target, especially format/compatibility, new logical hash, codec exception, resource bounds, object-store contract and correctness of failures. Published OBJ semantic offer accepted by DOC at the revision above; communicate this acknowledgement to OBJ owner, and refresh shared contracts before construction. The author-side specimen and source comparison support submitting the bounded v2 core for independent scrutiny; actual v1 custody and full local caller census remain unverified and explicitly exclude old-reader retirement/rename from authorization. No ratification, implementation planning or commission on the strength of the specimen alone. This is proposed, not Ready; independent committee requirement applies to material contract/format evolution. No routine coding launch.

Construction planning after ratification: one cohesive raw-record/API+codec reuse Change with all named source/test anchors, explicit rename/compatibility disposition; joint OBJ native qualification dependency remains explicit. No architecture decisions delegated to coding agent. Do not use 142 historical PASS to claim current tests. Required v2 offline proof: independently compute expected header+body SHA; empty and 512 KiB boundary +/-1 byte including multibyte; CRLF/LF, trailing newline presence, BOM, NUL, decomposed Unicode, JSON formatting differences, reject invalid UTF-8 and lone surrogates; strict header format/duplicate/malformed/noncanonical/overlong and generation/parent mismatch; exact sibling/fork/no-op/reversion and retries; independent-store isolation; read max two GET, changed revise max four GET + one conditional put; native compression cap/trailing/invalid and COPY/ADD caps; malformed/corrupt/missing anchor/target, delta-of-delta, wrong same-key winner; concurrent identical/divergent writers, unknown commit and exact retry, no raw error leak; max four in-flight including actual unsettled operations, fifth busy and release after failure; portability across process; same-input byte-equality under different valid encodings. Tests preserve old-format read evidence separately if retained.

Run `pnpm --filter @offscreen/text-versioning test` (after approved rename) and typecheck, `pnpm repo:module-graph` after manifest/lock changes; adapt to verified final package identity, not a guessed command. Use existing deterministic synthetic history fixture and raw exact text equivalents: small, append, scattered, formatted JSON and rewrite, include forks and max body cases. Compare same-input total compressed bytes incl headers and number of cold reads, max input CPU/wall/RSS, record runtime/version; thresholds above are provisional discriminating criteria, not production SLO. No paid calls. Native proof on authorized disposable OBJ-selected backend: concurrent independent process conditional writes, exact ref readback/restart, unavailable and unknown commit, retry, bounded stream, corrupt/missing witness only on owned fixtures. No destructive migration, production storage operations, GC or app adoption. Owner acceptance required for the selected evolution; broader domain integration is a separate commission.
