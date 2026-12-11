# CAM-D01 E2 | Consolidated candidate: Stories and Story Play on the selected technology

**Standing:** central design custody under the owner's technology-consolidation commission (2026-12-05).

- **Baseline:** `main` `5917cddfd`. The central map is [TECHNOLOGY-CONSOLIDATION](../TECHNOLOGY-CONSOLIDATION.md).
- **[E1-STORIES-PLAY](E1-STORIES-PLAY.md)** (checkpoints 01–03 and central review §11) remains the source for every product requirement and ownership boundary. **No Campaign umbrella package:** Stories and Story Play stay separate decomposition candidates, pending DOM-D01.
- **Status (final convergence, owner commission 2026-12-05):** decision rows carry their standing.
  - **Selected:** owner-selected direction.
  - **Selected, qualification-dependent:** needs the named proof or amendment before technical acceptance.
  - **Binding:** already accepted.
  - **Open:** still to decide.

  Ratification candidate: [E2-RATIFICATION-CANDIDATE](../E2-BASELINE-CANDIDATE.md). **Owner-ratified 2026-12-05** at bounded scope (E2-RATIFICATION-CANDIDATE §10–§11), after independent defense. Not qualified or constructed; **SQ** rows remain conditional on their named proof.

## 1. Product responsibilities (unchanged)

These are carried from E1 §1–5 and §11:

- Narrative-only, one human, a document-oriented writer, arbitrary creative premises, a full verbatim 24k UTF-16 story prompt.
- No mandatory single call, single notes document or fixed agent chain.
- **Document tools are required.**

| Story Play responsibility | Content                                                                                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Decisions                 | Admission with atomic T0 (O2 selected)                                                                                                                                                                                   |
| Attempts                  | One live attempt; same-choice retry; honest recovery                                                                                                                                                                     |
| Publication               | Exact publication of one manuscript passage plus independently versioned knowledge documents, atomically with progression                                                                                                |
| Privacy                   | Working changes, scratch, unresolved or rejected proposals, model internals and receipts stay hidden from humans. **Committed supporting documents** are explorable by current members with story read access (V1, §1b). |

### 1a. Owner product clarification (2026-12-05, creative corpus); now canonical product

