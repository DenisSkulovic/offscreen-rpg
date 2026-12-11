# DOM-D01 E2 | Consolidated physical package map

**Standing:** central design custody under the owner's technology-consolidation commission (2026-12-05).

- **Baseline:** `main` `5917cddfd`. The central map is [TECHNOLOGY-CONSOLIDATION](../TECHNOLOGY-CONSOLIDATION.md).
- **[E1-REVISED](E1-REVISED.md)** remains the source for ownership reasoning: why Stories and Story Play are split, transaction order (§5, §10.4) and the module-graph correction (§10.5).
- **Status (final convergence, owner commission 2026-12-05):** decision rows carry their standing.
  - **Selected:** owner-selected direction.
  - **Selected, qualification-dependent:** needs the named proof or amendment before technical acceptance.
  - **Binding:** already accepted.
  - **Open:** still to decide.

  Ratification candidate: [E2-RATIFICATION-CANDIDATE](../E2-BASELINE-CANDIDATE.md). **Owner-ratified 2026-12-05** at bounded scope (E2-RATIFICATION-CANDIDATE §10–§11), after independent defense. Not qualified or constructed; **SQ** rows remain conditional on their named proof.

## 1. Physical map: current, E1 proposal, E2 candidate

| Path                            | On `main`            | E1 proposal           | E2 candidate                                                                                                                                      |
| ------------------------------- | -------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `domain/content-packages`       | yes                  | retain                | retain                                                                                                                                            |
| `domain/stories`                | —                    | proposed              | **proposed** (unchanged)                                                                                                                          |
| `domain/story-play`             | —                    | proposed              | **selected.** Also holds writer composition, private working-file custody (`working/`), retained drafts and documents at hand.                    |
| `domain/storyteller`            | —                    | proposed              | **proposed.** Profiles plus published writing skills (STO E2).                                                                                    |
| `domain/campaign`               | —                    | not proposed          | **not proposed.** No umbrella runtime package.                                                                                                    |
| `platform/document-collections` | —                    | proposed              | **proposed.** Collection persistence, `document_body`, editions, adoption, grants, managed publication, search, and a read-only edition provider. |
| `platform/workspace`            | —                    | proposed              | **not proposed.** Custody is a distinct responsibility, placed by WSP-E2-D4.                                                                      |
| `platform/document-workbench`   | —                    | DW option B           | **not proposed**                                                                                                                                  |
| `[retrieval]`                   | —                    | undecided             | **not proposed.** `document-collections/src/search/`.                                                                                             |
| `ai/agents`                     | yes                  | retain                | retain. `src/skills/` replaced by Mastra; turn, context and manifest remain **simplification candidates** (FND E2 §5a).                           |
| `ai/models`, `commerce/*`       | yes                  | retain                | retain, unchanged                                                                                                                                 |
| `foundation/text-versioning`    | yes, **no consumer** | used by LIB and STO   | **retained and renewed** as the shared zstd codec for Collections and Story Play (DOM-E2-D3, STOR-INV-1; WVW-10)                                  |
| `foundation/object-storage`     | yes                  | under Text Versioning | no document or profile body consumer. Kept for other media, such as portraits (STO E1 §3).                                                        |

## 2. Dependency direction (caller → capability)

```mermaid
flowchart TD
  Play[story-play] --> Stories[stories]
  Stories --> Profiles[storyteller]
  Stories --> Docs[document-collections]
  Play --> Docs
  Play --> Profiles
  Play --> Agents[ai/agents]
  Play --> Models[ai/models]
  Play --> Usage[commerce/usage]
  Play --> Content[content-packages]
  Agents --> Mastra[(@mastra/core)]
  Docs -. type-only WorkspaceFilesystem .-> Mastra
  Profiles --> Mastra
  Play --> Mastra
  Docs --> DB[foundation/db]
  Profiles --> DB
  Stories --> DB
  Play --> DB
```

**No reverse edges:**

- Nothing calls into Play.
- `document-collections` does not know about stories, attempts or Agents.
- `storyteller` does not know about Play or Agents.

## 3. Package rules

| Rule                                  | Detail                                                                                                                                                                                                           |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **One pinned `@mastra/core` version** | Shared through the pnpm catalog. Imported directly by the packages that consume its APIs (DOM-E2-D1 selected). `document-collections` implements only the `WorkspaceFilesystem` interface and the error classes. |
| **Temporal workflow sandbox**         | Mastra, PostgreSQL and the AI SDK are reachable only from Activities. Workflow code imports only plain types (FND option 4). The existing module-graph check extends to `@mastra/core`.                          |
| **Storyteller reclassification**      | `@offscreen/storyteller` is no longer SQL-free. E1 §10.5 carried the High correction to `module-graph.mjs` and `eslint.config.mjs`; it is applied when the package is activated.                                 |
| **Apps**                              | Thin. `apps/worker` registers Play Activities and Workflows generically. Mastra never appears in an app.                                                                                                         |
| **No empty packages**                 | Each package is created with its first real operation.                                                                                                                                                           |

## 4. Removed proposed machinery (cumulative across E2)

| Removed                                                | Where recorded |
| ------------------------------------------------------ | -------------- |
| `platform/workspace` and `platform/document-workbench` | WSP E2         |
| `[retrieval]`                                          | RET E2         |
| Delegation orchestration                               | Delegation E2  |
| Agents `skills/` runtime                               | FND E2, STO E2 |
| Text Versioning for documents and profiles             | LIB E2, STO E2 |
| Workspace receipt epochs and mutation log              | WSP E2         |
| Sparse checkout and the correspondence model           | WSP E2, CAM E2 |
| Custom file tools                                      | FND E2, WSP E2 |

## 5. Remaining decisions

| ID        | Item                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DOM-E2-D1 | **Selected:** direct pinned `@mastra/core` dependencies in packages that genuinely consume its APIs (`ai/agents`, `story-play`, `storyteller`, and `document-collections` for the provider interface). No adapter package or plain-interface abstraction just to reduce importers.                                                                                                                                                                                                                                                                                                                            |
| DOM-E2-D2 | **Selected (= WSP-E2-D4):** working-file custody inside Story Play                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| DOM-E2-D3 | **Selected (owner ratification 2026-12-06, [STOR-INV-1](../document-collections/STORAGE-INVESTIGATION.md)).** `foundation/text-versioning` is **retained and renewed** as the shared pure zstd codec and chain policy for Collections and Story Play. Its object-storage path, COPY/ADD codec and 512 KiB cap were retired by [WVW-10](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-10-text-storage/ISSUE.md). It owns no tables. **Retain** `foundation/object-storage` for media and other legitimate consumers. |
| DOM-E2-D4 | **Preserved, qualification-dependent:** the finance-first and domain lock order (E1 §10.4), subject to the actual owner interfaces, roles and native concurrency proof                                                                                                                                                                                                                                                                                                                                                                                                                                        |
