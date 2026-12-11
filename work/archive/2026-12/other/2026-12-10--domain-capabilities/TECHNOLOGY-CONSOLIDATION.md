# Wave V | Technology consolidation: central ownership and technology map

**Standing:** owner-commissioned central design custody, 2026-12-05.

- **Baseline:** `main` `5917cddfd2c4790afd1dbb38f62296211937b689`. The evidence is [specimens/mastra-reuse](walkthroughs/prototypes/mastra-reuse/).
- **What this map is:** a provisional map that each revised design inherits.
- **What it is not:** it is not ratified, and it does not amend canonical contracts (`docs/technical/*`, `docs/product/*`).
- **Not authorized:** production code, migrations, dependency installation, provider spend, deployment, commit or push.

## 1. Owner-authorized technological direction (2026-12-05)

| Technology                                                                                                                      | Direction                                                                                               | Qualified by                                          | Not established                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel AI SDK `ai@7.0.183`                                                                                                      | Primary model and agent composition                                                                     | Integrated specimen 45/45                             | Funded or streaming paths                                                                                                                                                                 |
| Mastra `@mastra/core@1.82.0`: `Workspace`, `createWorkspaceTools`, `WorkspaceSkills`, `createSkillTools`, `formatSkillsCatalog` | **Adopt directly.** No Mastra Agent, Memory, Workflows or Server.                                       | workspace-reuse E1 5/5 (no Agent); integrated A 33/33 | Production provider, security review, upgrade cadence (211 releases in about 10.5 months)                                                                                                 |
| PostgreSQL + Drizzle                                                                                                            | Authoritative data, immutable document bodies, relational membership and history, durable working files | Integrated `node:sqlite` analogue (90 lines)          | Native PostgreSQL concurrency and recovery for the new shape                                                                                                                              |
| Git-backed collections                                                                                                          | **Credible alternative, not selected.**                                                                 | workspace-reuse E2/E3 5/5                             | Multi-host storage, lifecycle                                                                                                                                                             |
| Temporal (native)                                                                                                               | Retain. Wave IV option 4 (per-step Activities) stays binding.                                           | Existing Wave IV acceptance                           | Whole-mission replay is **not qualified** (replay divergence, fencing open: [recovery-discriminators](walkthroughs/prototypes/mastra-reuse/integrated/recovery-discriminators/README.md)) |
| Child agents                                                                                                                    | Explicit ordinary invocation with server-bound context, tools, budget and permissions                   | Integrated A-tool / B                                 | Production delegation                                                                                                                                                                     |
| Search                                                                                                                          | Mastra grep for working documents; PostgreSQL FTS/trigram where collection scale requires it            | E1; RET-D01 46/46                                     | Mastra BM25 (mislabelled ranges, stale index): **not adopted**                                                                                                                            |

**Defects carried into every design (never hidden):**

- **Replay divergence:** observed.
- **Stale-executor fencing:** unproven.
- **Host-path leakage:** Mastra `write_file` prints `resolveAbsolutePath()`. A provider without that method avoids it; still needs a negative test.
- **Mount-relative `read_file` headers.**
- **Misleading BM25 ranges.**
- **Document identity:** Git and paths cannot carry identity, and model-authored front matter is never the trusted id.
- **Atomic stale-write protection:** the specimen `MountFs.writeFile` ignored `expectedMtime`. Mastra tools pass `context.__expectedMtime` into `filesystem.writeFile`, but `LocalFilesystem` checks it with a separate stat. The Offscreen provider must turn it into a compare-and-swap inside the write transaction.
- **Incomplete storage custody.**

## 2. Provisional ownership and package map

