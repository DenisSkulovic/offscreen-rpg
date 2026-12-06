# LIB-D01 E2 | Consolidated candidate: Document Collections on ordinary PostgreSQL

**Standing:** central design custody under the owner's technology-consolidation commission (2026-12-05).

- **Baseline:** `main` `5917cddfd`. The central map is [TECHNOLOGY-CONSOLIDATION](../../committee/domain-wave-v/TECHNOLOGY-CONSOLIDATION.md).
- **Supersedes as active candidate:** [E1-CANDIDATE](E1-CANDIDATE.md) (checkpoint 07), **only where a row below says so**. All its product outcomes, collaboration policy candidates, adoption semantics and proof obligations are carried forward.
- **Status (final convergence, owner commission 2026-12-05):** decision rows carry their standing.
  - **Selected:** owner-selected direction.
  - **Selected, qualification-dependent:** needs the named proof or amendment before technical acceptance.
  - **Binding:** already accepted.
  - **Open:** still to decide.

  Ratification candidate: [E2-RATIFICATION-CANDIDATE](../../committee/domain-wave-v/E2-RATIFICATION-CANDIDATE.md). **Owner-ratified 2026-12-05** at bounded scope (E2-RATIFICATION-CANDIDATE §10–§11), after independent defense. Not qualified or constructed; **SQ** rows remain conditional on their named proof.

## 1. Product responsibilities (unchanged)

These come from the product contract `docs/product/storyteller/library-and-workbench.md` (PC) and the owner decisions in E1-CANDIDATE §1–4:

- **Stable server-controlled document identity:** independent of path; a new document at a reused path gets a new id.
- **Exact immutable document versions and coherent multi-document editions:** "later edition never rewrites an earlier capture".
- **Named collaboration:** Owner, Editor and Reader. **Live public read-only head** (O1). **Whole-collection sharing** (O3).
- **Retirement, not erasure.** Removal is not erasure. Explicit restore.
- **Frozen adoption** of an exact edition, unaffected by upstream edits, visibility, revocation or retirement. **Independent copy.**
- **Managed collections:** selected documents publish atomically with the manager's state (PC:5 "single admission advances the scene and Library root atomically").
- **Idempotent operations** with exact receipts.
- **A story's managed collection is its creative corpus** (owner decision 2026-12-05, canonical [library-and-workbench](../../../../docs/product/storyteller/library-and-workbench.md#the-story-collection-is-the-storys-world)). Supporting documents are first-class content published atomically with the passage. Disclosure class is Story Play publication metadata (CAM E2 §1b), not a collection grant.

## 2. Technology and mechanism decisions

| Mechanism | E1 | E2 | Reason |
| --- | --- | --- | --- |
| Document bodies | `TextRevisionRef` via `@offscreen/text-versioning` (delta reconstruction, **512 KiB cap**) and Object Storage | **Reopened ([STOR-INV-1](STORAGE-INVESTIGATION.md)).** Constructed: immutable full bodies `document_body(sha256 PK, text, utf8_bytes)` with a per-body search projection. **Proposed correction:** collection-scoped, write-once zstd delta chains (rewritten only by erasure) in PostgreSQL, plus a derived current-text projection that alone carries the eager search index. Logical identity stays the SHA-256 digest. | Measured on identical traces: the constructed design stores 2.8–4.8× the logical bytes and writes 6.5–10.6× logical to WAL. Bounded chains under the proposed policy store 4.0–73× below logical. The earlier E3b and Q3 evidence compared against whole-collection snapshots. |
| Membership history | Half-open `[from, to)` version intervals | **Kept** | This is the standard temporal-row pattern (one row per document version). It avoids 701,000 snapshot rows at about 1,700 intervals (E1 §1). Simple relational history. |
| Identity | Server UUID `documentId`; path is a label | **Kept.** Front matter may *display* an id but is never trusted. | Evidence: Git and path rename inference failed both identity cases (workspace-reuse E3) |
| Receipts and idempotency | `collection_operation` | Kept | Required guarantee |
| Concurrency | Root `FOR UPDATE` per edition write; version compare-and-swap per document | Kept | Ordinary PostgreSQL |
| Agent access | Bound host tools (unspecified) | **Mastra `WorkspaceFilesystem` providers** implemented by this package (§4). Agents use Mastra's native tools. | Owner direction; FND E2 §3 |
| Git-backed collections | Rejected in E1 ("no Git engine") | **Recorded credible alternative, not selected.** Evidence: workspace-reuse E2/E3 5/5. | Multi-host storage, lifecycle and second-authority costs unresolved |

**Relations: seven.** The E1 six remain unchanged in meaning; `document_body` is added.

| Relation | Change |
| --- | --- |
| `document_collection` | Unchanged |
| `collection_edition` | Unchanged |
| `collection_document` | Unchanged |
| `collection_document_version` | Replaces `native revision generation/hash` with `body_sha256 → document_body` |
| `collection_grant` | Unchanged |
| `collection_operation` | Unchanged |
| `document_body` | **New, constructed; physical form reopened** (STOR-INV-1 proposes `collection_content(collection_id, digest)` with `encoding`, `base_digest`, `depth`, `payload`). Insert-only today, `ON CONFLICT DO NOTHING`; the proposal adds the erasure re-encode as the only rewrite. **Committed content only:** private working and draft bodies live in Story Play and enter here only at publication (WSP E2 §3). |

