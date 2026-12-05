# CAM-D01 E2 | Consolidated candidate: Stories and Story Play on the selected technology

**Standing:** central design custody under the owner's technology-consolidation commission (2026-12-05).

- **Baseline:** `main` `5917cddfd`. The central map is [TECHNOLOGY-CONSOLIDATION](../../committee/domain-wave-v/TECHNOLOGY-CONSOLIDATION.md).
- **[E1-STORIES-PLAY](E1-STORIES-PLAY.md)** (checkpoints 01–03 and central review §11) remains the source for every product requirement and ownership boundary. **No Campaign umbrella package:** Stories and Story Play stay separate decomposition candidates, pending DOM-D01.
- **Not done:** no freeze, review, ratification or source.

## 1. Product responsibilities (unchanged)

These are carried from E1 §1–5 and §11:

- Narrative-only, one human, a document-oriented writer, arbitrary creative premises, a full verbatim 24k UTF-16 story prompt.
- No mandatory single call, single notes document or fixed agent chain.
- **Document tools are required.**

| Story Play responsibility | Content |
| --- | --- |
| Decisions | Admission with atomic T0 (O2 selected) |
| Attempts | One live attempt; same-choice retry; honest recovery |
| Publication | Exact publication of one manuscript passage plus independently versioned knowledge documents, atomically with progression |
| Privacy | Working changes, scratch, unresolved or rejected proposals, model internals and receipts stay hidden from humans. **Committed supporting documents** are explorable by current members with story read access (V1, §1b). |

### 1a. Owner product clarification (2026-12-05, creative corpus); now canonical product