| Responsibility                                                                                                         | Owner (proposed)                                                                              | Realization                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model generation, exact wire, one-use dispatch                                                                         | `packages/ai/models` (existing)                                                               | Unchanged                                                                                                                                                                                                                                                                                                                  |
| Financial custody (T0/T1/T2, settlement)                                                                               | `packages/commerce/usage`, `entitlements` (existing)                                          | Unchanged                                                                                                                                                                                                                                                                                                                  |
| Turn core, five-class outcomes, batch admission, context assembly, composition manifest                                | `packages/ai/agents` (existing, accepted Wave IV)                                             | **Accepted guarantees are retained.** Their mechanisms (turn core, `message-window`, manifest and bindings, discovery) remain **explicit simplification candidates** (FND E2 §5a). Per-step execution being the binding baseline does not prove they are needed. The skills runtime is replaced by Mastra skills (FND §2). |
| File and skill tools exposed to models                                                                                 | **Mastra** (dependency)                                                                       | Bound as trusted tool bindings under Agents `invokeTool`                                                                                                                                                                                                                                                                   |
| Collection persistence: documents, bodies, editions, adoption, grants, managed publication; read-only edition provider | `packages/platform/document-collections` (LIB-D01; name kept)                                 | Ordinary Drizzle tables plus a Mastra filesystem provider                                                                                                                                                                                                                                                                  |
| Private working-file custody: working set lifetime, fencing, receipts, selection and discard; overlay provider         | **Distinct responsibility.** Physical placement to be decided by cohesion (WSP-E2-D4).        | The standalone Workspace and Workbench packages are not proposed. The residual is _not_ assumed to belong to Document Collections.                                                                                                                                                                                         |
| Writer mission composition: mounts, tools, skills, research child, publication call                                    | Story Play (CAM-D01 decomposition candidate)                                                  | Ordinary composition                                                                                                                                                                                                                                                                                                       |
| Collection-scale retrieval                                                                                             | `document-collections/src/search/` (RET-D01)                                                  | PostgreSQL FTS/trigram. No package.                                                                                                                                                                                                                                                                                        |
| Storyteller profiles, writing skills as content, writer instructions                                                   | `packages/domain/storyteller` (STO-D01)                                                       | Content and composition                                                                                                                                                                                                                                                                                                    |
| Stories (management, membership, configuration) and Story Play (progression, decisions and attempts, writer)           | **Separate decomposition candidates, pending DOM-D01.** No Campaign umbrella runtime package. | Calls Document Collections, Agents, Models and Usage                                                                                                                                                                                                                                                                       |
| Authorization                                                                                                          | Each resource owner (AUTHZ-D02)                                                               | No ACL package                                                                                                                                                                                                                                                                                                             |
| `packages/platform/workspace` (WSP-D01 candidate)                                                                      | **Proposed unnecessary**                                                                      | Mastra Workspace plus the Library provider                                                                                                                                                                                                                                                                                 |
| `packages/platform/document-workbench`                                                                                 | **Proposed unnecessary**                                                                      | Mastra tools plus Library working-file operations                                                                                                                                                                                                                                                                          |
| `packages/foundation/text-versioning`                                                                                  | **Retained; renewed**                                                                         | Shared zstd codec for Collections and Story Play, owner-ratified 2026-12-06 ([STOR-INV-1](document-collections/STORAGE-INVESTIGATION.md)); built in WVW-10.                                                                                                                                                                |

## 3. Revision status

| #   | Design                         | Status                  | Consolidated candidate                                                                         |
| --- | ------------------------------ | ----------------------- | ---------------------------------------------------------------------------------------------- |
| 1   | FND-D01 + Wave IV Agents       | **Revised (candidate)** | [foundation-integration/E2-CONSOLIDATED.md](foundation-integration/E2-CONSOLIDATED.md)         |
| 2   | LIB-D01                        | **Revised (candidate)** | [library/E2-CONSOLIDATED.md](document-collections/E2-CONSOLIDATED.md)                          |
| 3   | WSP-D01 + Document Workbench   | **Revised (candidate)** | [workspace/E2-CONSOLIDATED.md](workspace/E2-CONSOLIDATED.md)                                   |
| 4   | RET-D01                        | **Revised (candidate)** | [retrieval/E2-CONSOLIDATED.md](retrieval/E2-CONSOLIDATED.md)                                   |
| 5   | Agent Delegation               | **Revised (candidate)** | [agent-delegation/E2-CONSOLIDATED.md](../../../../backlog/agent-delegation/E2-CONSOLIDATED.md) |
| 6   | STO-D01                        | **Revised (candidate)** | [storyteller/E2-CONSOLIDATED.md](storyteller/E2-CONSOLIDATED.md)                               |
| 7   | AUTHZ-D02                      | **Revised (candidate)** | [collaborative-access/E2-CONSOLIDATED.md](collaborative-access/E2-CONSOLIDATED.md)             |
| 8   | CAM-D01 (Stories / Story Play) | **Revised (candidate)** | [campaign/E2-CONSOLIDATED.md](campaign/E2-CONSOLIDATED.md)                                     |
| 9   | DOM-D01 + package convergence  | **Revised (candidate)** | [game-domain-decomposition/E2-CONSOLIDATED.md](game-domain-decomposition/E2-CONSOLIDATED.md)   |
| 10  | Shared walkthroughs            | **Aligned (candidate)** | [walkthroughs/E2-TECHNOLOGY-ALIGNMENT.md](walkthroughs/E2-TECHNOLOGY-ALIGNMENT.md)             |

