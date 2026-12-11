# Workspace reuse: selective Mastra, filesystem-first desk, Git-versioned collections (E1–E4)

**Status:** owner-commissioned breadth experiment (2026-12-05, Claude Code). Evidence only: no adoption, ratification, production change, commit or push.

**Conditions:** synthetic data, a scripted model, local `git` 2.43.0. No provider, no network at test time.

**Receipt:** `bash workspace-reuse/run.sh`, fresh isolated install of `@mastra/core@1.82.0`, `ai@7.0.183` and `zod@4.6.7` (lockfile sha256 `59fdfd25…a7ee5f`). **5/5 PASS** ([receipt/receipt.txt](receipt/receipt.txt)). What the model actually saw is in [observed/](observed/): the system text, all 11 tool definitions and every tool result.

**Legend:** [O] observed in a test. [I] inference. NOT RUN means not exercised.

## E1. Mastra's native Workspace and tools under the direct AI SDK, with no Mastra Agent [O]

**The integration is 38 lines** ([mastra-env.mjs](mastra-env.mjs)). These native components are used directly:

- `Workspace` with four `LocalFilesystem` mounts: `/story` (read-write), `/reference` (read-only), `/scratch`, `/skills` (read-only).
- `createWorkspaceTools(workspace)` and `createSkillTools(workspace.skills)`.
- `workspace.getInstructions()`.
- `formatSkillsCatalog()`.

**The integration code:**

- Each Mastra tool becomes an AI SDK `tool()` with its own `description` and `inputSchema`. `execute` forwards to `t.execute(input, { workspace, toolCallId, abortSignal })`.
- `generateText` runs the loop.
- The documented tool config renames the tools to plain names.

**Behaviour, all through Mastra's own code:**

| Capability                       | Observed                                                                                                                    |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Directory listing                | Tree output, depth-limited ("8 directories, 2 files (truncated at depth 2)")                                                |
| Bounded line read                | `legend.md (lines 349-352 of 5001, 88923 bytes)` with numbered lines. A 2.6 MB, 50k-line document read by range works (E2). |
| grep                             | `/story/passages/0001.md:4:1: Steve trusts Bob.` (full mount paths)                                                         |
| Exact text replacement           | Unique-match edit. **Edit before read is refused** (`FileReadRequiredError`).                                               |
| Create, then read your own write | `write_file`, then `read_file` returns the new bytes                                                                        |
| Rename                           | `apply_patch` (opt-in) with `*** Move to:` reports `R /story/characters/steve.md -> …steve-keeper.md`                       |
| Removal                          | `delete`                                                                                                                    |
| Read-only reference              | `PermissionError … (filesystem is read-only)`; the bytes are unchanged                                                      |
| Path escape                      | `No mount for path: /story/../../etc/hostname`                                                                              |
| Scratch                          | A separate writable mount                                                                                                   |
| Skill discovery and loading      | See the next table                                                                                                          |
| BM25 search                      | Built in (`bm25: true`, `autoIndexPaths`); it found the reference passage                                                   |

**How skills behave:**

- **Discovery:** `workspace.skills.list()` read the ordinary `SKILL.md` front matter.
- **Catalog:** the system text carries only an `<available_skills>` catalog: name, description and location, with no body.
- **Loading:** `skill` loads the body and lists the bundle's `references/`. `skill_read` loads a resource.

**Model-visible definitions:** about 7.3 KB of JSON schemas and 3.9 KB of descriptions across 11 tools. Sizes per tool are listed in [observed/e1-tool-definitions.json](observed/e1-tool-definitions.json).

**Defects found in what the model sees [O]:**

1. **The host path leaks to the model.** `write_file` returns `Wrote 50 bytes to /story/passages/0002.md (resolved to /tmp/…/passages/0002.md)`. `LocalFilesystem` has no option to suppress this (options are only `basePath`, `contained`, `readOnly`, `allowedPaths`, `instructions`). This is a privacy and security defect; it must be filtered or a custom filesystem used.
2. **`read_file` headers are mount-relative** (`passages/0001.md`, not `/story/passages/0001.md`), while grep shows full paths. This is inconsistent and could confuse a model.
3. **The BM25 hit is mislabelled.** It is labelled `legend.md#chunk-1:351-351` but returns a large chunk starting at line 239. The earlier specimen also found that the index keeps deleted and renamed files (FINDINGS §2).

**Cost:**

- Importing `@mastra/core/workspace` takes 95 ms and 83 MB RSS, against 66 ms and 71 MB for `ai` alone.
- Installing still brings all of `@mastra/core`: 145 packages, 177 MB.
- **Vendoring option:** the workspace chunk is about 11.6k bundled lines under Apache-2.0. `formatSkillsCatalog` is 15 lines inside the 86k-line agent chunk.

