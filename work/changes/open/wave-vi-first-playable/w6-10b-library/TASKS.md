# W6-10b | Task queue

- **Base:** latest main with WVW-08 T05a. T03 deployment schema needs no HTTP predecessor; API source uses the actual T01 and archive/guard contracts, final refusal/registration wiring consumes W6-08 T02. Preserve active RH-MAINT-01 source and receipts.
- **State:** commissioned. T01 and T02 done; the `deployment.ts` part of T03 done. **Eligible next:** catalogue and archive controller source; their refusal codes and registration follow the W6-08 T02 table, which is on its unjoined branch.
- **Contract owners:** [PLIB](../../../../designs/open/product-library/E2-CANDIDATE.md) and [CHANGE](CHANGE.md).
- **Shared locks:** `apps/api/src/{app.module.ts,config/env.schema.ts}`, `apps/web/next.config.ts`, the package exports and the lockfile (custodian).
- **DAG (source):** T01 ∥ T02 ∥ T03 deployment-schema portion; T03 catalogue/archive source consumes T01 and real read/guard contracts, with refusal-table/registration wiring after W6-08 T02. T04 viewer/UI source consumes T02, committed Library DTO contract and W6-09 T01 OwnerScope; final route wiring consumes T03. T05 test authorship after relevant contracts, native execution after T01/T03 and joined HTTP prerequisites, independent of T04. All required Change proof remains before join.

## T01 | Collections `listCollections` | PLANNER-READY