Canonical product: [product: library-and-workbench](../../../../../../docs/product/storyteller/library-and-workbench.md#the-story-collection-is-the-storys-world), [behavior-and-quality](../../../../../../docs/product/storyteller/behavior-and-quality.md#falsifiable-principles-adopted).

**The Storyteller is a document-oriented creative author.** It works like a coding agent maintaining a repository, or Tolkien maintaining manuscripts, mythology, character records, histories, relationships, geography and creative plans. Each mission has two first-class deliverables:

- **the next passage** (reader-facing);
- **new and revised supporting documents** (enduring creative substance), even when that substance never appears directly in the manuscript.

Both publish atomically in one story edition and are available to later missions.

| Requirement                                                                                                 | Consequence                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Substantial creative preparation at initialization; meaningful ongoing development of the supporting corpus | **Creative initialization is a distinct mission purpose** (walkthrough 01 and README direction). It turns the freeform premise into durable story material before or with the opening, not a bare first continuation. Later missions develop the corpus. |
| **Sustained passage-only generation is a creative-quality failure**                                         | It is judged in representative evaluations over sustained play (CAM-E2-Q3). **No per-turn minimum** of writes or documents: a quiet scene may need no durable change.                                                                                    |
| Author freedom over content, organization and relationships                                                 | **No universal fictional ontology and no mandatory directory template.** Folder shapes in the walkthroughs are illustrative.                                                                                                                             |
| Distinguish established facts, attributed accounts and retained creative possibilities                      | Plans are never treated as events that already happened. Expressed by the writer in document text and by craft guidance in skills (STO), **not** a server ontology. Planning documents carry a server disclosure class (§1b).                            |
| Committed corpus is an explorable product feature for authorized users, secondary to reading and playing    | Story Play exposes a read-only story archive of the committed corpus at exact publications. **V1 selected** (§1b).                                                                                                                                       |
| Never exposed by implication                                                                                | Working changes, scratch, model internals, execution receipts, and independently protected upstream reference content (adopted editions keep their own access)                                                                                           |

### 1b. Disclosure class (product selected 2026-12-05; mechanism candidate)

**Product decisions (V1, spoiler protection):** [product: library-and-workbench](../../../../../../docs/product/storyteller/library-and-workbench.md#the-story-collection-is-the-storys-world), [behavior-and-quality](../../../../../../docs/product/storyteller/behavior-and-quality.md#falsifiable-principles-adopted).

| Aspect       | Candidate mechanism                                                                                                                                                                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Storage      | `disclosure` column (`ordinary` / `spoiler`) on each **published supporting-document version** in Story Play's publication record. Trusted metadata, never derived from path or front matter.                                                         |
| Proposal     | `WriterProposal` per selected document: an **optional** `disclosure`                                                                                                                                                                                  |
| Defaults     | A new document defaults to `spoiler`. A revised document inherits its previous version's class. The writer never has to restate it.                                                                                                                   |
| History      | Each historical version keeps its own class. A later change never reclassifies history.                                                                                                                                                               |
| Reveal       | A **story-level viewing preference** of the reader (`show spoilers` on or off). Documents show indicators and collapsed previews. There is no per-document reveal ledger and no access-control rows.                                                  |
| Archive read | Ordinary Story Play read: Stories read capability → exact publication → committed supporting documents at that edition (LIB) → disclosure filter by viewing preference. Never working sets, scratch, rejected proposals, receipts or adopted sources. |

Stories owns identity, members, immutable configuration, selected profile revision, adopted reference pins and the managed collection association.

## 2. Writer composition (Story Play), on the selected technology

| Concern                                                                                                                                                           | E2 realization                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Source                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| Turn and steps                                                                                                                                                    | Agents `runTurn` + per-step Activities (option 4); Models generation; Usage T1/T2                                                                                                                                                                                                                                                                                                                                                                                                                           | FND E2                  |
| Model-visible tools                                                                                                                                               | Mastra `list_files`, `read_file`, `grep`, `write_file`, `edit_file`, `delete`; Offscreen `move_file`, `list_changes`, `discard_change`, `search_documents`, `document_history`, optional `research`. `apply_patch` disabled.                                                                                                                                                                                                                                                                                | WSP, RET, Delegation E2 |
| Skills                                                                                                                                                            | Mastra skill tools over the captured profile skill versions (`VersionedSkillSource`)                                                                                                                                                                                                                                                                                                                                                                                                                        | STO E2                  |
| **Documents at hand** (owner decision 2026-12-05; [product](../../../../../../docs/product/storyteller/memory-and-continuity.md#promotion-and-documents-at-hand)) | This replaces typed identity/place/thread scene attachment. Story Play gives each mission a concise list of at-hand documents: path, exact current version and one-line title. It never injects bodies. Any document kind may be at hand. Entries resolve by `document_id`, so a rename follows the document; a removed or inaccessible document is dropped. **Selected (CAM-E2-D5):** refreshed by parent-writer reads and supporting-document changes in accepted work; capacity about 20, recency order. |
| Optional creative exploration                                                                                                                                     | Ordinary writer work with the existing tools, scratch and skills (memory-and-continuity, "Creative exploration is not retrieval"). It is optional and costed. No dedicated tool and no mandatory stage.                                                                                                                                                                                                                                                                                                     |
| Instructions                                                                                                                                                      | Effective profile revision + creative settings (labelled as creative data) + mission (premise or chosen intent) + current situation + `workspace.getInstructions()` + skills catalog                                                                                                                                                                                                                                                                                                                        | E1 §4; FND E2           |
| Mounts                                                                                                                                                            | `/story` (working, candidate area, over the managed collection's current edition); `/scratch` (working, scratch area); `/reference/<alias>` (adopted editions, read-only); `/skills`                                                                                                                                                                                                                                                                                                                        | WSP E2 §4               |
| Working-file custody                                                                                                                                              | **Selected:** Story Play owns lifetime and fencing, with one working set per attempt (WSP-E2-D1/D4). Bodies and editions come through Document Collections' public API. Retained drafts are a separate private capability (WSP-E2-D1).                                                                                                                                                                                                                                                                      | WSP E2                  |
| Terminal output                                                                                                                                                   | E1 `WriterProposal`, submitted through the terminal submission tool `submit_proposal` (OD-3, owner-approved 2026-12-05; replaces the structured terminal step, whose correction path `runTurn` could not support). The turn ends only on a successful seal. `selected-file` handles are working paths resolved server-side to `{document_id, base_version_id, body_sha256}` via `captureSelected`. Scratch is refused.                                                                                      | E1 §4; WSP E2           |
| Publication                                                                                                                                                       | One transaction, in this order: fence and authority under the E1 lock order → final financial disposition (USG) → `commitManagedEdition(tx, …)` (LIB) → `story_publication` row.                                                                                                                                                                                                                                                                                                                            | E1 §5, §10              |

**Representative call chain (continuation):**

1. `POST` choice → `story-play/decisions.admit(tx)` runs T0 and creates the decision and attempt.
2. Start the native Workflow (exact Run bound once).
3. Per step:
   - Activity `generateStep` (Models, T1/T2) → batch admission → Activity `invokeTool`.
   - That Activity builds the mission `Workspace` from the attempt's server scope and calls the Mastra tool.
   - A provider write runs in a fenced transaction that records a receipt.
4. A successful `submit_proposal` seals the proposal (`captureSelected`) → publication transaction → the next decision is offered.

**Proposed Story Play shape** (refines E1 §1):

```
packages/domain/story-play/src/
  decisions/  attempts/  publication/  history/  opening/
  writer/        mission definition, instructions, terminal schema, workspace composition (mounts + tool bindings, ~80 lines), research child (~30 lines)
  working/       working_set / working_file / working_receipt + overlay provider (WSP-E2-D4 selected); retained drafts; documents at hand
  workflows/  activities/   only after FND gates
  db/tables.ts
```

`packages/domain/stories` is unchanged from E1.

## 2a. Financial check inside publication (minimal seam; reuses existing Usage custody)

**Source inspected** (`main` `d004b8b62`, `packages/commerce/usage/src`):

- `lockFinance(tx)` (`db/queries.ts:34`) takes `pg_advisory_xact_lock` on the single finance key, with `lock_timeout = '1s'`. It is the first statement of every owner mutation.
- `inspectOperation(db, locator, scope)` (`operations.ts:903`, the only root export) opens **its own** transaction, locks finance, checks actor, account and purpose, and returns `OperationInspection {closedToNew, held, totals, disposition, attempts}`.
- `dispositionOf` and `operationDisposition` (`operations.ts:872/895`) compute `settled | pending | held | uncertain | conflict | definitelyUnsent` by priority.

**Gap.** Publication cannot call `inspectOperation` inside its own transaction. Inspecting in a separate transaction leaves a window in which a financial incident can arise before publication commits.

**Minimal seam (offer to the Usage owner; not applied):**

1. **Usage exports** from a trusted subpath (for example `@offscreen/usage/trusted`; never the public root):
   - `inspectOperationInTransaction(tx, locator, scope)`: the existing inspection body refactored to take the caller's `tx`. Its first statement is `lockFinance(tx)`, and it returns the same bounded `OperationInspection`.
   - `publicationClearance(inspection) → 'cleared' | 'not-cleared'`: a **Usage-owned predicate**. Proposed: `cleared` iff `closedToNew && !held && disposition ∈ {settled, definitelyUnsent}`. The Usage owner must confirm this exact predicate.
2. **Story Play** makes one authoritative publication transaction, in this order:
   1. `inspectOperationInTransaction` (finance lock first, per DOM-E2-D4);
   2. lock the story root and check current story authority and the sealed result;
   3. lock the collection root and run `commitManagedEdition` with the selected bodies;
   4. write `story_publication` and refresh documents at hand;
   5. commit.

   If not `cleared`, Story Play **retains** the sealed result (CAM-E2-D3). Story Play alone decides publish, retain or abandon; Usage and ENT own no story lifecycle.

3. **No new ledger and no new financial state.** If per-package database roles exist, the grant is SELECT on the tables the inspection reads, plus the advisory lock, executed through Usage's own function. There is no broad SQL access.
4. **Lock timeout:** the 1 s timeout means a busy finance lock fails the publication Activity fast. Retrying is safe because publication is idempotent by its receipt.

**Proof required** (NOT RUN): a native race in which an incident is recorded concurrently with publication can never yield a published passage over an uncleared operation; plus lock-order deadlock freedom with Stories and Document Collections.

## 3. Removed proposed machinery

| Removed                                                                                                            | Replaced by                                                                                           |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Persistent desk plus sparse-checkout two-root composition as required machinery (E1 §4 "Desk and sparse checkout") | One working set with an overlay over the base edition. Nothing is checked out or copied.              |
| Correspondence relations                                                                                           | `document_id` + `base_version_id` columns (WSP E2)                                                    |
| Consumer-built document tools                                                                                      | Mastra tools                                                                                          |
| Separate observation and receipt stores                                                                            | Per-effect receipts in `working_receipt`, plus native Temporal history for completed steps (FND §6.4) |

## 4. Remaining decisions and qualification

| ID        | Item                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CAM-E2-D1 | **Selected (= WSP-E2-D1):** attempt-isolated working custody, recoverable within the same authorized execution; a new attempt inherits no unresolved mutations; retained unfinished drafts are a distinct private capability, never confused with committed planning documents                                                                                                                                                                                                                                    |
| CAM-E2-D2 | **Selected:** one immutable manuscript document per published passage. The ordered manuscript is distinct from the supporting corpus; both are first-class story content and publish atomically in one edition where the publication includes both                                                                                                                                                                                                                                                                |
| CAM-E2-D3 | **Selected recommendation, qualification-dependent (E1 §10.4):** a valid but temporarily blocked **sealed result is retained exactly** and published only after the applicable authority and financial clearance. **No regeneration.** An affirmatively permanent refusal may enter terminal abandonment only after all liabilities, publication questions and effects are settled. The consumed decision, the last published passage and the recovery evidence are preserved. No reroll and no reopened choices. |

**Financial seam:** see §2a. **Held:** paid publication stays held until the Usage seam contract and native proof exist. The source of an "affirmatively permanent refusal" fact is not defined by Usage today, so terminal abandonment also stays held. |
| CAM-E2-Q1 | Provider-free writer fixture: the full tool chain over PostgreSQL providers; publish selected changes only; scratch refused; private files hidden; retry fenced. NOT RUN. |
| CAM-E2-Q2 | E1 §8 horizons (carried) |
| CAM-E2-D5 | **Selected:** a simple bounded **documents-at-hand** list, refreshed by actual **parent-writer** reads and supporting-document changes in **accepted** work.<ul><li>**Scoped references:** `story_at_hand(story_id, scope, document_id, last_used_publication)`, where `scope` is `managed` (the story's own collection) or `adoption:<adoption_id>`. The same document reached through different frozen editions is therefore a different reference.</li><li>**Resolution:** at mission start, managed references resolve to current authorized versions; adopted ones resolve at the adoption's pinned edition.</li><li>**Capacity:** configurable, initially about 20, in recency order.</li><li>**Updates:** written only inside the accepted publication transaction, from the attempt's parent read observations (FND-E2-D4, which carry the same `scope`) and changed supporting documents. Child-researcher reads and search hits do not count. Failed or unresolved attempts change nothing.</li><li>Removed or inaccessible documents are omitted. Eviction drops references, never content.</li><li>**Not required:** an at-hand output field, scoring, time-based relevance or writer housekeeping.</li></ul> |
| CAM-E2-Q5 | Documents at hand (NOT RUN, provider-free): only parent reads and accepted changes refresh; child reads, search hits and failed attempts do not; capacity eviction is in recency order; a renamed document follows its id; removed and inaccessible documents are omitted |
| CAM-E2-Q6 | Financial seam (§2a): concurrent incident vs publication; lock order; idempotent retry after lock timeout. NOT RUN; **paid-publication scope held until passed.** |
| CAM-E2-Q3 | Creative-corpus evaluation against the adopted **Creative corpus** principle and evaluation item 4 (behavior-and-quality). It covers initialization foundations, meaningful development, reuse in later passages, coherent evolution of relationships, places and lore, and the separation of facts, reports, possibilities and discarded ideas. It also checks for duplication, empty documents and churn. About 20 missions is an initial representative size, not a threshold. **Provider-free specimens prove only interfaces and publication integrity.** Creative quality needs a future, separately authorized representative writer evaluation. NOT RUN; no paid call authorized. |
| CAM-E2-Q4 | Provider-free archive: members see only committed documents; `spoiler` hidden until the story-level reveal; history keeps each version's class; a new document defaults to `spoiler`; a revision inherits its class; working sets, scratch, rejected proposals, receipts and adopted sources never appear. NOT RUN. |
| CAM-E2-D4 | **Resolved by owner decision 2026-12-05:** `ordinary`/`spoiler`, inherit on revision, `spoiler` default for new documents, story-level reveal (§1b). |