**Convention:**

- Each design gets one consolidated candidate (`E2-CONSOLIDATED.md`), and its README points to it.
- Earlier E1 files stay unedited as history and evidence.
- Accepted canonical contracts are amended only by proposal plus owner ratification.

## 4. Consolidated decision register (for independent review and owner ratification)

Nothing below is adopted. **Accepted guarantees** (the Wave IV Agents contract, canonical product policy, AUTHZ A–F) stay binding. **Predecessor mechanisms** (E1 checkpoints) are candidates, not authority.

| Area                 | Decisions                                                                                                                                                                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agents               | FND-E2-D1 (strict schemas vs Mastra defaults), D2 (Mastra skills substitution), D3 (option 4 retained), D4 (read-tracker storage). Simplification candidates for turn core, `message-window`, manifest and discovery (FND §5a) are raised, not adopted. |
| Documents            | LIB-E2-D1 (explicit body cap; removing 512 KiB does not make sizes unlimited), D2 (immutable bodies replace Text Versioning), D3 (collaborator history: already selected by AUTHZ policy A, not open)                                                   |
| Working files        | WSP-E2-D1 (per-attempt vs persistent desk), D2 (`move_file`, `list_changes`, `discard_change`; `apply_patch` off), D3 (eviction), D4 (placement; lean Story Play)                                                                                       |
| Retrieval            | RET-E2-D1 (line/column locators; UTF-16 only where needed)                                                                                                                                                                                              |
| Delegation           | DEL-E2-D1 (same-Run vs child Workflow), D2 (researcher reads drafts?)                                                                                                                                                                                   |
| Storyteller          | STO-E2-D1 (Mastra versioned skills + PostgreSQL BlobStore), D2 (where skills attach), D3 (SQL-free reclassification, High, carried)                                                                                                                     |
| Access               | AUTHZ-E2-D1 (central amendment, carried); D2 **resolved: V1** (technical amendment prepared, not applied)                                                                                                                                               |
| Stories / Story Play | CAM-E2-D1–D3 (draft survival, passage granularity, §10.4 recovery edge); D4 disclosure class **resolved**                                                                                                                                               |
| Packages             | DOM-E2-D1 (Mastra in four packages vs two), D2 (= WSP-D4), D3 (Text Versioning / Object Storage retirement), D4 (lock order, carried)                                                                                                                   |

**Qualification:** all native PostgreSQL, Temporal and provider-path checks listed as `*-E2-Q*` are **NOT RUN**. The happy-path specimens (45/45, 5/5) do not establish safe distributed recovery.

## 5. Independent review (ChatGPT, 2026-12-05, source-and-design, at `3ab7a11fd`)

**Verdict:** keep the technology direction; apply targeted integration corrections before ratification; no further design rewrite.

**Corrections applied in custody** (uncommitted):

| Severity | Finding                                                                                                             | Correction                                                                                                                                                                                                                                                                                                 |
| -------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High     | Mastra's read-before-write tracker is in-memory per factory and records via a post-read `stat` (verified at 1.82.0) | Durable `readTracker` recording the served revision. Storage is open (FND-E2-D4): durable step results (lighter, preferred for review) or a table (fallback). See FND E2 §3a, FND-E2-Q5.                                                                                                                   |
| High     | The overlay was inconsistent across operations                                                                      | One `effective_documents(W)` view masked by `document_id` (WSP E2 §3a)                                                                                                                                                                                                                                     |
| High     | Mastra `PermissionError` was mapped to `recoverable`, while authority refusal must stop                             | Ordinary file refusals stay `recoverable`; an Offscreen `AuthorityDenied` from the fence or provider is `denied`, a sticky stop. It is raised only for revocation of the attempt's or consuming story's own authority, never for ordinary upstream changes that leave a frozen adoption valid (FND E2 §3). |
| Medium   | FND enabled `apply_patch`; WSP disabled it                                                                          | Disabled everywhere; rename uses `move_file`                                                                                                                                                                                                                                                               |
| Medium   | Change inspection and discard lacked model-facing tools                                                             | `list_changes` and `discard_change` kept model-facing (WSP, CAM, walkthroughs)                                                                                                                                                                                                                             |
| Medium   | The 16 MiB body cap exceeded the 8 MiB publication batch                                                            | Body cap proposed at 8 MiB (LIB-E2-D1)                                                                                                                                                                                                                                                                     |

