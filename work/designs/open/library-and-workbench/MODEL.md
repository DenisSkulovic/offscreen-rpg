# Library and Workbench E1 | collection and view model

**Standing:** proposed logical domain model following the owner's approval to persist the anatomy discussion; not a ratified contract, selected physical representation, implementation plan or permission. Baseline: `main` [`ebfad175d228d9088b5637e248febda6f4ff6eae`](https://github.com/DenisSkulovic/offscreen-rpg/commit/ebfad175d228d9088b5637e248febda6f4ff6eae). Read [VISION](VISION.md) for the motivating writer-study model and change scenarios. This document resolves the proposed membership grain for the next investigation, not all of E1. Existing [product](../../../../docs/product/storyteller/library-and-workbench.md) and [technical](../../../../docs/technical/storyteller/canonical-documents-and-packages.md) owners remain binding pending review, ratification and promotion.

**Reading status:** earlier investigation and rationale. The current component candidate is [CONTRACTS](CONTRACTS.md), [SCHEMA](SCHEMA.md) and [PROOF](PROOF.md). Their selected component scope and precise rules supersede provisional alternatives, caps, counterpart prerequisites and next-step language here; real integration offers remain in [RECONCILIATION](RECONCILIATION.md). Preserve established product meaning and accepted upstream guarantees.

## 1. Direction: govern collections, not literary taxonomy

A Library is an independently identifiable, governed collection of knowledge. It is a natural boundary for releasing a coherent selection, allocating stewardship and authorizing reuse. It is not synonymous with a user, campaign, directory, physical namespace, book, fictional universe or whole platform. Create a distinct Library when independent governance, reuse or release cadence warrants it; do not create one for every chapter or folder. Different Libraries may use the same underlying exact document without copying its bytes, provided their owners authorize that use and the storage scope is resolvable.

Three independent dimensions explain the desired structure:

| Dimension | Question | Proposed E1 realization |
| --- | --- | --- |
| Membership | Which exact content belongs to this edition? | Direct versioned document entries with rooted path and stable identity; no recursive child Library entries |
| Presentation/order | How does a reader navigate or read it? | Logical paths and deterministic bounded browse; structured literary reading order remains a future product capability |
| Semantic relation | What does this material mean in relation to other material? | Revision-bound source provenance and explicit shelf purpose; no general relationship graph, inferred continuity or graph traversal |

A `Library` is the governed form of collection in E1; do not introduce a second generic Collection aggregate with the same invariants. A folder is derived from path segments, not an independently published resource. A book is a logical authored work, potentially made of many documents (D01 Markdown limit is 512 KiB UTF-8, not a literary book-size allowance). A series is an ordered or related set of works. Books, volumes, chapters, anthologies, cross-work relations and series are useful presentation/product concepts, not required subtypes of the Library persistence engine. E1 can represent chapters as documents under meaningful paths. Where fixed reading order is needed later, add explicitly ordered work membership rather than infer literary sequence from title or lexicographic path order. A story's actual scene order is owned by D04 now, not by folder sorting.

```mermaid
flowchart TD
    L[Governed Library identity] --> E7[Exact edition 7]
    L --> E8[Exact edition 8]
    E7 --> A[Exact geography document]
    E7 --> B[Exact character revision A]
    E8 --> A
    E8 --> C[Exact character revision B]
    E7 --> M[Immutable membership and metadata 7]
    E8 --> N[Immutable membership and metadata 8]
```

This is a logical diagram: it neither requires complete physical snapshots nor selects a tree, table, graph or D01 schema for collection metadata. Physical sharing is desirable, but sharing bytes does not share access.

## 2. Identity and lifetime

| Concept | Stable meaning | Mutable selection or exact version |
| --- | --- | --- |
| Library identity | Resource under a defined owning authority, independent of reader and current participants | May have successive editions; changing title, steward or access does not re-key content |
| Edition/root | One exact immutable membership selection and its meaning-bearing collection metadata | An opaque exact reference with integrity and format semantics; friendly release label is not identity |
| Document identity | D01 logical document UUID within its authorized stable storage scope | Multiple exact sibling or descendant revisions, never a globally inferred latest |
| Membership entry | A document selected at one logical path with exact revision and domain metadata | Bound to a particular edition/root; metadata-only change can yield a new root without fake content revision |
| Shelf attachment | Named direct mount of one exact Library edition into a particular view | Captured alias, source identity, purpose and allowed scope; never a grant by itself |
| Library view | Exact composition of a campaign's selected Story Library and finite direct reference mounts | Immutable captured meaning; ongoing permission evaluated separately |
| Workbench | Mission-private working selection and proposed revisions | Lifetime scoped to mission and stage custody; not an additional campaign root selector |

