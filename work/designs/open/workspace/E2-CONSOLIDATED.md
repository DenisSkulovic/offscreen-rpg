# WSP-D01 + Document Workbench E2 | Consolidated candidate: private working files behind Mastra Workspace

**Standing:** central design custody under the owner's technology-consolidation commission (2026-12-05).

- **Baseline:** `main` `5917cddfd`. **Scope:** one candidate for both WSP-D01 ([E1-REVISED](E1-REVISED.md)) and the Document Workbench ([E1-STANDARD-FIRST](../document-workbench/E1-STANDARD-FIRST.md)).
- **Inputs:** the central map is [TECHNOLOGY-CONSOLIDATION](../../committee/domain-wave-v/TECHNOLOGY-CONSOLIDATION.md). The companion is [LIB E2](../library/E2-CONSOLIDATED.md).
- **Earlier files** remain history and evidence.
- **Not done:** no freeze, review, ratification, migration or source.

## 1. Product responsibilities (unchanged)

| Requirement | Source |
| --- | --- |
| The Workbench belongs to exactly one Storyteller mission. It is durable across retries and reconstructable after process restarts. | PC:47, CON:11 |
| Scratch is never selectable. Candidates are only explicitly selected, sealed and admitted changes. | PC:5 |
| Unselected staging stays private. Discard provisional work. Inspect differences. | PC:49, VISION:25 |
| Supporting documents are first-class deliverables (owner clarification 2026-12-05). Working files are where the corpus is developed before selected publication. Working state remains private; only the *committed* corpus is explorable (V1, owner decision 2026-12-05). | CAM E2 §1a–b, product library-and-workbench |
| Read your own working version; separate committed or historical reads | WSP:305, W07 (under investigation, carried) |
| Rename keeps identity; a new document at a reused path gets a new identity; removal is explicit | W07:58,79, LIB:44 |
| Exact frozen selected bytes, base and receipts for publication; recovery of a lost acknowledgement from the owner receipt | FND E1-MULTISTEP §4, NATIVE-CUSTODY §6.4 |
| No player-facing file browser | PC:49,98 |

## 2. Decisions

| Mechanism (E1 WSP / DW) | E2 | Reason or evidence |
| --- | --- | --- |
| `packages/platform/workspace` (10–14 files) | **Not proposed as a standalone generic package.** Private working-file custody stays a **distinct responsibility** from collection persistence and from Story Play composition. Its physical placement is decided by cohesion (WSP-E2-D4). | The specimen showed working files and publication in about 90 lines (integrated). That shows size, not ownership. |
| `packages/platform/document-workbench` (views, changes, availability, db) | **Not created.** Its operations are Mastra tools plus about six Library functions (§4). | DW itself recommended consumer-local placement A. Every operation now has a native or ordinary owner. |
| Workspace tables `workspace`, `workspace_entry`, `workspace_mutation`; root revision; per-entry stamps | **Two tables**, `working_set` and `working_file`, plus `working_receipt` (§3). A per-file `revision` is the compare-and-swap token. | Mastra passes `expectedMtime` to `writeFile`. The provider maps `revision → mtime` and enforces the compare-and-swap **inside the write transaction**. This fixes the specimen defect where `MountFs` ignored it. |
| Receipt epochs, `closeAndDiscard`/`purgeClosed`, 2,048 receipts per epoch | **Removed.** Receipts are bounded by the working set's lifetime and deleted with it after closure retention. | No requirement fails: receipts only need to outlive the attempt's recovery window (FND). WSP:336 itself questioned epochs. |
| Sparse-checkout correspondence tuple; "bound document view" | **`working_file.document_id` + `base_version_id` columns.** Server-assigned at creation, kept across moves. | Identity is a server column, never inferred from path or front matter (evidence: Git and path inference failed, workspace-reuse E3) |
| Read-your-writes overlay | **One effective view, masked by `document_id`** (§3a). Every provider operation uses it: read, stat, list, grep, search, write, move, delete. | Review finding (High): the overlay was inconsistent across operations |
| Mount/VFS layer, full clone, staging index, snapshot/delta engine | Removed (DW already listed them as removable) | Mastra `Workspace` mounts plus the provider |
| Custom file tools | **Mastra** `read_file`, `write_file`, `edit_file`, `list_files`, `grep`, `delete`, with a persistent read tracker (FND E2 §3a) | workspace-reuse E1 |
| Change inspection, discard, selection (DW operations) | **Kept model-facing:** small Offscreen tools `list_changes` and `discard_change`. Selection stays the terminal proposal (`selected-file` paths). | Review finding (Medium): the E2 draft left them conditional, which would have narrowed DW intent |
| Rename | **One small Offscreen tool, `move_file`,** calling the provider's native `WorkspaceFilesystem.moveFile` (keeps `document_id`). **Mastra `apply_patch` disabled.** | Upstream source: `apply_patch` performs a move as write-new plus delete-old, so the provider cannot keep identity. Multi-file patches are also not one transaction. |
| Persistent writable desk vs metadata-only working set plus attempt root (WSP:334) | Both are representable. `working_set.owner_ref` is the attempt (default) or the story (desk). | **Still an owner decision** (WSP-E2-D1) |
| Quotas (8 open / 32 retained / 512 entries / 8 MiB / 512 KiB per file) | Plain checks in the write transaction. The per-file limit follows the LIB body cap (LIB-E2-D1, aligned to never exceed the 8 MiB publication batch). | Limits are policy values, not a mechanism |