## E2/E3. Filesystem desk on Git worktrees, Git editions, SQL pointers [O]

**Application code: 83 lines** ([library.mjs](library.mjs)): Node, the `git` CLI and `node:sqlite`.

| Concept      | Implementation                                                                                                                                            |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Collection   | A bare Git repository                                                                                                                                     |
| Edition      | A commit id                                                                                                                                               |
| Mission desk | A private `git worktree` of the story's current edition, plus a `scratch/` directory outside it, plus detached worktrees of each pinned reference edition |
| Authority    | One SQLite row per story, `(edition, scene)`, and one row per adoption                                                                                    |

**Mastra's tools from E1 operated on this desk unchanged.**

| Requirement (product source)            | Result                                                                                                                                                                                                                                                                                              |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read-your-writes                        | Native filesystem. grep found the agent's own edit.                                                                                                                                                                                                                                                 |
| **Durable private draft** (PC:47)       | A **new process** re-opened the library and saw the identical uncommitted desk                                                                                                                                                                                                                      |
| Change list, inspect differences        | `git status --porcelain` lists M/D/?? including the renamed and new files. `git diff` for differences.                                                                                                                                                                                              |
| **Scratch never selectable** (PC:5)     | Outside the worktree, so it never appears and cannot be selected                                                                                                                                                                                                                                    |
| **Explicit selection** (PC:5)           | Publication stages **only** the selected paths into a private index (`GIT_INDEX_FILE`, `read-tree base`, `add -A -- selected`, `write-tree`, `commit-tree`). An unselected edit to `STORY_PROMPT.md` and an unselected new `draft-idea.md` stayed private.                                          |
| Discard                                 | `git checkout HEAD -- path` restored the base bytes                                                                                                                                                                                                                                                 |
| **Atomic publication** (PC:5)           | The immutable commit is prepared first. One SQL transaction then compare-and-swaps `stories.edition` and sets `scene`. **SIGKILL after commit preparation** left an unreferenced commit with authority unchanged; the retry published once. A second mission on the stale base got `BASE_CONFLICT`. |
| Historical read; removal is not erasure | `git show <old edition>:notes/old-outline.md` still works after the removal was published                                                                                                                                                                                                           |
| **Frozen adoption**                     | The story records the edition, and `refs/adoptions/<story>` pins it. Afterwards the collection owner **force-pushed a rewritten history and ran `gc --prune=now`**. The pinned edition and the desk's reference worktree still read the original bytes.                                             |
| Documents over 512 KiB (DW:78)          | A 2.6 MB, 50k-line reference document was versioned and range-read. No cap.                                                                                                                                                                                                                         |
| Storage                                 | 300 passages × 20 one-file editions: **34 KB Git pack** against 11.6 MB of full directory snapshots (579 KB per edition)                                                                                                                                                                            |
| Publication latency                     | 18 ms, local                                                                                                                                                                                                                                                                                        |

**Identity: Git does not provide it [O]**

- **A renamed short document with one changed line** was reported as `D` plus `A`. Git's rename detection did not fire.
- **A renamed and rewritten document, plus a different document created at the old path,** was reported as `M characters/steve.md` and `A people/keeper.md`. **Git's path view assigns identity wrongly**: it treats the new document as a modification of the old one.
- **A front-matter id kept both correct** (`doc-char-steve` moved; `doc-char-steve-2` is new).

Stable identity (PC:5,27) must therefore be an application convention, a front-matter id, **validated at publication**. The validation checks that ids are unique, that a new document gets a fresh id, and that the model has not copied an id. That validation is **NOT RUN**.

## E4. Capability map and proposed codebase shape

**Decision key:**

| Code    | Decision                                                    |
| ------- | ----------------------------------------------------------- |
| Adopt   | Use a maintained component directly                         |
| Pattern | Reuse an established algorithm or implementation pattern    |
| Plain   | Ordinary Node, database or Git functionality                |
| Own     | Minimal Offscreen-specific code                             |
| Keep    | Retain an existing mechanism only for a demonstrated reason |

