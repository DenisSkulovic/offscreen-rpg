# WSP-D01 + Document Workbench E2 | Consolidated candidate: private working files behind Mastra Workspace

**Standing:** central design custody under the owner's technology-consolidation commission (2026-12-05).

- **Baseline:** `main` `5917cddfd`. **Scope:** one candidate for both WSP-D01 ([E1-REVISED](E1-REVISED.md)) and the Document Workbench ([E1-STANDARD-FIRST](../document-workbench/E1-STANDARD-FIRST.md)).
- **Inputs:** the central map is [TECHNOLOGY-CONSOLIDATION](../TECHNOLOGY-CONSOLIDATION.md). The companion is [LIB E2](../document-collections/E2-CONSOLIDATED.md).
- **Earlier files** remain history and evidence.
- **Status (final convergence, owner commission 2026-12-05):** decision rows carry their standing.
  - **Selected:** owner-selected direction.
  - **Selected, qualification-dependent:** needs the named proof or amendment before technical acceptance.
  - **Binding:** already accepted.
  - **Open:** still to decide.

  Ratification candidate: [E2-RATIFICATION-CANDIDATE](../E2-BASELINE-CANDIDATE.md). **Owner-ratified 2026-12-05** at bounded scope (E2-RATIFICATION-CANDIDATE §10–§11), after independent defense. Not qualified or constructed; **SQ** rows remain conditional on their named proof.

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
| Read-your-writes overlay | **One candidate view, masked by `document_id`, plus a separate scratch view** (§3a). Every provider operation uses the view of its mount: read, stat, list, grep, search, write, move, delete. | Review finding (High): the overlay was inconsistent across operations |
| Mount/VFS layer, full clone, staging index, snapshot/delta engine | Removed (DW already listed them as removable) | Mastra `Workspace` mounts plus the provider |
| Custom file tools | **Mastra** `read_file`, `write_file`, `edit_file`, `list_files`, `grep`, `delete`, with a persistent read tracker (FND E2 §3a) | workspace-reuse E1 |
| Change inspection, discard, selection (DW operations) | **Kept model-facing:** small Offscreen tools `list_changes` and `discard_change`. Selection stays the terminal proposal (`selected-file` paths). | Review finding (Medium): the E2 draft left them conditional, which would have narrowed DW intent |
| Rename | **One small Offscreen tool, `move_file`,** calling the provider's native `WorkspaceFilesystem.moveFile` (keeps `document_id`). **Mastra `apply_patch` disabled.** | Upstream source: `apply_patch` performs a move as write-new plus delete-old, so the provider cannot keep identity. Multi-file patches are also not one transaction. |
| Persistent writable desk vs metadata-only working set plus attempt root (WSP:334) | Both are representable. `working_set.owner_ref` is the attempt (default) or the story (desk). | **Still an owner decision** (WSP-E2-D1) |
| Quotas (8 open / 32 retained / 512 entries / 8 MiB / 512 KiB per file) | Plain checks in the write transaction. The per-file limit follows the LIB body cap (LIB-E2-D1, aligned to never exceed the 8 MiB publication batch). | Limits are policy values, not a mechanism |

## 3. Data (in `@offscreen/story-play`, `src/working/`; WSP-E2-D4 selected)

| Relation | Fields |
| --- | --- |
| `working_set` | `id` uuid PK; `attempt_id` (one working set per attempt; WSP-E2-D1); `collection_id`; `base_edition` (FK `collection_edition`); **`revision_seq` bigint** (monotonic per set; every mutation takes `revision_seq + 1` under the set row lock); `status` open, settled or closed; `created_at`; `settled_at` |
| `working_file` | **PK `(working_set_id, document_id)`** (identity, not path). `document_id`: the base id, or a **fresh server UUID for every newly created document**. `base_version_id`: NULL for a new document. `area`: `candidate` or `scratch` (**set by the mount, never by the path name**, WSP:107). `state`: `live`, `removed` (tombstone of a base document; candidate area only) or `discarded`. `path`: meaningful only when `live`. `current_revision_seq`: the file's current append-only `story_play_working_revision`, whose `content_digest` (SHA-256 of the exact UTF-8 text, ≤ the 8 MiB ceiling, non-null exactly when `live`) references the story's `story_play_content` row; the row holds no text. The digest is used for exact selection and receipts. `revision`: the `revision_seq` value of the row's last mutation. `updated_at`. **Partial unique `(working_set_id, area, path) WHERE state = 'live'`.** |
| `working_receipt` | PK `(working_set_id, effect_key)`; `intent_sha256` (tool + raw input); `result` jsonb; `created_at`. A key with a different intent is refused. This fixes the V3 specimen defect. |