## 3. Data (placement per WSP-E2-D4)

| Relation | Fields |
| --- | --- |
| `working_set` | `id` uuid PK; `owner_kind` + `owner_ref` (consumer-defined, e.g. Story Play attempt); `collection_id`; `base_edition` (FK `collection_edition`); `status` open/closed; `created_at`; `closed_at` |
| `working_file` | PK `(working_set_id, path)`; `document_id` uuid NOT NULL (base id, or a new server UUID at creation); `base_version_id` NULL for a new document; `body_sha256` NULL = tombstone for a removed base document; `area` `candidate`/`scratch` (**set by the mount, never by the path name**, WSP:107); `revision` bigint; `updated_at`. Unique `(working_set_id, document_id)`. |
| `working_receipt` | PK `(working_set_id, effect_key)`; `intent_sha256` (tool + raw input); `result` jsonb; `created_at`. A key with a different intent is refused. This fixes the V3 specimen defect. |

### 3a. Effective view (single definition)

For one working set `W` over base edition `E`, the effective documents are:

- every `working_file` row of `W` whose `body_sha256` is not null, at its working path;
- **plus** every member of `E` whose `document_id` has **no** `working_file` row in `W`, at its base path.

**Consequences:**

| Case | Result |
| --- | --- |
| Masking | By identity, never by path. A tombstone hides the base document; a moved base document appears only at its new path. |
| Rename | `move_file A→B` on base document D inserts `(W, B, D, base V1, same body)`. Base path A disappears because D now has a row. |
| Reused path | A new file later written at A gets a new `document_id`. |
| Path uniqueness | Enforced over the effective view at write and move. A collision with an unmasked base path is a `FileExistsError` (recoverable). |
| One query | `read_file`, `stat`, `list_files`, provider `grep`, `search_documents`, `list_changes` and `captureSelected` all use the same SQL function `effective_documents(W)`. |

**Fencing.** Every write transaction calls the consumer-supplied `fence(tx)` first: the live attempt, its epoch and the exact Run (FND E1-MULTISTEP §2.1). This guard pattern was **attempted in the specimen but not qualified** (recovery-discriminators S2 inconclusive).

## 4. Operations and call chain

