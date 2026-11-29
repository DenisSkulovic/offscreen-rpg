# E1 | Document identity, revision and persistence

**Status:** proposed selected contract for review, not canon or executable implementation. [Entry](README.md) · [Source and proof](SOURCE-AND-PROOF.md).

## 1. What owns what

| Layer | Truth/operation | Explicitly not owned |
| --- | --- | --- |
| Document versioning (new grouped foundation) | Identity, immutable snapshot envelope, parent edge, canonical byte identity, exact read, create/derive/compare | A current or published document; who can see/modify it; semantic content validity |
| Physical `ObjectStorage` | Bounded byte get, conditional create, origin error | Revision semantics, authorization or SQL publication |
| Library / Workbench (D02) | Authorized revision references, captured roots, paths, visibility, metadata, private staged operations, reachability | Mechanical truth or campaign commit authority |
| Campaign authority (D04) | Admitted operation and exact-root compare-and-swap; committed scene/root pair | Global revision head, physical bytes |

No dependency from D01 into documents, Library, campaign, Storyteller, cache, db, API, Temporal or provider. Root package is Node/server-only, private ESM TS; use existing workspace/config/test conventions. Pure codec and revision logic separate from the injected byte-store adapter in the same package, not another workspace. Reuse `@offscreen/object-storage` at the persistence boundary; no new SDK, ORM or service. D01 never creates buckets, provisions credentials, infers environment or chooses local fallback. Deployment composition chooses the already-governed store; D01 defines its required capabilities. Existing legacy `@offscreen/documents` remains an independent unchanged owner until a separately accepted cutover.

## 2. Exact model and equality

Specimen TypeScript (contract, not code):

```ts
type RevisionRef = Readonly<{
  documentId: string;    // canonical lowercase UUID v4, minted by trusted caller
  revisionId: string;    // lowercase hex SHA-256 of canonical record bytes
  generation: number;   // positive safe integer lineage depth, NOT unique revision identity
}>;
type Content =
  | Readonly<{ kind: 'markdown'; body: string }>
  | Readonly<{ kind: 'json'; schemaId: string; data: JsonValue }>;
type RevisionRecord = Readonly<{
  format: 'offscreen.document-revision.v1';
  documentId: string;
  generation: number;
  parent: RevisionRef | null;
  content: Content;
}>;
```

`JsonValue` is null, boolean, finite ECMAScript number, Unicode string, dense array of JSON values or string-keyed JSON object. The application supplies schemaId (1–120 ASCII characters, `^[a-z0-9.-]+\.v[1-9][0-9]*$`) and owns validation of the schema-specific value before admission; D01 validates only this structural value and identifier. No schema registry, model instruction, authority label or policy in D01. Domain kind, title, provenance, source references and visibility are D02's revision-bound domain metadata; D02 must specify what is hashed or pinned together so historical metadata cannot drift. Markdown body includes its exact whitespace, Unicode, line endings and final-newline presence, not parser-normalized text. No automatic frontmatter or Markdown rendering of JSON. A generic `kind` (Markdown/JSON) and JSON schemaId cannot change within one E1 lineage; schema migrations and changes of representation require later explicit design. No timestamps, path, mutable metadata, random revision IDs or operation IDs inside the record. The caller creates one random UUID v4 for a new logical document and retains it across retry; retrying with a new UUID is a distinct document. UUID lower-case and variant/version strictly checked.

Genesis is generation 1, parent null. A child has exactly one parent of same documentId, generation = parent.generation + 1; overflow refuses. The parent must exist and match the supplied reference at derivation. `revisionId` covers the entire record (including its parent, format and document ID), not content alone. Same content in different documents or after different parents is not necessarily the same revision. Generation is an aid for navigation and edge validation, never a unique identifier or authority. Identical content derived from the same parent is a no-op returning the verified parent ref (no new object). Distinct content from the same parent can produce siblings at the same generation; D01 stores both without selecting either. No merge, branch names or global list/head. A caller can hold exact references to both, which is necessary for branch-neutral historical roots and private proposals. D02/D04 must atomically reject a stale selection; no D01 operation can bypass that authority.

## 3. Canonical bytes, bounds, integrity

