# PLIB-D01 | Product Library: current candidate (first-story slice)

**Standing (2026-12-06):** independently defended (review A, [record](../reviews/2026-12-06-independent-review.md)); ratified by the owner 2026-12-06 at `7aa286d42` (scope: design and canon promotion and construction planning). Not commissioned or run. Source facts inspected at `main` `678d3a522`. No source, route, schema or dependency change is authorized.

**Scope:** the Library seams the first story uses: the reference picker at story creation, the committed archive and exact document history inside Story Play, and the shared read-only document viewer. The broader Library vision is kept in §7 as named future evolutions, not narrowed. Shared contracts are linked, not restated: [lifecycle and publication](../CONVERGENCE.md#3-publication-and-the-historical-checkpoint), [spoiler deferral](../CONVERGENCE.md#6-developer-poc-scope-spoiler-deferral), [Wave V construction boundary](../CONVERGENCE.md#7-wave-v-provider-free-construction-boundary), the browser journey in [FSX](../first-story-experience/E2-CANDIDATE.md). Provenance of earlier drafts: [PLIB E1 at `a86e04ecc`](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/product-library/E1-CANDIDATE.md) and [its convergence](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/product-library/E1-CONVERGENCE-R1.md).

The user-facing Library is distinct from [LIB-D01 Document Collections](../../2026-12-10--domain-capabilities/document-collections/PROPOSAL.md), the generic versioned storage and permission capability underneath. The manuscript remains primary. The design works for a story about an individual, a city, microorganisms or a society: no mandated character or world ontology, category, file or folder template.

## 1. Selected for the first story

1. **Reference picker:** optional, 0–4 exact reference editions at creation, over LIB adoption, with the adoption rechecked at T0.
2. **Archive and document history:** committed documents and exact retained history read through Story Play with `requireCurrentParticipant(read)`; exact edition and version, never latest substitution; the committed foundation and an authored opening included.
3. **WVW-08 T05 `readDocumentHistory`** (an additive read), with `story_publication_document` kept (exact publication identity and passage protection) and no `disclosure` column.
4. **Shared presentational viewer** `packages/web/document-viewer`, used by PLIB and [DWB](../story-workbench/E2-CANDIDATE.md); neither imports the other's feature package.
5. **No spoiler UI in the POC** ([CONVERGENCE §6](../CONVERGENCE.md#6-developer-poc-scope-spoiler-deferral)): the archive is unfiltered and restricted to the POC deployment.

Owner direction (2026-12-05): spoiler functionality is not designed for the developer POC. The owner approved keeping authorized committed document browsing, exact history, reference selection and separate DWB inspection, and deferring classification, disclosure metadata, reveal controls and preference persistence. This is an approved scope deferral of that feature, not ratification of this candidate. Production reader spoiler intent is retained for a later evolution.

## 2. Surfaces

### 2.1 Creation: the exact reference picker (composed by FSX)

```text
New story
  Story prompt           [ The seven islands elect their next council ... ]
  Reference collections  (optional, 2 / 4)
    Island folklore       edition 17   [Remove]
    Maritime history      edition  3   [Remove]
    [+ Add reference]
      My collections | Shared with me | Public (only when eligible and activated)
      [ Search collection names ]
      Island folklore       edition 17     [Preview] [Add]
  These exact editions stay with this story even if their sources change.
  [Begin story]   (FSX and DUR own quote, consent, submission and recovery)
```

- The picker opens only on request. A zero-reference launch has no extra wizard step and no network dependency. An optional list failure never blocks a valid launch; an unavailable list is never shown as empty. A selected item keeps its exact edition and explicit Remove even when a refresh fails.
- **Add is local form state, not adoption.** Preview is an ordinary read with no adoption grant; bodies are not prefetched. The current edition is the default; a named, eligible historical edition may be chosen through ordinary Library history when supported. At most four distinct collection ids. The client never sends an alias, title, role, `alreadyAdopted`, current-head sentinel or grant assertion.
- Editing the selection invalidates the quote. Edition 17 is never silently replaced by 18, and a failed pin is never silently removed: the premise and other pins stay, the affected item is marked, and the player re-selects explicitly. An unknown launch outcome is FSX's same-operation status check, not a new submission. Replay resolves the receipt first and never treats a committed adoption as a new acquisition.
- Composition (selected): `@offscreen/stories-web` owns a creation-specific picker inside its form, fed by the owner-scoped `GET /collections?usableAsStoryReference=true` read. PLIB owns that read contract, its eligibility rules and the exact-pin DTO. No component crosses web packages and no wiring leaf sits in `apps/web`: a Server Component cannot pass callbacks to a client component, and an app leaf would hold composition logic. A shared library-web picker is reconsidered when a second consumer exists.

### 2.2 Story archive (secondary to play)

```text
The Seven Islands  [Back to story]     Archive
  Publication [Latest committed: 12 ▾]
  Documents                         Reader
    manuscript/                     Council charter
      0012.md                       Publication 12 · exact edition 13
    politics/                       Document version v7
      charter.md                    [Read] [Version history]
```

- One route, not a parallel story-state system. Folders derive from document paths; no folder schema is invented. It supports root and deeply nested paths, long names, documents deleted at their original publication, renames, and exact version history.
- Read mode shows the committed corpus at a chosen publication and exact version. "Latest" is resolved once to a concrete publication and edition for paging, with an explicit latest-publication affordance when the story advances. A historical selection is never replaced by latest. Historical choices are not executable here; there is no writer editing and no generic collection sharing control.
- The committed **foundation** and an **authored opening** are archive-visible, labelled as such. The foundation never appears as a scene, a choice, or in the playable Journal, and its provisional work is never exposed. A story with no publication has a genuine no-archive state.
- **POC form:** a read-only explorer over the exact committed story collection that shows all permitted committed names, paths, bodies and versions. No spoiler toggle, hidden placeholders, class, reveal setting or preference mutation. The selection (publication, document, version) may live in the URL and is still subject to current authority; private bodies are not persisted in browser storage. **Enforcement:** the unfiltered archive exists only when the API config `OFFSCREEN_STORY_ARCHIVE=unfiltered-poc` is set. The Nest archive module registers its routes only then; otherwise the routes do not exist (404). `env.schema.ts` gains an explicit allowlist: that value is accepted only together with `OFFSCREEN_DEPLOYMENT=development-poc`, and any other or missing deployment identity refuses to boot (a `superRefine` on the schema, which today drops unknown keys). Unset means off. `OFFSCREEN_STORY_ARCHIVE` is a closed enum (`unfiltered-poc` only); any other value refuses to boot. The deployment identity is declared by configuration, so a production deployment that copied development configuration would also need `OFFSCREEN_DEPLOYMENT=development-poc` set; deployment review owns that guard. No browser flag, header or ACL can enable it. Production archive access needs the later classification evolution of [shared contracts §6](../CONVERGENCE.md#6-developer-poc-scope-spoiler-deferral), not a configuration change.

### 2.3 Shared document viewer

`packages/web/document-viewer` is one pure read-only component. It accepts an already authorized body or range and display metadata from the owning feature, and supports raw text, optionally safe Markdown, line numbers and range location, loading, error and empty states, and explicit size and truncation or continuation markers.
- It has no API call, session, role, path resolution, storage, query cache, diff or grant. Working, committed or adopted labels come from the owning route; authority is never inferred from a filename or styling.
- DWB supplies its own fetch, audit, retention and revision identity. The archive cannot import the DWB feature and DWB cannot import the library feature; the viewer imports neither.
- Escaped React text is always available as the read mode. Markdown is an optional reader mode via the maintained `react-markdown`: skip raw HTML, no `rehype-raw`, no remote images or embeds, no unsafe protocols or untrusted plugins; links are inert text or explicitly initiated under a safe link policy (no referrer, no automatic fetch); never `dangerouslySetInnerHTML`. A ranged fragment is never presented as a whole well-formed document. The renderer is qualified before the richer mode activates; the pin is not yet installed or proven.
- Large documents are never rendered unbounded or silently truncated: exact ranges with stable continuation. The LIB maximum of 8 MiB per document is not a default HTTP or render payload.
- Placement: in the design system only if it remains a product-neutral presentational primitive used by both real consumers; otherwise a real common lower-level package through architecture review.

## 3. API seams (candidate, not frozen)

Nest only; bounded Zod DTOs; native GET queries; the cookie-authenticated actor is server-derived; no Next BFF or second admission path. Private responses carry `Cache-Control: private, no-store`. GET reads only; no paid work or business mutation. The guarded browser protocol and `X-Offscreen-Owner` per [FSX §6](../first-story-experience/E2-CANDIDATE.md#6-session-incarnation-h3-g06-cf-8).

| Logical read | Candidate request and result | Owning operation |
| --- | --- | --- |
| `GET /api/collections?usableAsStoryReference=true&scope=mine\|shared\|public&q=&cursor=&limit=` | Currently eligible ordinary roots `{collectionId, edition, title, summary?}` with an opaque next cursor; no body, owner contact or ACL. A candidate observation, not an admission promise. Public scope only after public visibility activates. | Collections `listCollections` (a new read; WVW-01 has no adoptable catalogue list) |
| `GET /api/collections/{collectionId}/editions/{edition}/documents` and `…/documents/{documentId}?versionId=&start=&end=` | Preview an exact authorized ordinary edition: a metadata page or a bounded range with exact identity and next start. Named history needs a current named grant; a public-only edition must be the current head at every read. No fallback to a new head. | Collections `listDocuments`, `readDocument` |
| `GET /api/stories/{storyId}/publications?cursor=&limit=` | Member-scoped publication metadata for choosing an archive checkpoint; the same read as the FSX Journal, not a second store | Story Play, Stories membership |
| `GET /api/stories/{storyId}/archive?publicationId=&cursor=&limit=` | `{publicationId, edition, items, nextCursor}`: permitted committed document, version and path metadata at the selected publication; latest is resolved once | `readArchive` (WVW-08 T05, no spoiler parameter) |
| `GET /api/stories/{storyId}/archive/{publicationId}/documents/{documentId}?versionId=&start=&end=` | `{publicationId, edition, documentId, versionId, path, text, start, end, nextStart}`; the version must match the edition. A private, unrelated or missing item is a concealed 404 | `readArchiveDocument` (WVW-08 T05) |
| `GET /api/stories/{storyId}/archive/{publicationId}/documents/{documentId}/history?cursor=&limit=` | Retained versions at or before the selected publication, each with its own eligible publication; a removed document stays reachable at its earlier checkpoint | `readDocumentHistory` (WVW-08 T05, an additive operation) |

Limits and semantics: strict known scopes and fields; exact UUID and edition types from the owners; no client override, mode, access tier, actor, adopted pin, alias or storage path. Catalogue limit 50 default and 100 maximum; keyset cursor with an immutable unique tie-breaker, bound to the query, scope and exact publication or edition; a cursor is never authority. Catalogue search is bounded (200 UTF-16 units) and matches names only; body search belongs to RET and the ordinary Library. The catalogue sorts by `(title, id)` with documented live-list drift; no snapshot guarantee; de-duplicate by id; never treat a partial page as total. Exact-edition archive paging is stable; each page repeats authorization and the exact view. Ranges reuse the LIB and RET well-formed UTF-16 boundaries with an exclusive end; the candidate maximum is 32 Ki UTF-16 units or 128 KiB UTF-8 per body response on safe scalar boundaries, with `end` and `nextStart` explicit and no silent clipping. Every nontrivial fetch has a timeout and cancellation. No raw object URLs and no unbounded archive dump.

Errors: 400 invalid query, cursor or range; 401 unauthenticated; 404 for a missing or ineligible resource, with the same body (wrong story, member or public version included); 409 only when safe to tell the caller that the selection is stale, without revealing a revoked source; 422 for violations such as more than four or duplicate pins; 429 bounded read admission; 503 for an integrity or read failure, sanitized, with no partial success and no latest fallback. Error codes follow FSX. An identity-incarnation mismatch follows the selected protocol, not an ordinary conflict. Query caches are hints, never grants. No automatic mutation retry.

## 4. Authority and integrity

### 4.1 New acquisition

- Collections lists only current, ordinary, eligible scope before returning observable fields, counts or rank. Managed roots never appear in the ordinary catalogue. Opening a picker reserves no access.
- Public-only discovery stays unavailable until its ordinary visibility contract is implemented and proven; the named and owned slice is genuine and preserves the broader public intent.
- Lock order for existing resources: story root, member row, sorted profile roots, sorted collection roots, Play attempt, working set. `requireAdoptableEdition` checks the active ordinary exact edition under the source root lock and the consumer persists its FK in the same transaction. A public-only reader's edition must still be the current head at admission; a named collaborator with a current grant may select a retained eligible version after the head advances. A revoke or retire before the locked check denies a new adoption; an adoption that committed first survives later source changes.
- Replay of an already committed acquisition resolves the current consumer authority and receipt, not a fresh source check. No pin registry, no copied bodies, no upstream subscription, no revalidation on ordinary play. Rights or legal withdrawal is separate from ordinary retirement. Financial admission and idempotent launch belong to CAM, DUR and FSX; there is no selection-time charge.
- A built-in prepared experience is not authority over a private source: authored compositions may have zero to four exact references, each independently authorized.

### 4.2 The archive is a purpose-specific projection

- Fresh `can_read` plus current **membership**, not merely a publicly readable story. In one owning read transaction, call `requireCurrentParticipant(tx, {storyId, userId, capability: "read"})` first; it locks the member row `FOR SHARE` (not the story root) and checks read. Member-removal and capability writers lock the story root, then the member row `FOR UPDATE`; there is no read-to-root lock upgrade.
- Then select the publication belonging to this story, its exact managed collection association and edition, and only exact membership at that edition. Collections' ordinary reads refuse managed roots (`authorizeRead`, `editions/read.ts`), so Collections adds a trusted-caller exact read pair, `listDocumentsAt` and `readDocumentAt({ref, authorize(tx), versionId?})`, running the same `liveAt` and edition checks inside the caller's transaction, mode-agnostic, with no latest fallback; a `versionId` that is not live at the edition is not available. Story Play composes them after `requireCurrentParticipant(read)`. They are built on the post-WVW-10 content store. Unchanged versions are read as the same immutable version at the selected edition. Scoped story, collection, document and version identity is required; never substitute latest, join on path alone, or read a client-supplied version divorced from its edition. Missing or inconsistent exact membership or body fails closed; an erased or corrupt body reads as a generic unavailable, never a server error or a substitute.
- Never query working files, scratch, retained private drafts, receipts or adopted sources. A missing publication or member gets a concealed 404; public story readers do not get the archive. The transaction commit is the disclosure cutoff relative to a revocation commit. No SQL lock is held across HTTP transmission, and no recall of a lawful response is promised.
- DWB's separate grant never turns a player endpoint into a developer endpoint.
- The archive projection uses `kind` and the admitted edition, never numeric scene assumptions: an authored opening is playable at sequence 1 and a generated opening at sequence 2.

### 4.3 Findings and gates

| ID | Severity and latest point | Evidence and proposal |
| --- | --- | --- |
| PLIB-H1 | High for the exact membership and history contract; before WVW-08 T01 and T05. Counterpart review 2026-12-06 confirmed the binding and found the missing Collections read; the correction is the exact read pair (§4.2), planned in WVW-08 T05a | CAM and LIB confirm the exact publication-to-managed-edition binding (the foundation and authored opening included), scoped immutable version and history reads, complete retained state for future navigation and fork, and no fallback to current. Keep passage-role protection and provenance; keep `story_publication_document` without `disclosure`. No disclosure-only table or version advance for the POC. |
| PLIB-H2 | High activation gate; before the first protected client read | The current AuthGuard proves a session, not an incarnation or read capability. [FSX §6](../first-story-experience/E2-CANDIDATE.md#6-session-incarnation-h3-g06-cf-8) and UI-D01 G06 must hold. No workaround route and no cached-body fallback. |
| PLIB-M1 | Medium; before dependent UI freeze | An additive Collections `listCollections`, keyset-paginated, filtering ordinary and unretired roots and sharing one eligibility predicate with `requireAdoptableEdition`; a parity test asserts every listed item adopts. No reopening of WVW-01 core. Public visibility, copy and retire/restore stay held. |
| PLIB-M3 | Medium; before archive UI freeze | `readDocumentHistory` is an explicit paginated operation composed over Collections history, not the generic LIB history exposed directly. |

## 5. Web placement and state

```text
apps/web/app/(authenticated)/stories/new/page.tsx                 FSX mounts the picker
apps/web/app/(authenticated)/stories/[storyId]/archive/page.tsx   NEW   thin page
packages/web/library/             NEW  reference picker, archive screens, queries, exports
packages/web/document-viewer/     NEW  shared pure viewer (also used by DWB)
apps/api/src/modules/{collections,stories,story-play}/            thin controllers and DTO mapping
packages/platform/document-collections/                           list and exact reads
packages/domain/story-play/src/{publication/archive.ts,archive/}  MOD  WVW-08 T05 reads
```

Expected first slice: one feature package plus the viewer, two route mounts, 3–6 components, 2–3 existing owner read extensions, no new table, migration or deployment, no backend PLIB package. No capability schema or authorization in the viewer.

| State | Owner and handling |
| --- | --- |
| Form pins, dialog, search | FSX local state for pins; the picker's transient controls are local. No adoption persists until launch commits. |
| Catalogue, preview, archive | The server is the authority. Server-only initial reads with cookie forwarding and no-store; TanStack Query when paging or refetch warrants it and G06 is qualified. Plain fetch plus owner Zod schemas; no custom cache. |
| Query identity | Session incarnation, tier, story or collection, exact publication, edition and version, filters, range. Dev and player keys and DTOs are distinct; no shared placeholders; no credentials in keys. Private body caches are short-lived and purged on scope departure and abort. No persistent browser body cache. |
| Selection and URL | Exact publication, document and version may be URL state; an unauthorized deep link gets a generic unavailable. Private bodies are not prefetched. |
| Error and loading | Skeleton, never empty; 503 offers an explicit safe GET retry; 401 goes to sign-in with no body cache; 404 is a generic unavailable and clears the previous display; 409 refreshes or re-selects explicitly; a stale response A cannot replace current B. Keyboard focus, semantic headings and buttons, loading announcements, no hover-only tree. |

## 6. Rejected alternatives

- **A generic file browser over the managed collection:** fewer endpoints, but raw history and no story authority. Reuse authorized exact data access inside Story Play instead.
- **A separate archive store:** simpler UI queries, but it duplicates truth and drifts. An owner-scoped projection plus a dumb shared viewer is preferred; exact as-of queries and DTO composition need native proof. Evidence that would reverse this: joins that cannot project exact editions efficiently at representative long-story size, or composition that violates the dependency rules. The response is bounded indexes or an authorized read projection, not a second authoritative store.
- **Raw Markdown always, or a custom parser:** escaped text is the cheapest faithful mode; richer rendering adds parsing, link and network surface and is qualified before use.
- **A Library backend service, CMS, materialized second copy of collections, or new search service:** none is required by the first-story use cases.

## 7. Broader Library vision (future evolutions, kept and not narrowed)

These capabilities remain intended product behavior. They are retained, not delivered, selected as new scope, or deferred by this candidate. WVW-01 explicitly holds copy, public visibility, retire/restore and HTTP routes; the first playable priority is the staged scope, not a cancellation of those held capabilities.

| Evolution | Retained behavior and owner |
| --- | --- |
| **My collections** | Create, organize, search, edit Markdown, move, rename, remove and restore documents, exact edition and version history, reversible collection retirement and restore. Collections owns CAS, receipts, versions and lifecycle. |
| **Sharing** (shared with me) | Named Owner, Editor and Reader grants; full retained ordinary history while eligible; a sharing warning about past content and creative reuse; the last-owner invariant. No per-document ACL yet (owner selected). |
| **Discovery** (public) | Live current-head-only read; unshare and retire remove new discovery and use; public readers cannot edit. An independent copy is new private ownership of exact eligible content, with no upstream update and no ACL inheritance. Adds an ordinary owner operation, DTO and UI tab without archive changes. |
| **Reuse** | Live browse, independent copy and story adoption stay clearly distinct. An exact adoption persists through ordinary upstream edit, revoke and retire; no source rights or arbitrary export through a pin. Later story configuration changes and forks remain CAM and AUTHZ owned. |
| **Document management and organization** | Derived path folders by default; empty folders, tags, curation and recency remain open PLIB questions; RET supplies bounded lexical, grep and history search (passage-level ranked search, OD-5), with later semantic evaluation if warranted. No new search engine or ontology. Storyteller profile discovery and copy stay a Storyteller feature, not a second profile store. |
| **Production spoiler experience** | Story-level deliberate reveal, default hidden, inherited by new versions, with immutable historical disclosure ([library and workbench](../../../../../../docs/product/storyteller/library-and-workbench.md)). A later evolution adds a nullable class column additively and decides how unclassified POC history is treated. The earlier alternatives (neutral hidden placeholders versus listed hidden paths; session-local versus persisted preference; sparse per-version introduction rows with a read algorithm for carry-forward; class-only edits refused as recoverable on no-op versions) are preserved in the [prior drafts](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/product-library/E1-CONVERGENCE-R1.md). Public fiction readers do not inherit archive access; a new explicit audience projection belongs to Story Play and AUTHZ. |
| **Editing ordinary documents** | Reuses exact CAS and operation receipts; a managed story corpus is never edited through Library routes. |

Native collection mutations, content rights and legal withdrawal, sharing invitations and moderation are prerequisites of their own successors and are not fabricated here.

## 8. Counterpart obligations (open)

| To | Obligation |
| --- | --- |
| LIB | `listCollections` with adoption parity (PLIB-M1); the trusted-caller exact read pair `listDocumentsAt`/`readDocumentAt` after WVW-10 (§4.2); confirm public-only staleness and limits. No change to the adoption transaction. |
| CAM, WVW-04 | An exact `(collectionId, edition)` array with no alias or grant assertion; eligibility checked on new acquisition only; server-derived alias; atomic receipt and admission with FSX and DUR; replay after source revoke. |
| CAM, WVW-08 | T05 `readArchive`, `readArchiveDocument` and `readDocumentHistory` over exact publication, edition and version; no spoiler parameter; the foundation and authored opening visible; passage protection kept; `can_read` with the current member. |
| FSX | Form ownership and picker composition, exact pins, quote invalidation, the shared Journal publications read, and the archive route. |
| DWB, LWP | Reuse only the pure viewer; DWB owns inspection, private reads, audit and retention. No shared cache or DTO. |
| AUTHZ | Member archive versus a later public audience; ordinary versus adoption purpose; current authorization; session convergence. No new grant or ACL. |
| RET | Existing text and range semantics. Ordinary body search, if added, filters before observable results. No player raw search of managed, working or adopted content. |
| DUR, SCP | Pins affect the quote and launch digest under the real owner admission; prepared catalogue references use the same validation, never a fixture bypass. |

## 9. Proof cases (all NOT RUN)

| ID | Discriminator and expected result | Owner |
| --- | --- | --- |
| P-01 | Owner, named, public (when activated), revoked, retired, managed and foreign ids: no unauthorized title, body, count, history or preview; a stale public edition is denied; a named eligible history accepted | LIB, AUTHZ native, Nest |
| P-02 | Two connections race source revoke, retire or head update against launch: one acquisition order; an existing adoption survives ordinary upstream changes; replay makes no second adoption, story or charge; a direct preview after revocation is denied | LIB, CAM, DUR |
| P-03 | Zero, one and four eligible pins accepted; duplicate, fifth, foreign or invalid refused by the server; a stale selection keeps the form and invalidates the quote; no auto-resend on unknown | CAM, FSX |
| P-04 | v1 then v2; an unchanged v2 carried across a later edition; rename, remove, restore, body ABA. Exact membership, version and history, including the committed foundation and authored opening, are correct; missing or corrupt exact state fails closed; rollback exposes nothing partial; old passages cannot be altered | CAM, WVW-08 native, API |
| P-05 | A read-only current member is allowed with no play or admin capability. A revoked or non-member, a public fiction reader, cross-story document or version, raw collection or adopted pin, and working, scratch, draft or receipt requests are concealed or refused. The dev POC archive shows all eligible committed documents. Without `OFFSCREEN_STORY_ARCHIVE=unfiltered-poc` the archive routes return 404; with it and any `OFFSCREEN_DEPLOYMENT` other than `development-poc` (including unset) the API refuses to boot; no client override exists | AUTHZ, Story Play API |
| P-06 | A delayed response after a selection change, re-login, same-user session change or player/dev switch shows no stale body, shared placeholder or cross-scope prefetch; 401, 404 and 503 stay distinct | FSX, PLIB, DWB browser, G06 |
| P-07 | An 8 MiB Unicode document, an astral pair at a range boundary, exact end and continuation, a missing or corrupt body with no latest fallback, bounded pages, malformed cursors and limits refused; 1,000 editions measured with explain before any new index | LIB, RET, PLIB |
| P-08 | Malicious Markdown (raw HTML, `javascript:` URL, image tracking, relative traversal, private-link probe) renders as escaped or safe text with no automatic network request; keyboard focus and accessible loading and error states | shared viewer, PLIB, DWB UI |

The easiest mistake is reusing a managed-collection file browser without current story authority; P-04 and P-05 falsify it. The strongest cost of owner-scoped projections is several scoped DTOs and potentially expensive historical joins; they are safety boundaries, so measure native behavior before optimizing. No new durable state is required by PLIB.

## 10. Source facts

| Anchor | Finding |
| --- | --- |
| `AGENTS.md`, `.agents/rules/{architecture-boundaries,review-policy,stack-web}.md` | Thin apps; no capability-to-capability web imports; real shared UI only; conventional mechanisms |
| `apps/web/app/(authenticated)/account/page.tsx`, `apps/web/src/server/session.ts` | `requireUser` and `fetchSessionUser`: server-only cookie forwarding, no-store, bounded request; 401 is distinct from unavailable. Identity bootstrap is not resource authority |
| `apps/api/src/modules/auth/{identity.controller,auth.guard}.ts` | The guard verifies the cookie session and does not authorize documents or stories |
| `apps/web/package.json`, `packages/README.md` | Only authn-web and design-system exist; no Library activation; story and collection source and routes are absent |
| [library and workbench](../../../../../../docs/product/storyteller/library-and-workbench.md), "The story collection is the story's world" | Archive: current members with read, exact publications, committed corpus and history; the production reader spoiler rule is future intent |
| [security and trust boundaries](../../../../../../docs/technical/platform/security-and-trust-boundaries.md) | Ordinary named history and public-head policy, frozen adoption, no general adopted-source browsing, a distinct reader projection, writer privacy |
| [Wave V ratification](../../2026-12-10--domain-capabilities/E2-BASELINE-CANDIDATE.md) §§10–11, [LIB E2](../../2026-12-10--domain-capabilities/document-collections/E2-CONSOLIDATED.md), [AUTHZ selected policy](../../2026-12-10--domain-capabilities/collaborative-access/E1-SELECTED-POLICY.md), [CAM E2](../../2026-12-10--domain-capabilities/campaign/E2-CONSOLIDATED.md) | Immutable PostgreSQL content, exact editions, Story Play archive and current story authorization; no second authority |
| WVW-01 T02–T04 (`listDocuments`, `readDocument`, `listDocumentHistory`, `getCurrentEdition`, `requireAdoptableEdition(tx, actor, pin)`) | Public visibility, copy and retire/restore held; no adoptable catalogue list |
| [WVW-04](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-04-stories/ISSUE.md) T02 | `createStory`, `saveConfiguration`, `readCaptureForAdmission`, membership; reference PK `(story_id, configuration_revision, collection_id)`, at most 4, exact FK edition, server alias |
| [WVW-08](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-08-writer-publication/ISSUE.md) T01, T04, T05 | `readArchive` and `readArchiveDocument`, publication-document identity, member share lock and `can_read` (not play); internal publication transaction only; tests NOT RUN |
| [http contract](../../../../../../docs/technical/platform/http-api-and-client-contracts.md), [identities](../../../../../../docs/technical/platform/identities-and-access.md) | GET truth, concealed 404, no-store; the guarded session-incarnation boundary is selected and its route reconciliation (CF-8) is pending |

Baseline references: Next [Server and Client Components](https://nextjs.org/docs/app/getting-started/server-and-client-components) and [data security](https://nextjs.org/docs/app/guides/data-security); TanStack Query [cancellation](https://tanstack.com/query/latest/docs/framework/react/guides/query-cancellation) and [keys](https://tanstack.com/query/latest/docs/framework/react/guides/query-keys) (consume the abort signal; unmounted queries can still populate cache); [react-markdown security](https://github.com/remarkjs/react-markdown#security).
