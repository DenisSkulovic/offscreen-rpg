# Walkthroughs | E2 technology alignment

**Standing:** central design custody; owner-ratified at bounded scope on 2026-12-05 (E2-RATIFICATION-CANDIDATE §11).

- **What this is:** each walkthrough step re-expressed against the E2 candidates. The narrative walkthroughs 01–07 are **unchanged**; they remain the product examples.
- **Precedence:** where a "Physical execution trace" in them names a Workbench, a WSP operation or a custom tool, this table is the current candidate. The original stays as history.
- **Not done:** no ratification.

## 1. Model-facing tool vocabulary (replaces 02 "Candidate tool vocabulary")

| Walkthrough 02 tool                                              | E2 tool                                                                                                                                                   | Owner                                                  |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `list_documents`                                                 | Mastra `list_files`                                                                                                                                       | Mastra over Document Collections and working providers |
| `search_documents` (literal or pattern)                          | Mastra `grep` → provider `grep` (PostgreSQL trigram)                                                                                                      | RET E2                                                 |
| `search_documents` (ranked)                                      | `search_documents` (Offscreen)                                                                                                                            | RET E2                                                 |
| `read_document`                                                  | Mastra `read_file` (offset and limit); history via `document_history`                                                                                     | Mastra; RET E2                                         |
| `create_document` / `edit_document`                              | Mastra `write_file` / `edit_file` (read before edit is enforced natively; stale write gives `StaleFileError`)                                             | WSP E2                                                 |
| `move_document` / `remove_document`                              | `move_file` (Offscreen) / Mastra `delete`                                                                                                                 | WSP E2                                                 |
| `list_changes`                                                   | `list_changes` (Offscreen, model-facing); plus `discard_change`                                                                                           | WSP E2                                                 |
| `delegate_research`                                              | `research` (optional)                                                                                                                                     | Delegation E2                                          |
| `submit_changes`                                                 | **Structured terminal output** (`WriterProposal`) with `selected-file` paths; the server resolves identity                                                | CAM E2                                                 |
| skills                                                           | Mastra `skill` / `skill_search` / `skill_read` + catalog in instructions                                                                                  | STO E2                                                 |
| historical `ask_memory` / `read_memory`, active-scene attachment | Not required (owner decision 2026-12-05). Replaced by the tools above plus **documents at hand**: a concise current-version list in mission instructions. | RET E2 §2a; CAM E2 §2                                  |

## 2. Walkthrough 03 §1 (read, edit, read again) on E2

| Step                | E2                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1                   | `read_file /story/characters/steve.md` → overlay provider: no `working_file` row → base edition interval D42/V1 → `Steve trusts Bob.`                                                                                                                                                                                                                                           |
| 2                   | `edit_file {path, old_string:'Steve trusts Bob.', new_string:'Steve is increasingly suspicious of Bob.'}`. Mastra reads the full body through the provider, replaces the unique match, and calls `writeFile(…, {expectedMtime})`.                                                                                                                                               |
| 3                   | Provider transaction: `fence(tx)` → receipt by effect key → compare-and-swap (`revision` = expected, or base V1 when there is no row) → `working_set` lock and next `revision_seq` → upsert `working_file(D42, base V1, candidate, live, body text, sha, rev)` → receipt → commit. Working text stays in Story Play; it enters `document_body` only at publication (WSP E2 §3). |
| 4                   | Next `read_file` returns the working text. A committed or historical read is `document_history` or a `/reference`-style read-only edition mount. The story archive reads committed editions only, never the working view.                                                                                                                                                       |
| §3 seal and publish | Terminal proposal → `captureSelected` (candidate view only: exact revisions, renames as same `document_id`, deletions as `removed` rows) → Story Play publication transaction → selected bodies inserted into `document_body` → `commitManagedEdition`                                                                                                                          |

There is no lazy checkout and no copy: the overlay resolves base and working state per read.

## 3. Other walkthroughs

| Walkthrough           | E2 alignment                                                                                                                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01 creation           | Setup is deterministic Stories plus Docs code (create a managed collection, record adoption FKs, capture the profile revision). Creative initialization is an ordinary writer mission with the same tools (CAM E2). |
| 04 research           | Direct: `grep` + `read_file` ranges on a 2.6 MB document (E1 evidence). Delegated: `research` child, fresh context, read-only mounts, same budget.                                                                  |
| 05 representation     | Unchanged: text-first documents. Identity comes from server columns, never front matter.                                                                                                                            |
| 06 long-running       | Per-body search index; bodies deduplicated; the draft policy question is WSP-E2-D1 / CAM-E2-D1.                                                                                                                     |
| 07 Workbench boundary | Answered by WSP E2: no Workbench package. Placement of custody is WSP-E2-D4.                                                                                                                                        |

## 3a. Owner product clarification (2026-12-05, creative corpus); canonical product

These apply to all walkthroughs; detail is in CAM E2 §1a.

| Walkthrough        | Expected writer behaviour                                                                                                                                                                                                                                                                 |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01 creation        | Initialization authors a **substantial supporting corpus** (lore, characters, places, relationships, plans as the premise warrants), organized as the writer judges. Folder names are illustrative, never a template.                                                                     |
| 02/03 missions     | Two deliverables: the passage plus new or revised supporting documents when the story benefits. A quiet scene may change nothing durable.                                                                                                                                                 |
| 05 representation  | Established fact, attributed account and retained possibility are distinguished in the writer's text. Plans are not events. New documents default to `spoiler`; revisions inherit their class; the writer may change it deliberately.                                                     |
| 06 long-running    | The corpus grows and is reconciled over hundreds of passages. Passage-only drift is a quality failure (CAM-E2-Q3). Successive missions in one location keep its documents at hand rather than rediscovering them; the lifecycle is CAM-E2-D5.                                             |
| New: story archive | A current member with read access opens the read-only archive at the current publication and browses ordinary documents and their history. With the story-level "show spoilers" preference, spoiler documents also appear. Drafts, scratch and adopted sources never appear. V1 selected. |

## 4. Open questions surfaced here

| Question                                                                               | Owner     |
| -------------------------------------------------------------------------------------- | --------- |
| Size bounds visible to the model (body cap, read limits) are explicit, never unlimited | LIB-E2-D1 |