**Key and revision semantics (correction selected by owner commission 2026-12-05):**

| Hazard | Rule |
| --- | --- |
| A tombstone blocks legitimate path reuse | Tombstones and discarded rows hold no path uniqueness: the partial unique index covers `live` rows only, and the effective-view check below ignores masked base paths. |
| A replacement document inherits the old identity | A write to a path that is **not** live in the effective view always creates a new row with a **fresh `document_id`**. It never revives a tombstoned or discarded row and never adopts the identity of a removed base document at that path. Only `move_file` and edits of a live document keep an identity. |
| Discard or recreate resurrects a stale token | Rows are **never deleted** while the set is open. Discard sets `state = discarded` with a new revision from `revision_seq`. For a base document, the effective view then shows the base again, but its token is the discard revision, not 0. A recreated document is a new row with a new revision. A path's compare-and-swap token is the row revision, or **0 only for a base document never touched in this set**. Tokens are therefore never reused within a set, and Mastra's `expectedMtime = new Date(revision)` stays monotonic. |

**Working body storage (owner directions OD-W6-4/OD-W6-5 and STOR-INV-1, 2026-12-06).**

- Working, scratch and retained-draft bodies are stored once per story in `story_play_content(story_id, digest)` ([shared contracts §3.3 and §4.1](../../2026-12-10--first-playable/CONVERGENCE.md#41-records-story-play)): append-only working revisions reference digests, and the physical rows are bounded zstd delta chains ([STOR-INV-1](../document-collections/STORAGE-INVESTIGATION.md)). `working_file` holds no text; it points at its current revision.
- Bodies are kept for the story's lifetime as execution evidence and removed only with the story or by story-scoped `eraseContent`. There is no garbage collector and no scratch archive.
- Selected bodies are inserted into Document Collections' collection-scoped `collection_content` **only at publication**, inside the publication transaction, from the exact captured digest. Exact selection and recovery are unchanged: receipts and `captureSelected` carry the digest, and the working revision cannot change after sealing because the set is fenced.

### 3a. Effective views (one per area; single definition each)

For one working set `W` over base edition `E`, the **candidate view** (`/story`) is:

- every `working_file` row of `W` with `area = candidate` and `state = live`, at its working path;
- **plus** every member of `E` whose `document_id` has **no** `live` or `removed` row in `W` (a `discarded` row of a base document shows the base again), at its base path.

The **scratch view** (`/scratch`) is only `working_file` rows with `area = scratch` and `state = live`. It has **no base overlay**.

The two views have **separate path namespaces**: path uniqueness is per area, and the same relative path may exist in both without collision. `move_file` across areas is refused (recoverable). `captureSelected` and the archive read only the candidate view. Scratch is **never selectable**, and `list_changes` reports it separately as "scratch, never published".

**Consequences:**

| Case | Result |
| --- | --- |
| Masking | By identity, never by path. A tombstone hides the base document; a moved base document appears only at its new path. |
| Rename | `move_file A→B` on base document D inserts `(W, B, D, base V1, same body)`. Base path A disappears because D now has a row. |
| Reused path | A new file later written at A gets a new `document_id`. |
| Path uniqueness | Enforced over the effective view at write and move. A collision with an unmasked base path is a `FileExistsError` (recoverable). |
| One query | `read_file`, `stat`, `list_files`, `grep`, `search_documents`, `list_changes` and `captureSelected` all use the same SQL function `effective_documents(W)`. |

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
| `discardChange` | Model-facing `discard_change(path)` → `working.discard(db, fence, setId, area, path)`. **The row is kept:** `state = discarded`, with a new revision from `revision_seq`. Effects:<ul><li>a **new** document disappears and its path is freed;</li><li>a changed, moved or removed **base** document shows its base version at its **base path** again;</li><li>scratch rows are simply discarded.</li></ul>**Safe refusal:** if restoring a base document would put it at a base path now occupied by another live candidate document, discard is refused with `recoverable` `path_occupied` and nothing changes. The writer moves or discards the occupant first. Discard never deletes content another row depends on and never reuses a revision token. |
| `captureSelectedChanges` | `working.captureSelected(db, setId, paths)` returns exact `{document_id, base_version_id, path, content_digest}` from the **candidate view only**. Scratch paths are refused. The publication transaction inserts those bodies into `collection_content` from the sealed digests. |
| `publishSealed` | `commitManagedEdition(tx, …)` (LIB) in the Story Play transaction |

**Provider (`story-play/src/working/filesystem.ts`):**

- `readFile`, `readdir`, `stat` (`modifiedAt = new Date(revision)`), `exists`, `writeFile`, `deleteFile`, `moveFile` and `getInfo`.
- **No `resolveAbsolutePath`.**
- Every write encodes its text before the transaction, then runs as `tx` → shared story content scope lock → `fence(tx)` → `working_set` row lock and `revision_seq + 1` → receipt check → compare-and-swap → content row (digest-ordered locks, chain policy re-checked, full-frame fallback) → revision row → `working_file.current_revision_seq` → effect row → receipt → commit ([WVW-07](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-07-story-play-working/ISSUE.md)). **Document Collections is not touched** by working writes.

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
| WSP-E2-D4 | **Selected (= DOM-E2-D2):** private working-file custody lives inside Story Play, its actual consumer. Working and retained-draft bodies are stored once per story in `story_play_content` (shared contracts §4.1, STOR-INV-1 encoding). Document Collections owns committed documents, bodies and editions and receives selected bodies only at publication. No standalone Workspace, Workbench, Retrieval or Campaign package. |
| WSP-E2-D1 | **Selected:** attempt-isolated working custody, recoverable across interruption and process replacement of the **same authorized execution** (exact attempt and Run fence). A **new attempt** starts a new working set over the then-current base and inherits **no** unresolved mutations. **Retained unfinished drafts** are a **separate private capability**:<ul><li>**Retention:** the writer names candidate or scratch working files in `WriterProposal.privateRetain` (E1 §4 field). At **affirmative settlement** of that attempt, they are copied into `story_retained_draft(story_id, draft_id uuid, title, body text, body_sha256, retained_from_attempt, created_at)`. The new `draft_id` carries no document identity.</li><li>**Continuation:** later missions mount drafts **read-only** at `/drafts/<draft_id>.md`. To continue one, the writer reads it and writes the text into `/story` or `/scratch` in the new working set. It is then an ordinary new working document with a fresh id, publishable only by ordinary selection.</li><li>**Disposal:** `WriterProposal.releaseDrafts` (applied at affirmative settlement), or story owner deletion. Capacity (count and bytes; engineering policy) is checked when the terminal proposal is validated. Over capacity is a `recoverable` validation error, so the writer releases some drafts; **retained drafts are never evicted silently**.</li><li>**Boundaries:** retained drafts are not committed corpus and are not in the archive; they are hidden like all drafts. Retention never confers publication or execution authority and never resurrects effects.</li></ul> |
| WSP-E2-D5 | **Selected (owner commission 2026-12-05):** unresolved attempts never promote retained drafts. Their working set stays under its original recovery custody until **affirmative settlement**, and retention is applied only within that settlement from the sealed `privateRetain` list. An attempt without a sealed proposal retains nothing. |
| WSP-E2-D2 | **Selected:** native Mastra file tools plus local `move_file`, `list_changes` and `discard_change`. **`apply_patch` disabled initially.** |
| WSP-E2-D3 | **Selected:** ordinary host-managed cleanup after **affirmative settlement**. Never evict unresolved effects, sealed proposals, intentionally retained drafts or recovery evidence. Retention durations are engineering policy, never writer duties. |
| WSP-E2-Q1 | Native PostgreSQL (NOT RUN): compare-and-swap refuses a stale write between read and write; fence refuses after replacement; a lost acknowledgement is resolved from the receipt; intent mismatch is held; overlay read-your-writes; tombstone masking; move keeps the id. **Key-semantics cases:** a path is reusable after removal and after discard; a new document at a reused path gets a fresh id; a discard-then-recreate token is not equal to any earlier token; a base document read before an edit and discard fails compare-and-swap |
| WSP-E2-Q2 | Mastra outcome mapping for each provider error (FND-E2-Q2) |
| WSP-E2-Q3 | Mount-relative `read_file` header (upstream defect): measure model confusion, or patch upstream (FND-E2-Q4) |