Use RFC 8785 JCS serialization rules (June 2020, [RFC](https://www.rfc-editor.org/rfc/rfc8785.html), sections 3.1–3.2), with the following supported input restrictions; no newline or BOM added to the canonical UTF-8 bytes. Native ECMAScript primitive serialization; emit object keys in recursive ordinal UTF-16 code-unit order using sorted keys and explicit key/value emission. Arrays preserve order. Do not use localeCompare, reinsert sorted keys into objects and rely on JSON.stringify traversal, normalize Unicode, or hash pretty printing. Numeric values are finite binary64; integral values outside safe integer range refuse (use a domain-labelled string for exact large integers); negative zero equals zero by JCS. Reject unpaired surrogates in names or values, unsupported types, holes, cycles, non-data properties/accessors, symbol properties, exotic prototypes and proxy objects before encoding. Plain JSON data only (normal or null-prototype own enumerable data properties); no invocation of getters or toJSON. Copy into a bounded internal snapshot synchronously before awaiting store operations; never allow a caller mutation during I/O to alter hash/bytes or returned value. Repeated noncyclic references may be copied as repeated JSON values. Inputs are internal typed DTOs, not raw untrusted objects from an exposed transport; D02 validates and bounds its own inputs earlier.

Strict record shape: no extra/missing fields. `parent` exact tuple and generation constraints enforced; kind discriminator and schemaId enforced. Limit canonical record bytes to 1,048,576 (same current document ceiling), Markdown body to 524,288 UTF-8 bytes, JSON content depth to 64 (root depth 0), total JSON value nodes plus object keys to 100,000. Apply equivalent depth/node and string byte bounds to decoding before accepting; bounded traversal with early counting, incremental byte accounting of emitted fragments, not unbounded serialization then size check. Strict UTF-8 decode (fatal on invalid bytes), reject BOM, parse bounded JSON, strict validation and canonical re-encode, require exact original bytes and SHA-256. Duplicate keys or noncanonical spelling/order fail byte equality even if JSON.parse accepts them. Bound read before parse via store maxBytes; never use an unbounded origin read. SHA-256 over raw bytes, not decoded/re-encoded string, before accepting. Never coerce an unknown format into v1 or reinterpret legacy hashes. Limit read/compare outputs to at most two bounded records, no lineage walk or unbounded diff. Return defensive copies/immutable values; bytes are copied, never alias mutable internal backing buffers.

Rationale: 1 MiB matches legacy read/write bounds, 512 KiB Markdown is conservative given encoding expansion; depth/node limits prevent hostile recursion and pathological small-token structures. This is a first narrative slice, not huge binary content. Review limit changes only with actual workload evidence. Exact number lexemes or arbitrary byte encodings are outside this JSON value model. Schema-specific exact decimal/int64 uses strings by domain agreement. JCS equality does not silently normalize Unicode or Markdown CRLF. Legacy encoding remains byte-for-byte unchanged.

## 4. Store keys and algorithms

Use one injected private `ObjectStorage` namespace. Namespace authority belongs to composition; document IDs are not bearer permissions. Fixed ASCII key prefix `document-versioning/v1/`. Genesis key `document-versioning/v1/<documentId>/genesis.json`; child key `document-versioning/v1/<documentId>/revisions/<revisionId>.json`. Genesis key is immutable unique-identity binding and record in a single conditional write, not a mutable head or separate index. No second write to establish a genesis, no multi-object atomicity assumption. Only exact refs with generation=1 route to genesis; others route to hash key. Validate tuple and key before storage I/O. `application/json` content type. Scope all operations to the injected store; no caller-provided raw storage paths, list, deletion, bucket setup or public URLs.

Proposed minimal API (asynchronous origin calls; typed results or typed errors; final symbol naming can follow agreed package conventions without altering semantics):

```ts
create(input: { documentId: string; content: Content }): Promise<RevisionRef>;
revise(input: { documentId: string; expectedParent: RevisionRef; content: Content }): Promise<RevisionRef>;
read(ref: RevisionRef): Promise<{ record: RevisionRecord; bytes: Uint8Array }>;
compare(left: RevisionRef, right: RevisionRef): Promise<{
  sameRevision: boolean; sameContent: boolean;
  left: Content; right: Content;
}>;
```

`create`: validate input, derive canonical genesis bytes/ref and key, conditional put, then bounded origin get; require exact bytes, record validation and expected hash. On an already-existing genesis, same bytes returns the same reference; different valid genesis for the same UUID is `identity-conflict`; malformed/mismatching stored content is `corrupt`. Never overwrite or return an existing different revision as the requested one. The identity-conflict classification requires existing genesis valid, same UUID and genesis shape; otherwise corruption. No separate identity allocation call.

`revise`: validate caller docId and expectedParent tuple equality before reading; read exact parent from origin, verify hash, schema, generation and documentId. Refuse missing/wrong/corrupt parent and kind/schema changes. Compare canonical content; same content returns verified parent. Otherwise construct child with exact parent ref and generation+1; canonicalize/hash, conditional put at child hash key, then bounded read and verify identical bytes. Different bytes under that key are corruption (not a new hash/overwrite). No global lock needed: the only exclusive claim is genesis per ID, protected by native conditional create. Two identical concurrent children converge; distinct concurrent children are both valid candidates, not competing mutations of one published state. Caller with stale authorized root fails D02/D04 selection even if its candidate was stored. D01 does not silently rebase or find another parent. Parent validation reads one immutable record, not a chain walk. No GC/deletion in E1, therefore a valid parent cannot be removed by a cooperating D01 writer between read and child write. External storage damage remains an error.

`read`: validate exact tuple; choose key; bounded get, raw byte digest equals ref.revisionId, strict canonical decoding, documentId/generation match, structural parent checks. Return exact content and canonical bytes. This is exact snapshot reconstruction, not proof of complete reachable ancestry or present-day membership. A missing target refuses; a missing ancestor does not require replay to reconstruct an intact target. A caller needing parent reads it explicitly and gets a truthful error if missing. New child creation always requires actual verified direct parent. No historical fallback, current-root lookup, legacy decoding or repair. Same `revisionId` with altered generation/documentId refuses even if bytes exist elsewhere. `compare`: require same logical documentId, exact read both (reuse one verified read for identical refs), return equality and the two exact values as bounded replacement comparison. Markdown presentation diff and JSON path-level operations may be later; no semantic diff promises.

### Failure and uncertainty

| Case | Result and allowed recovery |
| --- | --- |
| Invalid caller input, unsupported format/type/size | `invalid-input` / `too-large` before mutation; no hidden coercion |
| Wrong docId for parent, wrong tuple, incompatible content kind/schema | `parent-mismatch` / `incompatible-content`; no write |
| Missing requested revision/parent | `missing`; never reconstruct from latest or local fallback |
| Valid different existing genesis | `identity-conflict`; do not allocate replacement on behalf of caller |
| Malformed bytes, hash/key/record mismatch, noncanonical stored bytes | `corrupt`; no overwrite, cache fallback or self-repair |
| Transport unavailable before/during read or write; uncertain put | `unavailable`; only same exact immutable intent is safe to resubmit, never auto-mint identity |

If conditional put throws unavailable after possible dispatch, attempt one bounded origin read for the exact key with the same input bytes (one additional read only if the injected transport can still admit it). Matching verified bytes settles success; different valid genesis settles conflict; mismatching bytes corruption; missing or unavailable is still unavailable/unknown, not a definite no-write result. No unbounded retry, fallback, unconditional PUT or fresh key on timeout. Normal successful put followed by failed/missing verification is unavailable/unknown, not success. If later retry succeeds, it returns the original exact ref. No published pointer involved; an unreachable candidate can remain after crash. Callers cannot infer business operation acceptance from a successful write. D01 bounds logical origin calls, not elapsed wall-clock time. The existing S3 constructor accepts an injected S3Client but its default construction sets no explicit attempt or request timeout. Do not select that default as evidence of bounded latency. Native proof composition must inject a client with one SDK attempt per send and finite connect/request/socket bounds, including bounded body consumption and an outer owned qualification-process deadline. Exact supported pinned-client option wiring and numerical budgets are a post-ratification proof-plan obligation; no claim of hard request cancellation or wall-clock SLA from D01. D02/D04 own the application deadline/admission policy. If the adapter cannot actually settle within its selected proof bounds, stop affected native adoption rather than wrapping a still-running write in Promise.race and reporting a definitive failure. Errors and logs carry allowlisted codes, no private payload, path-derived secrets, raw exception dumps or public object URLs.

## 5. Persistence choice and alternatives

Selected distributed store: existing S3-compatible byte adapter and private configured storage, including the repository's supported SeaweedFS deployment when actually qualified. Existing S3 adapter sends `IfNoneMatch: '*'`, maps 412 to already-exists, 409 to unavailable. AWS [conditional write guidance](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html) supports that protocol model, but does not prove SeaweedFS equivalence. The actual selected native target must demonstrate conditional-create race and cross-process read with restart; no claim of disaster durability, replication or backup. Origin readback is visibility/integrity proof, not a storage-media fsync/replication guarantee. S3 must persist on supported persistent volume; do not claim volatile or deleted namespace survival. Local adapter is a fixture/developer option for independent processes over one owned root; source syncs file then hard-links, but does not fsync parent directories. No power-loss durability claim or authoritative campaign publication using local E1 fixture storage. A later native-local durable adapter would need separate directory durability proof. No cache in E1, so origin disappearance is observable. No new SQL tables or migrations; SQL is for root/operation selection owned by domain.

| Alternative | Judgment |
| --- | --- |
| Keep existing envelope/integer revision and manifest-only lineage | Cheap short-term; exact hash reads work, but independent revision lineage and domain-neutral reuse remain absent; legacy unchanged instead |
| Full snapshots in PostgreSQL with revision rows and CAS | Viable if transactional document selectors/queries become the main requirement; adds SQL custody and migrates long content into a second authority before D02/D04 root design; not needed for immutable candidate objects |
| Object-store mutable head per document | Simple single document editing, conflicts with branch-neutral shared doc identities and mission staging; introduces a second head outside campaign transaction |
| Event log/deltas/patch chain or Git/libgit2 | Useful for huge histories, merges, packing; adds replay, checkpoints, malformed patch and compaction complexity not justified by first playable slice |
| Selected immutable full snapshots + unique genesis | One direct historical get, deterministic writes and sibling-safe references, existing byte transport; storage grows with history and no global discovery. Safe with deferred retention policy and bounded content |

Capacity illustration, not measurement: 10 revisions × 100 documents × 20 KiB ≈ 19.5 MiB content before envelope/storage overhead; 1 MiB ceiling × 1,000 revisions ≈ 0.98 GiB maximum serialized records. Full snapshots are acceptable first-slice economics; no claim of realistic measured size. Compare costs are at most two record gets; create one conditional put and one verification get; revise one parent read, one conditional put and one verification get (no-op one read). Genesis no extra lookup. No deletion, listing or packing. If representative size, retained history or write/read cost materially changes, revisit delta/packing and retention with real D02 reachability.

## 6. Worked specimen

A = application-created UUID `123e4567-e89b-42d3-a456-426614174000`. Create Markdown `Harbor\r\nGate shut\n` → A/1/R1. Two missions captured R1. First derives `Gate open`, second `Gate damaged` with the same parent → A/2/R2 and A/2/R3 (distinct hashes; both stored; neither published). Repeat first exact derive → R2. Read R1 still returns literal CRLF and final LF, no replay. Compare R2/R3 returns both exact values. Attempt to derive with B documentId and A/R1 refuses before store write. Attempt second create with same A but different genesis refuses without replacing R1. If D02 selects R2 via a captured root, D04 must refuse stale root admission for R3; D01 has no path to change that root. This illustrates future branch-compatible identities, not a branch feature or implementation of domain CAS.

JSON specimen: `{"2":"two","10":"ten","a":[true,null,1]}` and reordered input have identical canonical value bytes, with key `10` before `2`. A different array order changes hash; string `"1"` is not number `1`; Unicode composed and decomposed remain distinct. Structured schemaId `example.lore.v1` pins semantics but only D02/domain schema validator determines whether that JSON is meaningful. Exact canonical record bytes can be exported by `read`; preserving the exact refs/bytes allows an authorized future relocation without recomputing identities. No public import, enumerated bundle, destructive restore, or promise that bytes alone resume a campaign.
