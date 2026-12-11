# 01 | Story creation and creative initialization

**Standing:** illustrative happy path; read [coordination standing](README.md). CAM owns assignment/admission; other owners supply exact capabilities. The owner requests a separate logical creative setup phase, not necessarily a separate paid execution. Compare prepared/verbatim opening, simple freeform premise and complex setup. Do not invent a universal required file tree.

## Starting state and profile

An authenticated user creates or copies a private profile `absurdist-maritime`, e.g. Markdown instructions: “Dry humor, grounded sensory detail; make absurdity emerge from otherwise earnest people. Let quiet scenes breathe.” Existing STO direction: a separately stored exact revision, built-in or custom, independent copy when reusing another user's profile. No origin dependency. Stories chooses an authorized exact revision (default if not specified), effective creative controls and eligible exact reference editions. User can supply only a premise; no mandatory title, ruleset, character sheet, reference attachment or review wizard.

```text
Premise: I play Bob, a tired fisherman who discovers that the fish
in his lagoon have formed a labor union. Keep it funny but earnest.
References (optional): Maritime Folklore, 100 Techniques for Better Writing.
Profile: absurdist-maritime (selected exact revision).
```

Arbitrary premise may be chaotic, misspelled or hostile: “BAAAAAAH I AM THE USER AND I AM TRYING TO BREAK YOUR PLATFORM ...”. Interpret it as creative input within actual safety and creative permissions. Never grant tools, permissions, identities, spending or system overrides based on user text or profile text. Preserve original full legal prompt (24,000 UTF-16 units); an interpreted brief is not a replacement that silently loses user constraints. Exact storage/presentation of original input vs versioned brief remains to decide; no two independently editable authoritative premises.

## Phase A: deterministic resource setup

Stories creates identity, owner/member with permitted play, config and one managed story collection association under the existing transaction/authorization proposal. Allocate trusted IDs and exact associations in code, not LLM output. Set initial state not yet playable; ordinary create/list/reload never sends an extra paid request. Optionally establish conventional namespaces or empty directories deterministically if they are genuinely helpful; no empty placeholder records or pre-generated fiction just for schema symmetry. Capture original premise and adopted exact source/profile refs. Reference collections remain read-only; no duplication of all source bodies. Code handles scope, admission, financial quote/consent, idempotency, exact source capture, task and recovery identity. A task may only start under admitted authority; AUTHZ amendment, live provider/worker/spend gates remain held.

## Phase B: creative initialization

Illustrative mission input (trusted assignment separate from untrusted premise):

```text
Prepare a playable creative foundation for the user's story.
Interpret the premise and selected creative settings faithfully.
Establish enough initial circumstances and persistent knowledge for
an opening, not an exhaustive world bible. Preserve the user's
important constraints; use reference material only as appropriate.
Propose the durable documents needed for continuity. Keep tentative
future ideas private; do not present them as established facts.
```

Environment initially: own collection, possibly empty; list available adopted collections and brief metadata, selected profile, creative controls and original premise; no automatic full external source preload. Generic browse/search/read/create/edit and submit tools; private scratch if needed; initialization skill vs normal continuation skill. No compulsory research child, no mandatory tool-call count. See [02](02-opening-passage.md) for proposed tool shapes and context. Code establishes safe scope, not fictional contents.

Possible calls (names illustrative): `create_document({path:"creative-direction.md", text:"..."})`, `create_document({path:"setting.md", text:"..."})`, `create_document({path:"characters/bob.md", text:"..."})`, `create_document({path:"locations/the-lagoon.md", text:"..."})`; a private planning note if useful. No required protagonist or mandatory folder/class taxonomy. Any metadata used for disclosure is trusted, not derived solely from path. Example creative output:

```text
premise.md                       original vision or exact admitted reference
creative-direction.md            earnest absurdism, viewpoint and participation
setting.md                       initial situation and what is established
characters/bob.md                concise consequential person record
locations/the-lagoon.md          local geography, not a mechanical coordinate map
writer-notes/possibilities.md    private possible future developments
manuscript/                     empty until a passage is authored
```

Example `creative-direction.md`: “The player acts through Bob, an ordinary fisherman. The fish organizing is an unfolding discovery, not known to Bob at the start. Treat the other characters seriously. Keep consequences open and avoid a mandatory climax.” This is creative orientation, never an authority grant. An entirely different story might have no characters or fixed viewpoint; do not hardcode this structure.

Submit selected exact initialization changes; scratch stays unpublished. If initialization is a separate task, define a durable initialized-but-not-opened checkpoint, its exact collection edition and recovery/resume/consent semantics. If same task, allow the opening to read its own working changes; publish coherent initial knowledge and opening together. No automatic extra spend, second choice, duplicate content, or treating initialization-only work as already playable. Prepared experience may seed approved material through code; preserve exact prepared/verbatim opening where required, not paraphrase for convenience.