| Document Workbench operation (DW:49-53) | E2 realization |
| --- | --- |
| `describeView` | Mastra `list_files` plus `workspace.getInstructions()` |
| `readDocument` | Mastra `read_file` over the overlay provider |
| `editDocument` | Mastra `edit_file` / `write_file`, compare-and-swap on `revision` |
| `moveDocument` | `move_file` (Offscreen, about 25 lines) → `provider.moveFile` |
| `removeDocument` | Mastra `delete` → tombstone |
| `searchDocuments` | Mastra `grep` (RET-D01 E2) |
| `listChanges` | Model-facing `list_changes` → `working.listChanges(db, setId)` over `effective_documents` vs base: added, modified, moved, removed, scratch |
| `discardChange` | Model-facing `discard_change(path)` → `working.discard(db, fence, setId, path)`; deletes the working row, restoring the base view |
| `captureSelectedChanges` | `working.captureSelected(db, setId, paths)` returns exact `{document_id, base_version_id, path, body_sha256}`. Scratch is refused. |
| `publishSealed` | `commitManagedEdition(tx, …)` (LIB) in the Story Play transaction |

**Provider (`working/filesystem.ts` where custody lives, WSP-E2-D4):**

- `readFile`, `readdir`, `stat` (`modifiedAt = new Date(revision)`), `exists`, `writeFile`, `deleteFile`, `moveFile` and `getInfo`.
- **No `resolveAbsolutePath`.**
- Every write runs as `tx` → `fence(tx)` → receipt check → compare-and-swap → upsert body → upsert `working_file` → insert receipt → commit.

**Writer mission mounts** (composed in Story Play, CAM):

| Mount | Contents |
| --- | --- |
| `/story` | working provider, area candidate |
| `/scratch` | working provider, area scratch |
| `/reference/<alias>` | LIB edition provider, read-only |
| `/skills` | STO digest-pinned skills, read-only |

## 5. Removed proposed machinery

- **`packages/platform/workspace`.**
- **`packages/platform/document-workbench`.**
- **The `workspace_mutation` log, root revision, receipt epochs and their rotation and purge procedures.**
- **The correspondence tuple as a separate model:** it is now two columns.
- **The mount/VFS layer and the custom file tools.**

## 6. Remaining decisions and qualification

| ID | Item |
| --- | --- |
| WSP-E2-D4 | **Placement of working-file custody.** The options have different cohesion:<ul><li>**(a)** a `working/` feature in `document-collections`. It shares bodies, document ids and the overlay with editions, so persistence is cohesive. Lifetime and fencing are consumer facts passed in.</li><li>**(b)** inside Story Play, the only consumer today. Custody follows the attempt; it reuses `document_body` and editions through public exports.</li><li>**(c)** a small dedicated package. This is justified only if a second consumer appears.</li></ul>Central lean: **(b) for custody and lifetime, with body storage through Document Collections' public API.** This is an ownership question that DOM-D01 converges. Not adopted. |
| WSP-E2-D1 | Working set lifetime: per attempt (default, never reused) or per-story persistent desk (cross-task drafts, WSP:334, W07:85). Same tables; owner selects. **Independent review (ChatGPT, 2026-12-05, source-and-design, at `3ab7a11fd`) framing:** distinguish three things rather than choose wholesale. Committed writer knowledge is durable versioned documents. Unfinished drafts are private and durable, retained where intentionally useful and never auto-published. Scratch is mission-local and cleaned after settlement. Also distinguish **retrying an interrupted attempt** (same custody) from a **new attempt**. Not adopted. |
| WSP-E2-D2 | Approve the three small Offscreen working tools (`move_file`, `list_changes`, `discard_change`) and the `apply_patch` disablement |
| WSP-E2-D3 | Availability and eviction policy for closed working sets (WSP:326). Housekeeping only; no model involvement. |
| WSP-E2-Q1 | Native PostgreSQL: compare-and-swap refuses a stale write between read and write; fence refuses after replacement; a lost acknowledgement is resolved from the receipt; intent mismatch is held; overlay read-your-writes; tombstone masking; move keeps the id; a new document at a reused path gets a new id. NOT RUN. |
| WSP-E2-Q2 | Mastra outcome mapping for each provider error (FND-E2-Q2) |
| WSP-E2-Q3 | Mount-relative `read_file` header (upstream defect): measure model confusion, or patch upstream (FND-E2-Q4) |