The stable identities above are conceptual, not prescriptions for primary keys, public UUIDs, hashes or additional tables. D01 owns `RevisionRef` equality and record verification. D02 must bind its immutable membership/metadata and authorized stable storage scope to the selected reference, not derive scope from the current consumer, path, hash or revision generation. In particular, a same-generation sibling is not interchangeable. Do not require a globally writable document head. One document may be selected at different exact revisions by different Libraries or editions, without modifying either selection.

An independently administered reference Library may have a release selector for future eligible consumers. That selector is not a campaign read path. For the campaign's Story Library there is only D04's committed scene selector; D02's historical roots, candidates and seals do not create a competing current head. Opening preparation can build an exact private initial root for a reserved operation, but it is not publicly selected before admission/publication. D04 owns stable campaign identity and operation/scene order; D02 owns collection identity and membership. The two need not share a primary key or storage partition.

## 3. Minimal membership and navigation proposal

Prefer one direct membership entry per document identity within an edition and one exact canonical path per entry. Identity uniqueness is scoped to the edition and authorized document identity (stable storage scope plus document UUID); the eventual implementation must not conflate equal UUID strings in different storage domains. E1 should reject ambiguous duplicate document IDs within a root if the exposed lookup contract cannot disambiguate them, rather than guess a scope or probe origins. A new edition may select a newer revision of that document or change the entry's metadata without changing its underlying logical identity. Cross-edition rename or removal can be designed separately; this proposal does not commission either mutation in E1. Discard of a private candidate is not removal of committed membership.

Membership entry's logical information includes:

- Exact scoped D01 `RevisionRef`, not merely `documentId`, hash, generation, title or path.
- Canonical logical path used for browse and navigation; no host filesystem semantics or use as a storage locator.
- Immutable meaning-bearing metadata (at least role, title/label where used, visibility, and provenance; exact field vocabulary, allowed combinations and size bounds to settle with the existing document envelope owner).
- Provenance links that point at exact authorized source selections and distinguish attribution, derived material and invention. A link is evidence identity, not transitive access.

Use a canonical case-sensitive path candidate with NFC and valid Unicode, relative nonempty segments, no `.`/`..`, backslash, traversal, empty segment, or control characters. Do not silently case-fold or normalize an input into an existing document. Reject file/directory prefix ambiguity where the same logical location would be both a document and a folder; derive folders from the admitted paths. Exact Unicode comparison, length/byte bounds, reserved names, prefix semantics and cursor ordering are to be frozen after inspecting the current `logicalDocumentPathSchema`, navigation callers and data representation. Preserve existing legacy path semantics for legacy consumers. This candidate is not a commitment to expose general directory mutation, rename, move or import commands.

Within a view, a source is addressed by an authorized shelf selection plus exact member identity (or a path resolved inside that shelf). Alias is navigation, not authority; IDs and paths are not interchangeable with access grants. Do not perform ambiguous global-path fallback, e.g. resolving `Characters/Odin.md` to whichever shelf happens to contain it first. If discovery spans multiple shelves, return the source-qualified candidates, with independent authorization and bounded output. A later explicit precedence policy for composition must be recorded and versioned, not an incidental implementation order.

## 4. Direct shelves and exact effective view

An E1 Library view has one campaign Story Library selection and a finite set of explicitly selected, read-only reference shelves. Each shelf directly names an exact root/edition of an independently governed Library. No nested or recursive mounts, cycle detection framework, implicit related-story traversal, wildcard account history, or automatic update to latest. No per-shelf copied document tree. If the same source is mounted in two roles, their attachment identities and purposes remain distinguishable; sharing the underlying bytes is fine. Alias uniqueness in one view and stable attachment identity are necessary for unambiguous tool handles. Whether the same source may be mounted more than once in the initial E1 profile is an open narrowing decision; refuse unsupported combinations rather than silently merge purposes.