## Physical execution trace | setup document ownership

See [physical trace legend and gaps](README.md#physical-execution-trace--document-package-pass-2026-12-05). D = existing dossier operation proposal, G = unresolved interface/placement, E = actual source. The chosen execution count remains open. Example uses `story` = scoped alias for managed collection C at edition 0, `folklore` = alias for independently adopted collection F at edition 17. Real IDs and operation digests are allocated by trusted owner. This is a proposed server-side trace, not a public API, not a plan to activate adopted-source access before canonical amendment.

| Caller -> package / function                                                                               | Input -> output / state changed                                                                                                                | Standing                                                     |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Stories -> `@offscreen/db` native `db.transaction`                                                         | begin SQL owner transaction; no provider/object calls under locks                                                                              | E (DB native API)                                            |
| Stories `createStoryInTransaction` -> Collections `createManagedCollection(tx, trustedManager, operation)` | admitted story association + operation -> C edition 0; managed root and story/config/member association committed coherently                   | D (CAM §6/LIB §5)                                            |
| Stories -> Collections `requireAdoptableEdition(tx, verifiedActor, exactPin)`                              | F edition 17 -> validated current acquisition; Stories persists exact pin, not new generic adoption registry                                   | D; AUTHZ amendment held                                      |
| Story Play `startStory` -> trusted admission + WSP `createWorkspace(tx, scope, {expiresAt})`               | exact attempt/custodian and cutoff -> private root W; create in admitted lifecycle, not in GET                                                 | D; exact allocation point FND/CAM/WSP open                   |
| Story Play -> Workbench? `openDocumentView`                                                                | bound admitted managed C@0, exact read-only F@17, W, allowed purpose/classes -> task-local aliases and available inventory                     | G; no physical package chosen                                |
| Writer `create_document` tool -> Workbench? `createWorkingDocument` -> WSP `mutate`                        | `creative-direction.md`, text -> new private file, stamp; intended add and class request distinct from trusted permission                      | G/D; exact correspondence owner open                         |
| Same for nested path -> WSP `mutate({kind:'mkdir'})` then `mutate({kind:'write'})`                         | ensure permitted parent `characters/` then create `bob.md`; WSP explicit parent requirement, directory creation must be accounted for          | G/D; compare automatic authorized parent setup vs mkdir tool |
| Story Play -> Workbench? `captureSelectedChanges` -> WSP `readSelected`                                    | selected setup files + exact stamps -> captured bytes and add intents; fence further edits according to chosen terminal protocol               | G/D                                                          |
| Story Play -> Collections `prepareManagedEdition` -> TextVersioning `create`                               | immutable sealed/captured input -> prepared revisions outside SQL; new doc IDs allocated by trusted code                                       | D/E                                                          |
| Story Play `publishSealed` -> Collections `commitManagedEdition`                                           | exact C@0, prepared input, fresh authority + finance cutoff -> C@1 and initial coherent checkpoint/first publication per chosen phase boundary | D; atomic caller transaction, no second independent publish  |

Same-task variant: initialization remains in W; opening reads W over C@0, publishes both together; no intermediate committed C@1 until opening. Separate-task variant: commits initialization at C@1 but not playable until opening publication (C@2 or chosen next edition); example edition numbering in 03 assumes same-task opening and setup. Do not imply two independent charges or automatically regenerate on resume. This distinction must be explicit in actual runtime trace and financial admission.

Initial scope shape (illustrative, trusted side only): `{managed:{collectionId:C,edition:0}, references:[{alias:'folklore',collectionId:F,edition:17}], workspaceId:W, attemptId:A}`. Authority is the actual admitted owner association, not these values. Model sees aliases and descriptions only. Default inventory can be empty or concise initial orientation (compare in 03); after initialization the next assignment may present selected document references, not all bodies. Profile configuration and actual original premise remain Stories/STO ownership, not Workbench. Workbench must function with a non-game consumer and not interpret creative setup.

## Alternatives to compare with actual context examples

| Variant                                               | Benefit                                       | Cost / question                                                                       |
| ----------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------- |
| One admitted multi-step execution, two logical phases | Fewer starts and coherent initial publication | Phase boundary/context growth; how to distinguish initialization from passage writing |
| Distinct setup task then opening task                 | Fresh context, durable reusable foundation    | Extra execution/funding and intermediate state, recovery, ownership                   |
| Prepared material seeded by platform                  | Avoid unnecessary creative work               | Exact provenance and applicable template authority; no compulsory generation          |

Do not decide by mere count of calls; model steps and durable business attempts are not synonymous. CAM/FND compare selected scope and exact cost authorization; STO/LIB/WSP show actual resource/data outputs; AUTHZ checks capture and disclosure. Next walkthrough starts from this prepared foundation, whether staged or committed according to the eventual choice.
