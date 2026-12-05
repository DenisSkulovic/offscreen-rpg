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
| Privacy | Writer-private knowledge stays hidden from humans (AUTHZ D) |

Stories owns identity, members, immutable configuration, selected profile revision, adopted reference pins and the managed collection association.

## 2. Writer composition (Story Play), on the selected technology

| Concern | E2 realization | Source |
| --- | --- | --- |
| Turn and steps | Agents `runTurn` + per-step Activities (option 4); Models generation; Usage T1/T2 | FND E2 |
| Model-visible tools | Mastra `list_files`, `read_file`, `grep`, `write_file`, `edit_file`, `delete`; Offscreen `move_file`, `list_changes`, `discard_change`, `search_documents`, `document_history`, optional `research`. `apply_patch` disabled. | WSP, RET, Delegation E2 |
| Skills | Mastra skill tools over the captured profile skill versions (`VersionedSkillSource`) | STO E2 |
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