A view's effective meaning is a function of the exact selected Story Library root, the exact ordered or canonically normalized set of attachments (including alias, source identity/root, purpose, any permitted subset, and applicable interpretation policy), and other versioned configuration where it affects meaning. A bare set of source root IDs is insufficient: the same material mounted as world lore and as creative inspiration is not equivalent. Current entitlement, actor and access revocation are not frozen forever by this identity. An immutable selection can be historically known while its contents are no longer readable. Keep both dimensions explicit.

D04 must persist an exact effective selection at the committed scene boundary, whether by a single immutable view reference or by an exact canonical set of pins. D02 must be able to validate and resolve it, D05 must consume the same captured semantics. No mutable independent view head: the view is selected by or derived from the exact committed scene/pins. Avoid duplicating view records on every turn solely for unchanged attachments. The physical record layout, digest format and canonical ordering are still open. Policy/profile revisions remain owned by their relevant domains; do not duplicate D05's context compiler or D04's authority in D02.

```mermaid
flowchart LR
    R7[World edition 7] --> V42[Exact scene 42 view]
    R7 --> V43[Exact scene 43 view]
    R8[World edition 8] --> VB[New campaign view]
    S42[Story root 42] --> V42
    S43[Story root 43] --> V43
    SB[Other campaign root] --> VB
    V42 --> H42[Scene 42 historical selection]
    V43 --> H43[Scene 43 historical selection]
```

The references above do not imply authorization; the actual owning policy must verify permission before discovery, read and mutation, and recheck any mutable grant at adoption. Prior evidence is not a bearer capability. Search, counts, cursors, snippets, diff, cached results and provenance traversal must enforce equivalent visibility. Keep provider access separate from read permission: D05/D03 must enforce the applicable trust/data-disclosure policy before model dispatch. No claim that reading a protected text authorizes sending it to any external provider.

## 5. Worked logical specimen: editions, sharing, ambiguity and isolation

Use fictional fixture data rather than copyrighted books or actual user content. Symbolic revision labels below stand for full D01 refs and scope; they are not valid runtime UUIDs or hashes. All references are immutable by construction in the specimen. No actual code, storage or permission has been created.

### 5.1 Independently released knowledge

| Library / edition | Path | Exact revision | Entry interpretation metadata |
| --- | --- | --- | --- |
| World W / W7 | `Characters/Innkeeper.md` | world/innkeeper/r7 | Source lore; title `Innkeeper`; permitted source audience |
| W / W7 | `Geography/Bridge.md` | world/bridge/r3 | Source lore; bridge is stone |
| W / W8 | `Characters/Innkeeper.md` | world/innkeeper/r8 | Source lore; revised character description |
| W / W8 | `Geography/Bridge.md` | world/bridge/r3 | Same exact content and metadata |
| Myth M / M3 | `Characters/Innkeeper.md` | myth/innkeeper/r2 | Mythological story, potential inspiration |
| Craft K / K12 | `Dialogue.md` | craft/dialogue/r5 | Writing guidance, not game/tool authority |
| Prior story P / P20 | `Scenes/0020.md` | prior/passage20/r1 | Admitted history of P only |

W8 is a new edition even if the only difference were an interpretation-relevant title, visibility or membership change with no content changes. W7's historical meaning stays fixed. W8's reuse of bridge/r3 is legitimate only under its own authorized scope, not because hash equality grants access. Storage scope in this specimen labels trusted routing, not an accessible raw key.

### 5.2 Campaign compositions

| Consumer | Own Story Library selection | Direct reference shelves | Consequence |
| --- | --- | --- | --- |
| A at scene 42 | A42 | `world` → W7 (source canon); `myth` → M3 (inspiration); `craft` → K12 (guidance, if admitted by profile) | Both innkeeper paths exist, distinguish by shelf. No other stories. |
| A at scene 43 | A43 | Same exact mounts | Own history evolves; W8 release cannot affect it. |
| B at opening | B0 private candidate | `world` → W7; no myth or prior story | Shares W7, never A's campaign bytes or visibility. Not playable until D04 publication. |
| C at opening | C0 private candidate | `world` → W8 | Reads revised lore; A's old root remains W7. |
| D (future related adventure) | D's own root | W7 plus explicitly granted `prior` → P20 (reference only) | Can consult P20 without inheriting P's entire continuity. Unsupported E1 mount type refused. |