## 3. Representative implementation shape

```
packages/platform/document-collections/        @offscreen/document-collections (proposed, not created)
  src/index.ts
  src/db/tables.ts               seven relations (Drizzle)
  src/collections/               create, retire/restore, visibility, grants (owner-only, root lock)
  src/documents/                 edit/rename/remove/restore batch -> one edition (version CAS)
  src/editions/                  read at EditionRef, history, copyCollection
  src/adoption/                  validateAdoption(tx, …) — consumer persists FK in its own tx
  src/managed/                   prepareManagedEdition / commitManagedEdition (caller tx)
  src/search/                    (RET-D01 E2)
  src/adapters/mastra-filesystem/ read-only edition provider (the working provider lives with custody, WSP-E2-D4)
  test/unit, test/integration
```

**Edit an ordinary document (ordinary call chain):**

1. `documents.edit(db, actor, {collectionId, documentId, expectedVersionId, body})`.
2. Compute `sha256(body)` outside the transaction.
3. `tx`: `SELECT … FOR UPDATE` on the root, then fresh grant (Owner or Editor), not retired, current version = expected.
4. `INSERT document_body … ON CONFLICT DO NOTHING`.
5. Close the open interval. Insert the new version and the edition. Insert the operation receipt.
6. Commit.

No network call and no object storage inside the transaction.

**Managed publication** (Story Play) is unchanged in shape:

1. `prepareManagedEdition` validates the exact base and the selected changes outside SQL.
2. `commitManagedEdition(tx, …)` runs inside the caller's single transaction, together with the scene and progression.

Body rows are inserted idempotently in the same transaction. There are no external objects to orphan.

## 4. Mastra filesystem provider: read-only edition mount

`editionFilesystem({ db, editionRef, authorization })` implements Mastra's `WorkspaceFilesystem`:

- `readFile`, `readdir`, `exists`, `stat` and `getInfo`, over the exact edition's open intervals and bodies;
- writes throw `PermissionError`;
- **no `resolveAbsolutePath`**.

It is mounted by the consumer (Story Play) as `/reference/<alias>` or `/story` (read-only base). Authorization is resolved **before** construction from the consumer's persisted adoption, or from current ordinary rights. A mount is never a grant. Mastra `read_file` ranges, `list_files` and `grep` then work natively (evidence E1).

**Model-visible path consistency:** Mastra's `read_file` header shows mount-relative paths while grep shows full ones (observed defect). The provider cannot fix Mastra's header text. It is recorded as FND-E2-Q2 scope, and a separate upstream issue or patch is a later decision.

## 5. Removed proposed machinery

- **`@offscreen/text-versioning` as the document body engine** (delta reconstruction, `TextRevisionRef`, the 512 KiB cap) and **object storage for bodies**: removal is **reopened** by [STOR-INV-1](STORAGE-INVESTIGATION.md). The package is retained; it is not retired or deleted.
- **Any Offscreen document-tool layer:** Mastra tools over the provider replace it.
- **Nothing else from E1 is removed.** Grants, visibility, retirement, adoption, copy and managed publication are product requirements.

## 6. Remaining decisions and qualification

| ID | Item |
| --- | --- |
| LIB-E2-D1 | **Selected:** 8 MiB UTF-8 initial per-document body ceiling. Publication batches, collection capacity, reads and model-facing outputs have their own separate bounds. All numbers are adjustable engineering policy. Removing the 512 KiB limit never means unlimited sizes. |
| LIB-E2-D2 | **Reopened by the owner (2026-12-06), [STOR-INV-1](STORAGE-INVESTIGATION.md); correction proposed (STOR-D1, STOR-D2), awaiting independent review and owner ratification.** Constructed today: one immutable full PostgreSQL body per changed document version, plus per-body search indexes. Relational edition history (intervals), stable server-assigned identity, atomic managed publication, frozen adoption and exact history remain required outcomes. Construction that writes bodies is held until review and owner ratification. |
| LIB-E2-D3 | **Binding (already selected):** current named collaborators read retained content history ([AUTHZ-D02 policy A](../collaborative-access/E1-SELECTED-POLICY.md)). Not reopened. |
| LIB-E2-Q1 | Native PostgreSQL: interval invariants, rename swap, last-owner race, version ABA, lost COMMIT, managed publication rollback. NOT RUN (E1 §7, carried). |
| LIB-E2-Q2 | Provider: exact edition reads, range reads over a 2.6 MB body, no absolute path, writes refused, authorization resolved before mount |
| LIB-E2-Q3 | Storage growth of identical changed-document histories under each competing physical representation, on realistic text and edit traces. **Measured** in [STOR-INV-1](STORAGE-INVESTIGATION.md) §5. The constructed N01 Q3 test compares against whole-collection snapshots on repeated text; the correcting Change replaces it. |
