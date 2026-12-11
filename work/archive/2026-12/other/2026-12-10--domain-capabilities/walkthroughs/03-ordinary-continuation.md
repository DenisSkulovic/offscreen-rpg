# 03 | Ordinary continuation and working-document lifecycle

**Standing:** shared illustrative candidate. [Standing](README.md); see [02](02-opening-passage.md) and [05](05-narrative-representation.md). Starting point: first passage published, exact story collection edition 1 in this example. Player chooses to investigate the noise near the pier. Story Play binds exact publication/option and participant; one admitted decision, attempts may retry only that decision under explicit applicable authority. No provider call on ordinary reads/reload.

## Initial context for the next task

Fresh agent task with exact profile/config, selected choice and current passage/situation. Include concise list of available collections (own + adopted sources, no full bodies). The at-hand set may contain `creative-direction.md`, `setting.md`, `characters/bob.md`, `locations/the-lagoon.md` and prior consequential documents. What should the first at-hand set be? Compare (A) no persistent availability beyond small orientation, (B) deterministic availability from accepted setup/initialization docs and recent selected changes, (C) simple bounded host-managed inventory with successful parent read/edit observations and optional explicit retention. Do not preload every body or unbounded inventory. No fixed 50-doc/4-turn policy or mandatory writer housekeeping. If initialization used same task, exact working refs are not yet canonical; only after admission capture legitimate committed references.

Separate availability from presentation of title, materialized/read body, inclusion in actual model request and usefulness. They are distinct observations, not necessarily persistent fields. A read may make an exact reference conveniently available; an available reference never grants access. A document can remain in the collection while on the desk. Clean reference eviction is not deletion or writeback. A child read is not a parent read. See [04](04-research-and-recall.md) for actual read/message comparison.

## Working view and concrete operations

Example after opening: `characters/steve.md` v1 says “Trusts Bob”; writer reads relevant range, optionally lazy-checks out privately on first edit (exact base v1). `edit_document` changes sentence to “Increasingly suspicious of Bob.” A later read in working view returns current working text; explicit committed read returns v1. A read of a huge external source returns selected bounded range, never grants write access. Path is a human label, stable identity and exact base resolved by code. No wholesale source checkout or full copy-on-read requirement. Explicit proposed canonical delete/rename differs from deleting scratch or closing reference.

```text
Initial committed edition 1           Private attempt working changes
characters/steve.md @ v1              M characters/steve.md (base v1)
characters/bob.md @ v1                M characters/bob.md (base v1)
locations/the-lagoon.md @ v1           A locations/the-pier.md
manuscript/0001.md @ v1               A manuscript/0002.md
                                      A writer-notes/future-conflict.md
                                      scratch/alternative-ending.md
                                      scratch/dialogue-ideas.md
```

Proposed writing workflow: investigate if needed, brainstorm in scratch if useful, develop coherent passage, update only consequential knowledge, revise, inspect change set. A private idea about future conflict may deserve durable private retention but is not current established fact. Compare explicit selected handles (`include` / `privateRetain` in older candidate) with explicit submission of eligible intended changes after review/discard. No literal Git repo/staging engine, compulsory diff tool, path-based privilege or implicit all-files publish. Exact source, base, content and selected working stamps captured by trusted host. A passage may be text terminal output or a selected working file: select with CAM/FND after actual tool/terminal examples. No independently editable duplicate passage text.

## Publication and next state

Illustrative submission:

```text
Passage: manuscript/0002.md
Include: characters/steve.md, characters/bob.md, locations/the-pier.md
Retain as private knowledge: writer-notes/future-conflict.md
Not included: scratch/alternative-ending.md, scratch/dialogue-ideas.md
```

Application validates intended changes and passage representation/interaction, closes creative mutation for exact selection, stages immutable objects outside the SQL transaction and uses the existing owner-controlled atomic collection + Story Play publication seam. Preserve live attempt fence, current consuming-resource authority and finance cutoff/unknown-outcome recovery. No claim that sample paths themselves authorize classification; trusted policy controls disclosure. Committed edition 2 contains accepted documents, manuscript, current knowledge and private plans in their appropriate projections. Previous exact versions remain historical. No implicit scratch or rejected alternatives admitted. Known settled unselected scratch may be disposed under actual lifetime policy; unresolved/selected bytes and effect receipts retained until safe.