E1 proposal permits the existing authored world/rule reference families and the campaign Story Library. Myth/craft shelves and earlier-story attachments demonstrate the model's potential, not an immediate broadening of the current LIB04 eligibility rules; craft guidance may instead be captured through D05's versioned skill/profile owner. Compare actual required E1 reference types before freeze. The fixture may use an authored test world/rule pair with colliding paths to prove the same selection semantics without adding future mount categories. No arbitrary content uploads, live sharing, or new public endpoints.

### 5.3 Expected logical outcomes

| Request/event | Discriminating outcome |
| --- | --- |
| A resolves `world:Characters/Innkeeper.md` | Exact W7/r7 selection after current access check; never W8/r8 |
| A resolves `myth:Characters/Innkeeper.md` in the illustrative broader view | Exact M3/r2, inspiration not world fact; if unsupported or ungranted, refuse |
| A asks by unqualified ambiguous path | No arbitrary winner; require qualified selection or return separately authorized discovery matches |
| B supplies A42 or A's revision ref | Refuse without inspecting foreign origin bytes or revealing membership |
| A's myth grant is revoked | Historical selection remains recorded; fresh reads/derived results and dependent admission obey revocation, no silent replacement |
| Same W7 ref with purpose changed to inspiration | Different effective meaning; original scene capture must not be treated as equivalent |
| An unrelated account shares a tag with P | No implicit P discovery, access, continuity or authority |
| A stages revised own innkeeper and an unselected alternative | No public change until exact selected proposal is admitted; old scene root remains unchanged |
| W8 lacks a previously selected revision | A's exact W7 read cannot fall back to W8, and missing/corrupt W7 must not be disguised as a successful read |

These are candidate proof discriminators, not executed tests. E1's full proof matrix must refine failure types, side-effect assertions, scope, native conditions and bounded resource behavior. Distinguish unauthorized/unknown identities externally from authorized exact-source integrity/unavailability failures, without leaking foreign existence.

## 6. Alternatives and design-for-change

| Alternative | What it buys | Why not the E1 default |
| --- | --- | --- |
| One global or per-user tree with special directories | Easy mental model; one browsing root | Conflates stewardship, permission, version/release cadence, cross-user reuse and isolated story history; moving content can become a dangerous authority transition |
| A Library per folder/book/chapter | Independent versioning everywhere | Excessive governance and root proliferation; most groupings need presentation, not independent release authority |
| Full first-class Work/Book/Series/Edition/Relation graph now | Rich bibliographic queries and independent reading-order releases | No E1 consumer needs this entire model; adds types, integrity rules and traversal/rights semantics before use |
| Arbitrary recursive mounts | Convenient reusable compositions | Introduces cycles, alias conflicts, hidden transitive grants and unbounded query costs; direct mounts suffice now |
| Direct governed Libraries with immutable roots and separately composed views (recommended) | Independent release and authorization, direct reuse, exact historical selections, finite access surface | Requires explicit source qualification and future addition of richer literary metadata; no claim it eliminates all future migrations |

Change locality: a future book edition can select ordered scoped document refs or exact collection members without replacing D01 content identity or redefining current Library membership. A future series/relationship layer can add typed relation records between stable work/edition resources, with explicit authority and version semantics, instead of overloading paths. A published excerpt view may narrow an existing edition's permitted subset without copying bytes; grant resolution, rights and derived disclosure need design. A future multi-party campaign changes identity/campaign policy and audience projections, not immutable body format. In every case preserve old exact pins and fail closed for unrecognized meanings. No generic entity graph, plugin system, wildcard principal or placeholder public write API now. At ratification/closure transfer justified deferred obligations and triggers to permanent owners as required by [design for change](../../../../.agents/rules/target-driven-renewal.md#design-for-change-not-just-the-first-use-case); no extra backlog stubs or successor commission in this patch.

## 7. Proposed D04 and D05 boundary refinements