| Capability                                                                         | Decision                                                                               | Evidence                  | Residual Offscreen code                                                     |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------- |
| Agent loop                                                                         | **Adopt** AI SDK `generateText`                                                        | Integrated specimen 45/45 | none                                                                        |
| File tools: list, read range, grep, edit, write, delete, rename, read-before-write | **Adopt** Mastra `createWorkspaceTools`, or **Pattern** (vendor and adapt, Apache-2.0) | E1                        | 38-line adapter plus a fix for the host-path leak and path headers          |
| Skills: discovery, catalog, load, resources                                        | **Adopt** Mastra `WorkspaceSkills`, `createSkillTools`, catalog formatter              | E1                        | none beyond mounting `/skills`                                              |
| Desk / working set (WSP-D01)                                                       | **Plain**: directory plus `git worktree`                                               | E2                        | open, close, quota and eviction policy                                      |
| Document history and editions (LIB-D01 editions, versions, intervals)              | **Plain**: Git commits                                                                 | E3                        | none for history; per-document history across renames needs an id index [I] |
| Frozen adoption                                                                    | **Plain**: edition column plus a Git ref                                               | E3                        | AUTHZ amendment (product)                                                   |
| Selection, discard, change list (Document Workbench)                               | **Plain**: `git status`, `checkout`, private index                                     | E2                        | about 15 lines in `publish`                                                 |
| Atomic publication                                                                 | **Own**: prepare immutable content, then one SQL compare-and-swap                      | E3, with SIGKILL          | about 15 lines                                                              |
| Stable document identity                                                           | **Own**: front-matter id plus validation at publication                                | E3 (Git fails)            | validation, NOT RUN                                                         |
| Permissions, grants, public current-head-only, writer-private                      | **Keep** in the database (grants and collection metadata from LIB-D01)                 | Git has no ACL [I]        | grant tables; mission mounts chosen server-side                             |
| Grep inside the desk                                                               | **Adopt** Mastra grep                                                                  | E1                        | none                                                                        |
| Library-scale search                                                               | **Keep** the RET-D01 PostgreSQL FTS projection, or `git grep`                          | NOT RUN at scale          | indexing on publication                                                     |
| Text-versioning 512 KiB cap                                                        | Not needed for story documents under Git                                               | E3                        | none                                                                        |

**Proposed shape for comment, not adoption** [I from O]:

```
packages/library/          collections = git repos; tables: collections, grants, stories(edition, scene), adoptions
  src/desk.ts              open/close mission desk (worktrees + scratch)        ~40 lines
  src/publish.ts           selected-path commit + SQL CAS + id validation       ~40 lines
packages/storyteller/      AI SDK loop + Mastra workspace tools/skills (adapter ~40 lines) + orientation
```

**Would become unnecessary in this composition:**

- **`packages/platform/workspace` (WSP-D01):** the workspace, entry and mutation tables; stamps; receipt epochs; quotas as a custom store.
- **`packages/platform/document-workbench`:** each of its operations maps to a Mastra tool or a Git command:

  | Workbench operation      | Replacement                   |
  | ------------------------ | ----------------------------- |
  | `describeView`           | `list_files`                  |
  | `readDocument`           | `read_file`                   |
  | `editDocument`           | `edit_file`                   |
  | `moveDocument`           | `apply_patch` move            |
  | `removeDocument`         | `delete`                      |
  | `searchDocuments`        | `grep` / `search`             |
  | `listChanges`            | `git status`                  |
  | `discardChange`          | `git checkout`                |
  | `captureSelectedChanges` | private index + `commit-tree` |
  | `publishSealed`          | SQL compare-and-swap          |

- **Most of LIB-D01's storage model:** collection documents, document versions, intervals, editions and operation receipts.
- **TextVersioning for story documents.**

**Requirements that would still force application-owned mechanisms [I]:**

1. **Multi-host durability. This is the decisive operational question.** Repositories and worktrees live on a disk.
   - Workers on several hosts need a persistent shared volume, or volume affinity with object-storage backup.
   - PostgreSQL gives this inherently (WSP-D01 chose it for "one atomic owner effect").
   - This is the main argument for the **SQL-only alternative**. The integrated specimen did Library revisions, Workbench and atomic publication in about 90 lines over `node:sqlite` (see `../integrated/`). It used a 32-line custom `WorkspaceFilesystem` for Mastra's tools. It also eliminates WSP-D01 and the Document Workbench, but writes its own change list and discard.
   - **Both compositions remove the same three proposed packages.** They differ in where the bytes live.
2. **Identity validation** at publication.
3. **Grants and visibility** stay in the database; the server chooses which repositories to mount for each mission.
4. **Quota and eviction** for desks.
5. **Write atomicity on crash** for Mastra's `LocalFilesystem` writes: is a partial file possible? NOT RUN.
6. **Library-scale search:** NOT RUN.
7. **Fix the host-path leak** in tool output.
8. **Git object retention lifecycle.** Pinned editions survive pruning only because of an explicit `refs/adoptions/*` ref. Orphaned publication commits, desk branches, backup and retention all need an owned policy.
9. **Production publication custody.** The specimen showed prepare-then-CAS on one host with SQLite. Publishing selected changes to several collections, against PostgreSQL, from several workers, is NOT RUN.

**NOT RUN:**

- PostgreSQL.
- Concurrent writers on one desk.
- A shared volume, or more than one host.
- Search at scale.
- Identity validation.
- Multi-collection atomic publication (one pointer row was tested; several pointers in one transaction is [I]).
- Vendoring Mastra's tools.
- `isomorphic-git` as an alternative to the CLI.