**Reviewer recommendations on open decisions.** These are recommendations, **not owner decisions**; nothing is adopted.

| Topic                  | Recommendation                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Packages and placement | WSP-E2-D4 → Story Play. No Workspace or Workbench package.                                                                                  |
| Working tools          | `move_file`; `apply_patch` disabled initially; change inspection and discard model-facing                                                   |
| Storage                | Immutable PostgreSQL bodies                                                                                                                 |
| Retrieval              | Path, line and column locators                                                                                                              |
| Researcher             | Reads drafts only when the parent's server-defined scope authorizes it (DEL-E2-D2); same Run preferred, subject to native proof (DEL-E2-D1) |
| Foundation packages    | Retire Text Versioning after a consumer and stored-data census; retain Object Storage                                                       |
| Dependencies           | Direct native Mastra imports in actual consumers; no wrapper package (DOM-E2-D1)                                                            |
| Product discussion     | Three-tier draft custody plus retry vs new attempt (WSP-E2-D1)                                                                              |

**Priority for owner batching:**

- **High:** Agents execution and recovery; working-file custody and lifetime; document persistence and publication.
- **Medium:** researcher access; skill attachment; passage granularity.
- **Low:** ordinary engineering choices, decided directly without ceremony.

**Still NOT RUN:** native PostgreSQL qualification and distributed execution. No construction commission.

## 6. Owner product clarification (2026-12-05, creative corpus)

**The direction:**

- The Storyteller is a document-oriented creative author.
- Supporting documents are first-class story content alongside the passage, published atomically with it.
- Sustained passage-only generation is a creative-quality failure, judged over sustained play, with **no per-turn write quota**.
- There is no universal ontology or directory template.
- Fact, account and possibility are distinguished without treating plans as events.
- The committed corpus becomes an explorable archive for authorized users, with spoiler protection.

**Recorded in:**

| Candidate    | Location                                                           |
| ------------ | ------------------------------------------------------------------ |
| CAM E2       | §1a, §1b, CAM-E2-Q3, CAM-E2-D4                                     |
| AUTHZ E2     | §2a: policy D reopened **only** for committed supporting documents |
| WSP E2       | §1                                                                 |
| Walkthroughs | §3a                                                                |

**Owner selection still required before canonical promotion:** AUTHZ-E2-D2, with options V1–V4. The central recommendation is V1: current story members read the committed corpus at exact publications, and `spoiler` documents need an explicit reveal.

**Unchanged:**

- the technology decisions;
- atomic publication, exact history, financial custody and authorization;
- the privacy of working changes, scratch, internals, receipts and protected upstream references.

**Not yet reconciled:** the canonical product documents (`docs/product/storyteller/*`), pending ratification.

## 7. Owner decision (2026-12-05): creative corpus, product intent and visibility

**Canonical product amended (authorized):**