[AUTHORITY.md](AUTHORITY.md) extends this offer with actual transaction-local eligibility and grant rechecks, scoped member handles, role/visibility and mutation/result custody. It does not change counterpart dossiers or imply their agreement.

This is a concrete counter-offer for discussion, not counterpart agreement. Baseline [D04 BOUNDARIES](../campaign-scene-authority/BOUNDARIES.md) offers `Pins {baseRoot, authorizedSourceRoots, profileRevision, policyRevision}` and same-transaction adoption. Preserve that architecture. Refine `authorizedSourceRoots` so the exact effective view (or equivalent canonical structured pins) includes the attachment meaning, not just a root array. Bind each source handle to the authorized captured view and member (including scope, revision and immutable metadata); do not accept loose paths or hashes. The source-purpose field is a bounded domain interpretation, not arbitrary executable policy or model-issued permission. Exact types and encoding require a joint freeze.

| Consumer/operation | Required semantics | Decision still to negotiate |
| --- | --- | --- |
| D04 `prepareOpening` / `verifyOpening` | Reserved scope, private initial Story Library root, exact admitted source selection, current grant verification in admission transaction | Stable view reference vs canonical pin set; ownership and locking of grants; exact opening evidence |
| D04 `prepareAdoption` / `adoptPrepared` | Read/verify bytes outside SQL; same managed SQL transaction rechecks scope, captured view, current grants, stage seal and eligibility, adopts exact root with scene and receipt; no independent head | Exact compare-and-set/lock order, stage identity, result/receipt semantics, D06 eligibility, bounded transaction workload |
| D05 mission capture | Same exact committed/candidate view, profile/policy and scoped tool surface; no self-selected foreign shelf | Canonical mission identity/digest and evidence handles; actual read, browse, find and compare contracts |
| D05 working set | Opening/putting away a source is not a Library mutation; consult exact permitted handles; private drafts are distinct from context tokens | What state needs D02 durable custody vs D05 working-set/context and D06 execution replay; [WORKBENCH](WORKBENCH.md) recommends no mandatory explicit open/close operations in E1; exact recovery and tool boundary still to settle |
| D05 terminal result | Exact evidence and sealed selected changes, including explicit empty selection; no arbitrary publication or hidden mechanical effect | Exact roles, metadata, typed proposal shape, mutation limits and result digest binding |

D01 `create/revise/read/compare` remains the lower-level boundary. `compare` returns exact values/equality, not a rich diff; a bounded display diff can be composed later without becoming a second version engine. D02 does not expose physical anchors or layout. D06's durable operation/mission eligibility cannot be inferred from a Workbench ID. Existing D04/D05 dossiers remain unchanged; counterpart authors should acknowledge or correct this offer at an exact persisted revision before affected contracts freeze.

## 8. Candidate E1 boundary and next evidence

**Include:** stable Library identity; immutable exact roots of direct document membership and metadata; one Story Library per campaign; bounded authorized read-only direct reference mounts of supported types; exact effective view capture; scoped browse/find/read/compare (rich diff only if justified and bounded); mission-private preparation of descriptive document changes, selection and seal; D04 atomic adoption. Preserve old historical roots and legacy lanes. Folder navigation is a projection, not a separate mutable hierarchy.

**Defer:** independently editable book/series graphs and reading-order release APIs, recursive composition, dynamic other-story attachment, co-ownership/invitation, rich semantic retrieval, general archive and collaboration, user-facing import/editor, automatic source upgrades, committed rename/removal unless an essential consumer requires them, mechanics, deletion/GC and production-scale certification. No silent widening of current reference eligibility, no unsupported action through a generic CRUD endpoint. Future features require their owners and explicit reactivation.

**Before architecture freeze:** use the [creative operations checkpoint](WORKBENCH.md) and extend its actual Library/Writer source map to publication, identity and execution consumers; settle exact search, stage, seal, error and replay contracts, bind D04/D05/D06 counterpart contracts, define exact namespace/grant/role predicates and retention, compare simple membership persistence alternatives using representative workloads and query/transaction bounds. Assess source compatibility and migration strategy; build a small discriminating specimen for rooted historical reads and future composition if useful. Freeze limits, API/DTOs and storage representation only after those decisions; then self-defense and independent committee. D01 source/native adoption gates remain. No experiment or native proof executed by this conceptual checkpoint.