Canonical product: [product: library-and-workbench](../../../../docs/product/storyteller/library-and-workbench.md#the-story-collection-is-the-storys-world), [behavior-and-quality](../../../../docs/product/storyteller/behavior-and-quality.md#falsifiable-principles-adopted).

**The Storyteller is a document-oriented creative author.** It works like a coding agent maintaining a repository, or Tolkien maintaining manuscripts, mythology, character records, histories, relationships, geography and creative plans. Each mission has two first-class deliverables:

- **the next passage** (reader-facing);
- **new and revised supporting documents** (enduring creative substance), even when that substance never appears directly in the manuscript.

Both publish atomically in one story edition and are available to later missions.

| Requirement | Consequence |
| --- | --- |
| Substantial creative preparation at initialization; meaningful ongoing development of the supporting corpus | **Creative initialization is a distinct mission purpose** (walkthrough 01 and README direction). It turns the freeform premise into durable story material before or with the opening, not a bare first continuation. Later missions develop the corpus. |
| **Sustained passage-only generation is a creative-quality failure** | It is judged in representative evaluations over sustained play (CAM-E2-Q3). **No per-turn minimum** of writes or documents: a quiet scene may need no durable change. |
| Author freedom over content, organization and relationships | **No universal fictional ontology and no mandatory directory template.** Folder shapes in the walkthroughs are illustrative. |
| Distinguish established facts, attributed accounts and retained creative possibilities | Plans are never treated as events that already happened. Expressed by the writer in document text and by craft guidance in skills (STO), **not** a server ontology. Planning documents carry a server disclosure class (§1b). |
| Committed corpus is an explorable product feature for authorized users, secondary to reading and playing | Story Play exposes a read-only story archive of the committed corpus at exact publications. **V1 selected** (§1b). |
| Never exposed by implication | Working changes, scratch, model internals, execution receipts, and independently protected upstream reference content (adopted editions keep their own access) |

### 1b. Disclosure class (product selected 2026-12-05; mechanism candidate)

**Product decisions (V1, spoiler protection):** [product: library-and-workbench](../../../../docs/product/storyteller/library-and-workbench.md#the-story-collection-is-the-storys-world), [behavior-and-quality](../../../../docs/product/storyteller/behavior-and-quality.md#falsifiable-principles-adopted).

| Aspect | Candidate mechanism |
| --- | --- |
| Storage | `disclosure` column (`ordinary` / `spoiler`) on each **published supporting-document version** in Story Play's publication record. Trusted metadata, never derived from path or front matter. |
| Proposal | `WriterProposal` per selected document: an **optional** `disclosure` |
| Defaults | A new document defaults to `spoiler`. A revised document inherits its previous version's class. The writer never has to restate it. |
| History | Each historical version keeps its own class. A later change never reclassifies history. |
| Reveal | A **story-level viewing preference** of the reader (`show spoilers` on or off). Documents show indicators and collapsed previews. There is no per-document reveal ledger and no access-control rows. |
| Archive read | Ordinary Story Play read: Stories read capability → exact publication → committed supporting documents at that edition (LIB) → disclosure filter by viewing preference. Never working sets, scratch, rejected proposals, receipts or adopted sources. |

Stories owns identity, members, immutable configuration, selected profile revision, adopted reference pins and the managed collection association.

## 2. Writer composition (Story Play), on the selected technology

| Concern | E2 realization | Source |
| --- | --- | --- |
| Turn and steps | Agents `runTurn` + per-step Activities (option 4); Models generation; Usage T1/T2 | FND E2 |
| Model-visible tools | Mastra `list_files`, `read_file`, `grep`, `write_file`, `edit_file`, `delete`; Offscreen `move_file`, `list_changes`, `discard_change`, `search_documents`, `document_history`, optional `research`. `apply_patch` disabled. | WSP, RET, Delegation E2 |
| Skills | Mastra skill tools over the captured profile skill versions (`VersionedSkillSource`) | STO E2 |
| **Documents at hand** (owner decision 2026-12-05; [product](../../../../docs/product/storyteller/memory-and-continuity.md#promotion-and-documents-at-hand)) | This replaces typed identity/place/thread scene attachment. Story Play gives each mission a concise list of at-hand documents: path, exact current version and one-line title. It never injects bodies. Any document kind may be at hand. Entries resolve by `document_id`, so a rename follows the document; a removed or inaccessible document is dropped. **Candidate sources to compare** (CAM-E2-D5), none selected:<ul><li>(a) documents read in the previous accepted mission;</li><li>(b) documents changed in accepted publications;</li><li>(c) the writer's optional `at_hand` list in `WriterProposal`.</li></ul>All are bounded, with no scoring model and no required housekeeping. |
| Optional creative exploration | Ordinary writer work with the existing tools, scratch and skills (memory-and-continuity, "Creative exploration is not retrieval"). It is optional and costed. No dedicated tool and no mandatory stage. |
| Instructions | Effective profile revision + creative settings (labelled as creative data) + mission (premise or chosen intent) + current situation + `workspace.getInstructions()` + skills catalog | E1 §4; FND E2 |
| Mounts | `/story` (working, candidate area, over the managed collection's current edition); `/scratch` (working, scratch area); `/reference/<alias>` (adopted editions, read-only); `/skills` | WSP E2 §4 |
| Working-file custody | **Story Play owns lifetime and fencing.** Default per attempt (WSP-E2-D1). Bodies and editions come through Document Collections' public API. This is the WSP-E2-D4 lean (b), pending DOM. | WSP E2 |
| Terminal output | E1 `WriterProposal`, structured terminal step. `selected-file` handles are working paths resolved server-side to `{document_id, base_version_id, body_sha256}` via `captureSelected`. Scratch is refused. | E1 §4; WSP E2 |
| Publication | One transaction, in this order: fence and authority under the E1 lock order → final financial disposition (USG) → `commitManagedEdition(tx, …)` (LIB) → `story_publication` row. | E1 §5, §10 |

**Representative call chain (continuation):**

1. `POST` choice → `story-play/decisions.admit(tx)` runs T0 and creates the decision and attempt.
2. Start the native Workflow (exact Run bound once).
3. Per step:
   - Activity `generateStep` (Models, T1/T2) → batch admission → Activity `invokeTool`.
   - That Activity builds the mission `Workspace` from the attempt's server scope and calls the Mastra tool.
   - A provider write runs in a fenced transaction that records a receipt.
4. The terminal object step produces a proposal → `captureSelected` → publication transaction → the next decision is offered.

**Proposed Story Play shape** (refines E1 §1):

```
packages/domain/story-play/src/
  decisions/  attempts/  publication/  history/  opening/
  writer/        mission definition, instructions, terminal schema, workspace composition (mounts + tool bindings, ~80 lines), research child (~30 lines)
  working/       working_set / working_file / working_receipt + overlay provider (WSP-E2-D4 lean b)
  workflows/  activities/   only after FND gates
  db/tables.ts
```

`packages/domain/stories` is unchanged from E1.

## 3. Removed proposed machinery

| Removed | Replaced by |
| --- | --- |
| Persistent desk plus sparse-checkout two-root composition as required machinery (E1 §4 "Desk and sparse checkout") | One working set with an overlay over the base edition. Nothing is checked out or copied. |
| Correspondence relations | `document_id` + `base_version_id` columns (WSP E2) |
| Consumer-built document tools | Mastra tools |
| Separate observation and receipt stores | Per-effect receipts in `working_receipt`, plus native Temporal history for completed steps (FND §6.4) |

## 4. Remaining decisions and qualification

| ID | Item |
| --- | --- |
| CAM-E2-D1 | Working set per attempt (default) vs persistent story desk (WSP-E2-D1). Product question: do unfinished drafts survive a failed attempt? |
| CAM-E2-D2 | Publication granularity: one manuscript document per passage (E1 §5 recommendation), carried |
| CAM-E2-D3 | E1 §10.4 product recovery edge (carried central decision) |
| CAM-E2-Q1 | Provider-free writer fixture: the full tool chain over PostgreSQL providers; publish selected changes only; scratch refused; private files hidden; retry fenced. NOT RUN. |
| CAM-E2-Q2 | E1 §8 horizons (carried) |
| CAM-E2-D5 | **Lifecycle of documents at hand:** which of sources (a), (b) and (c) apply, the bound, and expiry. Resolved through walkthrough 03/06 and WSP-E2-D1, not a revived attachment system. |
| CAM-E2-Q3 | Creative-corpus evaluation against the adopted **Creative corpus** principle and evaluation item 4 (behavior-and-quality). It covers initialization foundations, meaningful development, reuse in later passages, coherent evolution of relationships, places and lore, and the separation of facts, reports, possibilities and discarded ideas. It also checks for duplication, empty documents and churn. About 20 missions is an initial representative size, not a threshold. **Provider-free specimens prove only interfaces and publication integrity.** Creative quality needs a future, separately authorized representative writer evaluation. NOT RUN; no paid call authorized. |
| CAM-E2-Q4 | Provider-free archive: members see only committed documents; `spoiler` hidden until the story-level reveal; history keeps each version's class; a new document defaults to `spoiler`; a revision inherits its class; working sets, scratch, rejected proposals, receipts and adopted sources never appear. NOT RUN. |
| CAM-E2-D4 | **Resolved by owner decision 2026-12-05:** `ordinary`/`spoiler`, inherit on revision, `spoiler` default for new documents, story-level reveal (§1b). |