- **Depth:** high (eligibility parity).
- **May write:** `packages/platform/document-collections/src/{collections/list-collections.ts,adoption/eligibility.ts,adoption/require-adoptable-edition.ts,index.ts}`, `test/**`.
- **Read:**
  - [PLIB §3 first row, §4.1, PLIB-M1](../../../../designs/open/product-library/E2-CANDIDATE.md#41-new-acquisition);
  - `require-adoptable-edition.ts:26–60`.
- **Algorithm:**
  - Extract the root and grant eligibility predicate from `requireAdoptableEdition` into `adoption/eligibility.ts`: an ordinary mode, not retired, and a current grant for the actor. The predicate is a SQL fragment and a pure check, and it is used by both functions.
  - `listCollections(db, actor, {scope: 'mine'|'shared', q?, cursor?, limit})`:
    - default limit 50, maximum 100;
    - `q` is at most 200 UTF-16 units and matches names only;
    - keyset over `(title, collection_id)` with an opaque cursor bound to the query and scope;
    - returns `{collectionId, edition (current), title, summary?}`.
  - The `public` scope is refused as `not_available` until public visibility activates.
- **Test:**
  - Parity: every listed item passes `requireAdoptableEdition` in the same snapshot.
  - Managed, retired and foreign roots are absent.
  - A malformed cursor is refused.
  - `requireAdoptableEdition` behavior is unchanged (its existing suite).
- **Stop:** extracting the predicate would change `requireAdoptableEdition`'s lock order.

## T02 | Shared document viewer | PLANNER-READY

- **Depth:** PATCH (security of untrusted Markdown).
- **May write:** `packages/web/document-viewer/**` (`src/{document-viewer.tsx,markdown-mode.tsx,index.ts}`, `test/**`, `package.json`).
- **Read:** [PLIB §2.3](../../../../designs/open/product-library/E2-CANDIDATE.md#23-shared-document-viewer).
- **Algorithm:**
  - Props: `{body, range?: {start, end, nextStart?}, label, mode: 'text'|'markdown', state: 'ready'|'loading'|'error'|'empty'|'unavailable', unavailableReason?}`.
  - Text mode is escaped React text with optional line numbers.
  - Markdown mode uses `react-markdown` with no `rehype-raw` and `skipHtml`. URLs pass through a transform that allows only `https:` and in-page `#`, rendered as inert text unless the user clicks. Images become text. `rel="noreferrer noopener"`.
  - A range shows explicit continuation markers and is never presented as a whole document.
  - The viewer has no fetch, query, session or role imports, enforced by lint.
- **Test:** the [PLIB P-08](../../../../designs/open/product-library/E2-CANDIDATE.md#9-proof-cases-all-not-run) payloads:
  - raw `<script>`;
  - a `javascript:` link;
  - a tracking image;
  - `../` traversal;
  - a private-link probe.

  Each renders inert, and a `fetch`/`Image` spy records zero requests. The suite also checks the range markers and keyboard focus.
- **Stop:** none.

## T03 | Catalogue and archive API | PLANNER-READY

- **Release:** deployment.ts, its export and boot/schema unit tests now; release to W6-10 T01 from exact committed source. Catalogue/archive modules use real T01 and WVW-08 read/guard contracts. Serialize shared env/app/refusal writes with W6-08; no duplicate deployment enum or temporary API.
- **Depth:** PATCH.
- **Requires:** T01 for catalogue API only; the deployment-schema portion is independent.
- **May write:**
  - `apps/api/src/modules/collections/{collections.module.ts,collections.controller.ts}`;
  - `apps/api/src/modules/story-archive/{story-archive.module.ts,story-archive.controller.ts}`;
  - `apps/api/src/{app.module.ts,config/env.schema.ts}`;
  - `apps/api/src/http/refusal-codes.ts` (adds this Change's codes to the typed table);
  - `packages/domain/story-play/src/deployment.ts` and its export, with a unit test;
  - `apps/api/test/{collections,story-archive}.test.mjs`.
- **Read:**
  - [PLIB §2.2 "Enforcement", §3](../../../../designs/open/product-library/E2-CANDIDATE.md#3-api-seams-candidate-not-frozen);
  - WVW-08 CHANGE item 5.
- **Algorithm:**
  - `offscreenDeploymentSchema` in `packages/domain/story-play/src/deployment.ts`: a Zod closed enum for `OFFSCREEN_DEPLOYMENT` (`development-poc` and the other named deployments; unset allowed), the single owner of that key. W6-10 T01 extends it with `DEV_INSPECTORS`.
  - `OFFSCREEN_STORY_ARCHIVE`: a closed enum (`unfiltered-poc`). A `superRefine` accepts it only with `OFFSCREEN_DEPLOYMENT=development-poc`, composed over `offscreenDeploymentSchema`.
  - `CollectionsModule` (always registered) serves:
    - the catalogue;
    - the edition preview: `listDocuments` and `readDocument` with ranges of at most 32 Ki UTF-16 units or 128 KiB.
  - `StoryArchiveModule` is registered only when the archive is enabled. It serves the three archive routes over the WVW-08 reads.
  - **Concealment:** an erased or corrupt body maps to a 404 `not_available` with the generic body ([PLIB](../../../../designs/open/product-library/E2-CANDIDATE.md) fail-closed). An integrity failure maps to a sanitized 503. A `busy` body maps to 503 `content_busy` with `Retry-After: 1`.
  - **Headers:** `Cache-Control: private, no-store`. Both modules run under `AuthGuard` and `OwnerTagGuard`.
- **Test:**
  - The boot refusal matrix.
  - The archive returns 404 when unset.
  - Range bounds.
  - The concealed-body equality.
  - A `busy` body gives 503 with `Retry-After`.
  - Every code this Change exports maps through the typed refusal table.
- **Stop:** the WVW-08 archive reads lack exact range parameters.

- **T03 built (unit scope, fake package operations):** collection catalogue and preview routes; archive routes only with `OFFSCREEN_STORY_ARCHIVE=unfiltered-poc` under `development-poc`; schemas in `@offscreen/document-collections/schemas` and `@offscreen/story-play/schemas`; the archive document list, `edition` and history follow PLIB §3. **NOT RUN:** native SQL and real erased or corrupt bodies. Not implemented: PLIB's 429 read admission and timeouts; `listCollections` returns no `summary`.
- **Planner decision for T04:** it must label the foundation and authored opening, but the Journal route cannot return the foundation and the PLIB §3 list carries no `kind` or `provenance`.

## T04 | Archive web package and route | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T02 viewer, W6-09 T01 committed OwnerScope/layout contract and actual Library DTO contract for UI authorship; T03 route and its prerequisite source on main for final activation. No wait for all W6-09. At the Library join the actual OwnerScope source must be on the target; W6-09 can join with its picker unavailable as specified.
- **May write:** `packages/web/library/**` (`screens/archive-screen.tsx`, `components/{publication-select,document-tree,version-history}.tsx`, `queries.ts`, `server/**`, `test/**`); `apps/web/app/(authenticated)/stories/[storyId]/archive/page.tsx`; `apps/web/next.config.ts`.
- **Read:** [PLIB §2.2, §5](../../../../designs/open/product-library/E2-CANDIDATE.md#5-web-placement-and-state).
- **Algorithm:**
  - The publication selector resolves "latest" once, to a concrete publication and edition.
  - The folder tree is derived from document paths.
  - The reader uses the viewer. Version history is paged.
  - The URL holds the publication, document and version.
  - Bodies are not prefetched and not persisted.
  - The page receives `ownerTag` as a prop; `queries.ts` sets `X-Offscreen-Owner` itself and uses `useQueryClient()` (no import of `OwnerScope` or another capability `-web` package).
  - The query key includes the tag, story, publication, edition, version and range.
  - Response handling:
    - 404 clears the display and shows a generic unavailable;
    - 503 offers an explicit retry GET;
    - a stale response for selection A never replaces selection B.
  - The foundation and the authored opening are labelled.
- **Test:**
  - A historical selection survives a new head.
  - A deleted document is still reachable at its earlier publication.
  - A 404 clears the body.
  - A stale response is dropped.
- **Stop:** none.

- **T04 built (unit scope; web build passes):** `@offscreen/library-web`, `/stories/[storyId]/archive`, an Archive link on Now and the connected reference picker. For review: the web dependency rule now also allows the shared `document-viewer` (PLIB §2.3). **Remaining:** no server-side first read (PLIB §5); selection uses `replaceState`, so Back does not step through it; the picker has no search or edition preview; foundation and authored opening are unlabelled (planner). Browser and native NOT RUN.

## T05 | Native suite | PLANNER-READY

- **Depth:** high.
- **Requires:** T01/T03 for native execution with actual HTTP prerequisites joined; fixture authorship may overlap settled source. No T04 dependency for the native catalogue/archive suite.
- **May write:** `packages/platform/document-collections/test/integration/list-collections*`, `apps/api/test/integration/library.test.mjs`.
- **Algorithm:** run [PROOF G02](PROOF.md#g02-cases) on a disposable PostgreSQL 18.
- **Stop:** none.