| Document                                            | Sections                                                                                                                                                       |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/product/storyteller/behavior-and-quality.md`  | Role; Creative freedoms; Falsifiable principles (new adopted **Creative corpus** principle, now ten); Evaluation item 4                                        |
| `docs/product/storyteller/library-and-workbench.md` | New section "The story collection is the story's world" (corpus meaning, content table, V1 story archive, spoiler protection); Source boundaries clarification |
| `docs/product/storyteller/memory-and-continuity.md` | Promotion; private plans vs archive                                                                                                                            |

**Resolved:**

- AUTHZ-E2-D2 → V1.
- CAM-E2-D4 → `ordinary`/`spoiler`. Revisions inherit their class, new documents default to `spoiler`, and the reveal is a story-level viewing preference with no ledger.

**Prepared, not applied:** the AUTHZ technical amendment (AUTHZ E2 §2a).

**Not promoted:** the broader E2 technical architecture.

**Product-intent preservation check** (E2 candidates vs walkthrough README directions and canonical product):

| #   | Finding                                                                                                                                                 | Disposition                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The creative corpus was compressed into "document tools are available"                                                                                  | Corrected: canonical product plus CAM §1a, LIB, WSP, STO, walkthroughs                                                           |
| 2   | **Creative initialization as a distinct logical assignment** (walkthrough README direction) appeared only as "an ordinary writer mission"               | Corrected in CAM E2 §1a: an initialization mission with its own purpose, not a bare first continuation                           |
| 3   | **Optional creative exploration** (memory-and-continuity: bounded lenses, private directions; optional and costed) had no realization note              | Recorded in CAM E2 §2: realized as ordinary writer work with existing tools, scratch and skills. No new tool or mandatory stage. |
| 4   | **Exact-handle reattachment of existing records to the active scene** and the `ask_memory`/`read_memory` facade (memory-and-continuity) were not mapped | Escalated; **resolved by owner decision 2026-12-05** (§8)                                                                        |

**Still required:**

- independent review of these changes;
- ratification of the remaining register;
- the AUTHZ technical amendment under the existing lifecycle;
- every `*-E2-Q*` qualification (NOT RUN);
- a separately authorized representative writer evaluation for creative quality.

## 8. Owner decision (2026-12-05): documents at hand and the retrieval facade

**Canonical product amended (authorized):**

| Document                                | Change                                                                                                                                                                                                             |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `memory-and-continuity.md`              | "Promotion and active-scene attachment" becomes **"Promotion and documents at hand"**. The "Selected retrieval routes" facade paragraph is replaced. The paraphrased-callback row no longer assumes hybrid search. |
| `behavior-and-quality.md`               | Creative-freedoms cross-reference                                                                                                                                                                                  |
| `gameplay/knowledge-and-perspective.md` | Source-linked recall                                                                                                                                                                                               |

**Selected:**

- **Typed identity/place/thread scene attachment is replaced by documents at hand.** Any relevant document can be at hand, shown as a concise exact current-version reference, never as an auto-injected body. Identity, history, access and stale-reference rules are kept. There is no scoring model and no required writer housekeeping.
- **`ask_memory` / `read_memory` are no longer required interfaces.** The E2 document tools and optional research deliver the same outcomes. Lexical retrieval is not claimed to be semantic; semantic, conceptual and hybrid routes stay a future horizon.

**Open:** CAM-E2-D5, the lifecycle of documents at hand. It is resolved through walkthroughs 03/06 and WSP-E2-D1, not a revived attachment system.

**Not amended:** technical contracts. `docs/technical/storyteller/context-selection-and-recall.md` no longer exists on `main`; existing product links to it were already broken and are unchanged. Any technical reconciliation follows its applicable approval.

**Recorded in:** RET E2 §2a, CAM E2 §2 and D5, walkthrough alignment.

## 9. Owner commission (2026-12-05): final architecture convergence

The owner selected the architecture direction. The final standing of every decision, the contradictions and gaps, the qualification and construction order, the initial slice and the source dispositions are in **[E2-RATIFICATION-CANDIDATE](E2-BASELINE-CANDIDATE.md)**. That file supersedes the provisional standing in §2 and §4 above; those sections are history.

**Selected:** LIB D1/D2; WSP D1–D4; CAM D1, D2 and D5; RET D1; DEL D2; STO D2/D3; FND D4; DOM D1–D3.

**Selected, qualification- or amendment-dependent:** LIB D2, WSP key semantics, CAM D3, DEL D1, STO D1, FND D1/D2, DOM D4.

**Binding:** LIB D3, CAM D4, FND D3, AUTHZ D2.

**Open:**

- WSP-E2-D5 (draft retention from never-settled attempts);
- the FND §5a simplification candidates (by design);
- the CAM-D3 financial-clearance contract gap.

**Prepared, not applied:** AUTHZ-E2-D1 (AUTHZ E2 §2b).

**Correction recorded:** the WSP working-file key and revision semantics (WSP E2 §3).

## 10. Independent defense corrections (2026-12-05)

**Verdict:** favorable. The eight bounded findings are dispositioned in [E2-RATIFICATION-CANDIDATE §8](E2-BASELINE-CANDIDATE.md#8-independent-defense-disposition-chatgpt-2026-12-05-at-d004b8b62).

**Selected:** WSP-E2-D5 and the working-body text-column simplification.

**Prepared:** the `agent-core` and Usage seam offers (§9 there).

**Held:** paid publication and terminal abandonment.

## 11. Ratified (2026-12-05)

The owner ratified the bounded E2 architecture: [E2-RATIFICATION-CANDIDATE §11](E2-BASELINE-CANDIDATE.md#11-ratification-owner-decision-2026-12-05-reviewed-candidate-3904ba3c1). Amendments A and B are applied. Construction planning has moved to `work/changes/open/wave-v-writer/`.