After commit, update clean availability through simple host-managed policy (candidate signals: actual successful parent read/edit, recent accepted changes, optional narrow retention hints). Do not demand top-ten usefulness ranking, mandatory pin/unpin, show recently evicted list or make housekeeping an extra model call. Compare metadata-only cross-task set + isolated mutable attempt files with persistent writable desk + attempt root. For intentionally unfinished drafts, do not automatically discard meaningful work or treat it as canon; decide explicit private retention and base validation using [06](06-long-running-story.md). Failed/unknown attempt must not silently update shared settled working state.

## Physical execution trace | exact working view, mutation and selected publication

This is the principal gap discriminator for LIB/WSP/RET/CAM/DOM/FND. See [legend](README.md#physical-execution-trace--document-package-pass-2026-12-05). Begin committed C@1, document D42/version V1, logical path `characters/steve.md`, exact text `Steve trusts Bob.`. Attempt A has root W (already created, authorized), initially no private copy of D42. Illustrative symbolic identities/stamps below; model sees paths, not D42/V1/W/A. In this example `characters/` already exists in W; otherwise ensure parent by explicit authorized mkdir or approved tool composition (01).

### 1. Read, lazy checkout, edit, read again

| Step / caller -> owner operation                                                     | Input and output / state                                                                                                                                                                                              | Standing                                       |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 1. Story Play tool -> Workbench? `resolveDocument`                                   | story alias/path + bound admitted C@1/W -> committed member D42/V1, no overlay; verify exact source & scope                                                                                                           | G                                              |
| 2. Workbench? -> Collections `readSourceRange` (or `readDocument` for complete body) | exact authorized member and view -> `Steve trusts Bob.`; native TextVersioning `read(ref)` outside SQL, fresh disclosure check                                                                                        | D/E                                            |
| 3. Writer `edit_document` -> Workbench? `editWorkingDocument`                        | path, `oldText:'Steve trusts Bob.'`, `newText:'Steve is increasingly suspicious of Bob.'`; trusted key and fence, no model version IDs                                                                                | G                                              |
| 4. Workbench? -> Collections `readDocument`                                          | exact full V1 body if not already trusted/materialized; needed for exact replacement, not model context dump. A prior range read alone is insufficient to seed a complete working file                                | D                                              |
| 5. Workbench? / CAM owner transaction -> WSP `mutate` write then edit                | verify live attempt/scope/base and absence of prior copy, create exact base body (expected null) -> stamp 6, replace unique text (expected 6) -> stamp 7; atomically bind correspondence to D42/V1 and effect receipt | D/G; actual transaction composition unresolved |
| 6. Story Play tool response                                                          | `Updated characters/steve.md. Unpublished.` and optional short working handle; receipt trusted-side includes exact outcome, stamp 7                                                                                   | G adapter                                      |
| 7. Next read -> Workbench? `resolveDocument` -> WSP `read`                           | current working view resolves W/path/stamp 7, returns new text; explicit committed read still resolves C@1/V1                                                                                                         | G/D                                            |

Step 5 is a design offer, not an implementation or selected simplification. Compare seeding+editing with two native mutations inside one SQL transaction vs performing a uniquely matched replacement in ordinary code and a single create-only write (must preserve exact edit validation, resulting bytes, receipt/replay and audit behavior; explicit owner approval before adoption if replacing planned mechanics). Both require same-scope correspondence and first edit to become visible together; no network under locks. Stable per-suboperation key derivation from trusted effect identity if two effects. Read immutable base outside SQL, then revalidate actual live scope/attempt, expected view/base and absent or existing working correspondence in native SQL in accepted lock order; do not read immutable storage inside the lock. A retry resolves original receipt/bytes rather than creating duplicate copies; if existing copy appeared in the meantime, refuse or re-evaluate under original exact intent, not blindly overwrite. WSP alone cannot identify source D42 or authorize a managed edit. `recordWorkingChange` must not be a separate uncoordinated write after a successful edit; derive current stamp from WSP or update correspondence atomically in same native transaction. Unknown effect retains custody and blocks unsafe replacement. No new distributed transaction or generic receipt store.

### 2. Internal correspondence and state (conceptual, not selected tables)

```ts
// G: illustrative trusted workbench view; separate committed identity from mutable identity.
type CommittedSource = {
  collectionId: string;
  edition: number;
  documentId: string;
  versionId: string;
  path: string;
};
type WorkingRef = { workspaceId: string; path: string; stamp: string };
type ProposedChange =
  | { kind: 'add'; working: WorkingRef; targetPath: string }
  | {
      kind: 'update';
      base: CommittedSource;
      working: WorkingRef;
      targetPath: string;
    }
  | { kind: 'remove'; base: CommittedSource };
// Rename is update with different targetPath (may also change body/metadata).
// Scratch is not a ProposedChange; no implicit delete if working file disappears.
```

This shape intentionally separates source, working and desired target path. Exact class/provenance and effect identity attached by trusted consumer where required, not inferred from path, not model authority. Compare durable correspondence needed for recovery vs deriving current stamps directly from WSP and existing exact receipts; do not persist same stamp or content twice merely for convenience. RET `fileId` is not WSP contract; offer root/path/stamp to RET first, with stale path/stamp on rename or remove/recreate. If genuinely necessary, a stable working ID requires owner-selected WSP contract evolution, not a phantom identifier. Path `%` mismatch, explicit parents, NFC and final path constraints need common resolution; no silent normalization or loss of names.

At task start `available` may contain C@1/D42/V1, but `working` empty and body absent from actual context until read. After step 2 availability may record exact ref; after step 5 working overlay supersedes D42 in current working view only. Explicit committed and historical views unchanged. Rename `characters/steve.md` -> `characters/stephen.md` preserves D42; old path masked in working view, new working stamp; no automatic link rewrite unless explicitly proposed and selected. Remove intent masks base in working view but does not erase historical bytes. A newly authored doc at reused path receives new document identity if admitted, never inherits D42. Collision checks against final set and file/ancestor constraints; same-name different-source documents qualified by scope. Read-only adopted view never becomes editable by alias. Scratch separately available under explicit scope, no default canonical eligibility.

### 3. Review, seal and publish

Example current selected intent after additional writing: update D42 (V1 -> W stamp 7); update Bob D43/V2 (W stamp 8); add `locations/the-pier.md` stamp 9; add `manuscript/0002.md` stamp 10; explicitly retain `writer-notes/future-conflict.md` stamp 11 as authorized private knowledge. Scratch alternative stamp 12 and dialogue stamp 13 unselected. These stamps symbolic, not assigned by model. No more than intended selected files admitted; existing candidate `readSelected` cap eight files / 4 MiB is provisional and needs realistic scope proof, not a story product limit. Larger valid change set must have an explicit supported boundary, not silent truncation.

| Caller -> package / operation                                                                                                         | Exact input/output / state                                                                                                                                                                                       | Standing                        |
| ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Story Play -> Workbench? `listChanges`                                                                                                | current scoped correspondence and WSP metadata -> bounded add/update/remove/rename with scratch distinction                                                                                                      | G                               |
| Model terminal proposal or submit binding -> Story Play `acceptWriterSubmission`?                                                     | proposed passage/selected labels, intended private retain; compare existing reserved terminal schema vs tool selection, preserve authority and close creative mutations                                          | G; terminal contract unresolved |
| Story Play -> Workbench? `captureSelectedChanges` -> WSP `readSelected(tx, scope, {files:[{path,stamp}]})`                            | resolve all intended operations and exact base versions, freeze exact working selection with current attempt fence and trusted class authorization; copied exact bodies and stamps, removal intents without body | G/D                             |
| Story Play `validatePassage`?                                                                                                         | exact proposed text, admitted interaction requirements -> validated passage/derived choices or refusal (05); validate disclosure/class, no mechanical authority from prose                                       | G                               |
| Story Play -> Collections `prepareManagedEdition(db,textVersioning,manager,exactBase,exactChanges)` -> TextVersioning `revise/create` | original captured immutable selection (not recaptured later) -> immutable prepared candidate, exact content revisions, no canonical state yet                                                                    | D/E                             |
| Story Play `publishSealed` -> native DB transaction -> Collections `commitManagedEdition(tx,freshManager,prepared)`                   | authoritative financial cutoff and agreed locks; verify exact C@1, live fence, classes, identities; apply C@2 and Play publication/head/receipt together                                                         | D/E                             |
| Story Play after confirmed commit -> Workbench? `reconcilePublishedChanges`                                                           | accepted edition 2/member versions; refresh clean references as policy selects, WSP `closeAndDiscard` only when safe; no effect on canonical publication success                                                 | G/D                             |

After commit D42 stable identity points to new exact version V2 at C@2; C@1 remains unchanged. Manuscript 0002 and approved docs appear together; private plan retained with correct class, not established truth. Reader derives current passage and authorized options; historical choice not executable. Scratch is not in C@2. Retained unfinished drafts vs committed private plans remains existing open lifetime/visibility question, not removed here. Known settled unselected scratch only eligible for cleanup; preserve unresolved or selected material and replay custody. Unknown prepare/commit recovered by original exact intent and receipt; never recapture newer files or regenerate. No provider/Temporal/object call in native publication transaction; no raw cross-owner DML, no finance lock upgrade. Existing CAM/LIB/FND lock ordering and authority rules control, not this schematic trace.

### 4. Workbench candidate responsibility and proof

Concrete missing functions are `resolveDocument`, `editWorkingDocument`, `listChanges`, `captureSelectedChanges`, `reconcilePublishedChanges` (names G). A cohesive composition owner could implement these without a new runtime or framework; do not let generic Workbench validate story choices, decide which class a story document may enter, publish a story, create a new paid attempt or store agent history. Story Play supplies trusted bound scope and explicit product decisions. Compare reuse with ordinary technical documentation editing: edit a tracked README, rename a chapter, add private scratch, read exact historical source, submit selected changes. Same functions and no game import. Evaluate whether this warrants a dedicated package versus consumer modules; user has not yet selected placement or launched a new Design.

Discriminating provider-free/native tests to prepare (NOT RUN): lazy checkout first edit atomicity, read-your-writes, explicit historical read, ambiguous replacement, directory creation, literal path `%` mapping or explicit refusal according to selected grammar, concurrent same-document first copy, exact replay and changed-input conflict, rename/read stale hit, removal vs scratch, selected stamp stale/refusal, same text with different base identity, adopted write denial, scope disclosure, class transition, loss of acknowledgement, atomic collection+publication and postcommit cleanup. No implementation commissioned; preserve existing full safety and product obligations. Parent/child reads and next-task at-hand inventory are separate from these mutation guarantees.

## Workbench boundary continuation

[07 §2–4](07-document-workbench.md#2-concrete-physical-offer) adds a concrete reusable operation map and exact rename/path-reuse/remove/discard/selection trace. Distinguish current target namespace from committed stable base and scratch; a rename-only candidate may reuse immutable body instead of copying it, pending owner/design review. The mission-private writer custody and cross-task availability/draft alternatives remain distinct. No change to this walkthrough’s submission or admission authority.

## Concrete checkpoints to capture in subsequent design

Before and after every operation, show document identity/version/range or working stamp, at-hand inventory, actual model-visible content, changed files, intended selection, publication/checkpoint and next context. Inspect same exact reads, overlapping reads, edit followed by read, clean eviction and re-discovery. WSP/RET/FND own candidate message/availability seams; CAM owns intended creative outcome; LIB owns committed versions. No package boundary asserted by this walkthrough.
