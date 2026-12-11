# Wave V E2 | Ratification candidate (final architecture convergence)

**Standing:** owner commission "Wave V final architecture convergence", 2026-12-05.

- **Baseline:** `main` `b84049e2e`; independent-review corrections applied at `d004b8b62` (§8).
- **Status:** **owner-ratified 2026-12-05** at the bounded scope of §10 (§11). Ratification is not evidence of implementation, native qualification or paid-execution authority.
- **Sources:** the per-design detail stays in the `E2-CONSOLIDATED.md` candidates. The decision history is in [TECHNOLOGY-CONSOLIDATION](TECHNOLOGY-CONSOLIDATION.md). Canonical product amendments of 2026-12-05 are already binding.

## 1. Selected architecture

| Package                                              | Owns                                                                                                                                                      | Key technology                                                                                 |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `domain/stories`                                     | Identity, members, immutable configuration, profile capture, adoption pins, managed collection association                                                | Drizzle                                                                                        |
| `domain/story-play`                                  | Decisions and attempts, publication, history, writer composition, **private working-file custody**, retained drafts, documents at hand, the story archive | Agents turn core, Mastra Workspace tools and skills, Temporal per-step Activities (when gated) |
| `domain/storyteller`                                 | Profiles (immutable revisions, sharing, copy-first) and writing skills (Mastra versioned skills, PostgreSQL BlobStore)                                    | Mastra, Drizzle                                                                                |
| `platform/document-collections`                      | Committed documents, immutable bodies, editions and intervals, adoption, grants, managed publication, lexical search, read-only edition provider          | PostgreSQL FTS and trigram, Mastra `WorkspaceFilesystem`                                       |
| `ai/agents` (existing)                               | Turn core, outcomes, batch admission, context, bindings. The skills runtime is replaced by Mastra.                                                        | AI SDK + Mastra tools                                                                          |
| `ai/models`, `commerce/*`, `domain/content-packages` | Unchanged                                                                                                                                                 | —                                                                                              |

**Not created:** Campaign, Workspace, Workbench, Retrieval and delegation packages; any memory, skills, tool or execution framework.

Apps stay thin, and the ownership graph is acyclic: Play → Stories → {Storyteller, Document Collections}. Nothing calls into Play.

## 2. Decision register (final standing)

**Legend:**

- **S:** selected.
- **SQ:** selected, qualification- or amendment-dependent.
- **B:** binding (already accepted).
- **O:** open.

| ID                    | Standing                                      | Decision                                                                                                                                                                                                                                                                     |
| --------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LIB-E2-D1             | S                                             | 8 MiB initial body ceiling; separate bounds for batches, collection, reads and outputs; numbers are adjustable policy                                                                                                                                                        |
| LIB-E2-D2             | **Ratified as corrected** (owner, 2026-12-06) | [STOR-INV-1](document-collections/STORAGE-INVESTIGATION.md): collection-scoped PostgreSQL zstd delta chains plus an indexed-text projection; relational history, server identity and atomic managed publication unchanged; construction in WVW-10                            |
| LIB-E2-D3             | B                                             | Collaborators read retained history (AUTHZ policy A)                                                                                                                                                                                                                         |
| WSP-E2-D4 = DOM-E2-D2 | S                                             | Working-file custody in Story Play                                                                                                                                                                                                                                           |
| WSP-E2-D2             | S                                             | Mastra file tools plus `move_file`, `list_changes`, `discard_change`; `apply_patch` off                                                                                                                                                                                      |
| WSP-E2-D1 = CAM-E2-D1 | S                                             | Attempt-isolated custody, recoverable within the same authorized execution; retained drafts are a separate private capability                                                                                                                                                |
| WSP-E2-D3             | S                                             | Host-managed cleanup after affirmative settlement only                                                                                                                                                                                                                       |
| WSP key semantics     | SQ                                            | Identity-keyed rows; per-area, live-only path uniqueness; monotonic per-set revisions; rows kept on discard; `path_occupied` refusal on restore; separate candidate and scratch views (WSP §3/§3a/§4; WSP-Q1)                                                                |
| WSP-E2-D5             | S                                             | Unresolved attempts never promote retained drafts; retention only at affirmative settlement from the sealed `privateRetain`; continuation by copy from read-only `/drafts`; disposal by `releaseDrafts` or the owner; no silent eviction                                     |
| Working body lifetime | S                                             | Ordinary `text` columns for working and retained-draft bodies; insert into the Collections content store (`collection_content`, STOR-INV-1) only at publication (WSP §3)                                                                                                     |
| CAM-E2-D2             | S                                             | One manuscript document per published passage                                                                                                                                                                                                                                |
| CAM-E2-D3             | SQ                                            | E1 §10.4 retain/publish/abandon. **Financial seam offered** (CAM §2a: `inspectOperationInTransaction` + `publicationClearance`). **Paid publication and terminal abandonment held.**                                                                                         |
| CAM-E2-D4             | B                                             | Disclosure class (canonical product 2026-12-05)                                                                                                                                                                                                                              |
| CAM-E2-D5             | S                                             | Documents at hand: references scoped `managed` or `adoption:<id>`; about 20, recency order; refreshed by parent reads and accepted changes                                                                                                                                   |
| RET-E2-D1             | S                                             | `path:line:column`: 1-based line; 1-based column in UTF-16 code units; `read_file` offsets in lines; no UTF-8 byte offsets                                                                                                                                                   |
| DEL-E2-D1             | SQ                                            | Same-Run child via ordinary invocation (DEL-Q1)                                                                                                                                                                                                                              |
| DEL-E2-D2             | S                                             | Explicitly scoped read-only draft access; no scratch, writes or expansion                                                                                                                                                                                                    |
| STO-E2-D1             | SQ                                            | Mastra versioned skills plus a minimal PostgreSQL BlobStore (STO-Q1)                                                                                                                                                                                                         |
| STO-E2-D2             | S                                             | Built-in plus profile-selected skills; exact versions captured                                                                                                                                                                                                               |
| STO-E2-D3             | S                                             | Storyteller SQL-free reclassification (applied in construction)                                                                                                                                                                                                              |
| FND-E2-D1             | SQ                                            | Mastra tools use native deterministic defaults through a separate binding; local tools stay strict; raw and effective input kept; effect identity = effect key + raw-input hash + pin. **Correction:** the rule is in source, not in the ratified text (amendment offer §9). |
| FND-E2-D2             | SQ                                            | Mastra skills replace the custom runtime. **Needs formal amendment.**                                                                                                                                                                                                        |
| FND-E2-D3             | B                                             | Per-step Temporal Activities (option 4)                                                                                                                                                                                                                                      |
| FND-E2-D4             | S                                             | Read observations `{scope, document_id, revision}` in durable step results via `readTracker`; no paths or bodies; table as fallback                                                                                                                                          |
| FND §5a               | **O** (by design)                             | Turn core, `message-window`, manifest/bindings, discovery: necessity evaluated against the first consumer                                                                                                                                                                    |
| DOM-E2-D1             | S                                             | Direct pinned Mastra imports in actual consumers                                                                                                                                                                                                                             |
| DOM-E2-D3             | **Ratified as corrected** (owner, 2026-12-06) | Text Versioning renewed as the shared zstd codec (STOR-INV-1, WVW-10); retain Object Storage                                                                                                                                                                                 |
| DOM-E2-D4             | SQ                                            | Finance-first and domain lock order (native concurrency proof)                                                                                                                                                                                                               |
| AUTHZ-E2-D1           | Prepared                                      | Consolidated technical amendment (AUTHZ E2 §2b)                                                                                                                                                                                                                              |
| AUTHZ-E2-D2           | B                                             | V1 archive (canonical product)                                                                                                                                                                                                                                               |

**Binding product (canonical, 2026-12-05):**

- creative corpus;
- creative initialization;
- the Creative corpus principle;
- the archive and spoilers;
- documents at hand;
- retrieval without the old facade.

## 3. Guarantees preserved (unchanged by any selection)

- Exact effect identity (code-owned effect key), stale-executor fencing (exact Run), `unknown` means hold.
- Private payload custody (no private bodies in Temporal history; read observations carry ids and revisions only).
- Financial admission T0/T1/T2, one-use dispatch, provider-spend safeguards.
- Frozen adoption, exact history, atomic publication, authorization per resource owner.
- No skill-granted authority, no scripts or sandbox, explicit size bounds.

## 4. Contradictions and gaps (flagged with evidence, not resolved)

| #   | Item                                                                                                                                                                                          | Evidence                                                                     | Needed                                                                                                                                                                            |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | ~~FND-E2-D1 conflicts with the accepted contract~~ **Corrected:** the ratified `agent-core.md` does not state the no-defaults rule. It is enforced in `local-tool.ts:27,158` for local tools. | Source inspection at `d004b8b62`                                             | Explicit amendment (§9) so Mastra bindings are not mistaken for local tools                                                                                                       |
| 2   | CAM-E2-D3 needs a same-transaction financial check                                                                                                                                            | `inspectOperation` opens its own transaction (`usage/src/operations.ts:903`) | Usage seam offer (§9, CAM §2a); **paid-publication scope held**. The source of an "affirmatively permanent refusal" fact is still undefined, so terminal abandonment is held too. |
| 3   | Read observations in step results must fit payload custody                                                                                                                                    | FND private-payload rule                                                     | Resolved by design: `{scope, document_id, revision}` with no path or body. Verified in FND-Q5.                                                                                    |
| 4   | `read_file` header shows mount-relative paths while `grep` shows full paths                                                                                                                   | workspace-reuse E1 observation                                               | Upstream issue or local tolerance (WSP-Q3)                                                                                                                                        |
| 5   | PostgreSQL character positions vs UTF-16 columns                                                                                                                                              | RET-E2-D1                                                                    | Conversion tested in RET-Q1                                                                                                                                                       |

None of these blocks independent defense. Items 1 and 2 block only their affected construction scope.

## 5. Qualification and construction order (by real dependency; reordered after independent review)

Independent rows may overlap. Each consumer is built against **real** owner contracts, never imagined interfaces.

| Step | Work                                                                                                                                                                                                                                                                                                                     | Proof (all NOT RUN)                | Depends on                                                      |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- | --------------------------------------------------------------- |
| 0    | Ratify. Apply the amendments in §9 (AUTHZ, `agent-core`). Text Versioning census. Usage owner reviews the seam offer.                                                                                                                                                                                                    | Review verdicts                    | —                                                               |
| 1    | **Document Collections:** tables, immutable bodies, editions, managed publication API, read-only edition provider, lexical search and provider `grep`                                                                                                                                                                    | LIB-Q1–Q3, RET-Q1–Q3               | 0                                                               |
| 2    | **Stories + Storyteller (minimum real owners):** story with managed collection association, members, immutable configuration and profile capture; profiles (revision CAS, copy-first) and Mastra versioned skills; Storyteller reclassification                                                                          | STO-Q1/Q2, Stories invariants      | 0; Stories uses step 1's API (can overlap)                      |
| 3    | **Story Play working environment:** working set and files (text bodies, per-area views), overlay provider, `move_file`/`list_changes`/`discard_change`, receipts, fence, read observations, retained drafts                                                                                                              | WSP-Q1, FND-Q1/Q2/Q5, AUTHZ-Q1     | 1, 2                                                            |
| 4    | **Integrated writer:** Agents `runTurn` with Mastra tools and skills over a **scripted model**; creative initialization and continuation; `WriterProposal`; atomic publication of passage plus corpus; documents at hand; archive and spoilers. Publication runs **without paid operations** (the finance seam is held). | CAM-Q1/Q4/Q5, AUTHZ-Q3             | 3                                                               |
| 5    | **Durable and financial integration:** Temporal per-step Activities, Usage T0/T1/T2, the Usage seam (CAM §2a), fencing across Runs, research child same-Run, lock order                                                                                                                                                  | FND native, DEL-Q1, CAM-Q6, DOM-D4 | 4; Usage seam accepted; Worker activation separately authorized |
| 6    | **Creative qualification:** representative real storytelling                                                                                                                                                                                                                                                             | CAM-Q3                             | 5; **separate paid-call authorization**                         |
| 7    | Text Versioning retirement                                                                                                                                                                                                                                                                                               | Census                             | 0                                                               |

**Exact proposed first construction scope (steps 1–4).** Every item is provider-free and needs no Worker and no paid call.

1. **`packages/platform/document-collections`:** the relations and migration (content store per STOR-INV-1, WVW-10); documents, editions, adoption validation, managed `prepare`/`commit`; the edition `WorkspaceFilesystem` provider; PostgreSQL search with `grep()` and `search_documents`; native PostgreSQL tests LIB-Q1–Q3 and RET-Q1–Q3.
2. **`packages/domain/stories` and `packages/domain/storyteller`:** create a story with its managed collection; members; configuration capture; profile CRUD with revision CAS and copy; skill publication and versioned source; the SQL-free reclassification in `module-graph.mjs` and `eslint.config.mjs`.
3. **`packages/domain/story-play`:** `working/` (tables, provider, three tools, receipts, fence, read observations, retained drafts); `writer/` (mission definition, instructions, terminal schema, Workspace composition and bindings); publication **without a paid operation**; documents at hand; archive read.
4. **The `@mastra/core` pin added** to `ai/agents`, `story-play`, `storyteller` and `document-collections`; the Mastra tool binding in `ai/agents` (`workspace-tools.ts`); the skills runtime replaced after amendment.
5. **One provider-free integrated test:** creative initialization, then about 3 continuations with a scripted model. It establishes and revises a corpus, publishes the passage plus supporting documents atomically, refuses scratch, keeps drafts private, serves the archive with spoilers, and refreshes documents at hand.

This is the first construction stage of the full document-oriented writer, **not a reduced product scope**. Paid publication (step 5) and creative quality (step 6) stay required.

## 6. Existing source: retain, replace, retire

| Source on `main`                                                                                                              | Disposition                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/ai/agents/src/turn/*` (about 560 lines), `context/*` (486), `composition/*` (619)                                   | **Retain** as accepted. Explicit simplification candidates (FND §5a), evaluated at first-consumer construction.                                                           |
| `packages/ai/agents/src/skills/*` (629)                                                                                       | **Replace** with Mastra skills (FND-D2, STO-D1) after amendment and qualification                                                                                         |
| `packages/ai/agents/src/tools/local-tool.ts` (284)                                                                            | **Retain** for Offscreen tools (`move_file`, `list_changes`, `discard_change`, `search_documents`, `document_history`, `research`). Mastra tools bind beside it (FND §3). |
| `packages/foundation/text-versioning`                                                                                         | **Retain and renew** as the shared codec (STOR-INV-1, WVW-10). No deletion.                                                                                               |
| `packages/foundation/object-storage`                                                                                          | **Retain** (media, portraits, other consumers)                                                                                                                            |
| `packages/ai/models`, `commerce/*`, `domain/content-packages`, `foundation/{db,config,cache,observability}`, `platform/authn` | Retain                                                                                                                                                                    |
| `scripts/repo-tools/module-graph.mjs`, `eslint.config.mjs`                                                                    | **Change** in construction: Storyteller reclassification (STO-D3); a Mastra exclusion from Workflow closures                                                              |

## 7. Remaining requirements

- **Independent defense of this candidate.** In particular:
  - the WSP key semantics;
  - documents at hand;
  - retained drafts;
  - the AUTHZ amendment;
  - contradictions 1–2.
- **Owner ratification** and the formal amendments (AUTHZ, `agent-core`).
- **Native PostgreSQL, distributed execution and creative-quality qualification**, all NOT RUN.
- **Construction commission** per step, plus the separate Worker activation and paid-call authorizations.

## 8. Independent defense disposition (ChatGPT, 2026-12-05, at `d004b8b62`)

**Verdict:** favorable on architectural direction; bounded corrections before affected construction; no technology reopened.

| #   | Finding                                                                   | Disposition                                                                                                                   |
| --- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 1   | WSP §4 still said discard deletes rows; restoring onto a reused base path | **Corrected:** rows are kept; `path_occupied` is a recoverable refusal (WSP §4)                                               |
| 2   | Scratch and candidate namespaces                                          | **Corrected:** per-area views and uniqueness; cross-area move refused; scratch never selectable (WSP §3a)                     |
| 3   | Document references need collection or adoption scope                     | **Corrected:** at-hand and read observations carry `scope`; no paths or bodies in durable history (CAM-D5, FND-D4)            |
| 4   | Retained draft continuation and disposal; unresolved attempts             | **Corrected and selected:** WSP-E2-D5                                                                                         |
| 5   | Temporary bodies in the insert-only store                                 | **Selected simplification (authorized by the commission):** text columns; insert into `document_body` at publication (WSP §3) |
| 6   | Financial same-transaction check                                          | **Seam offered** (CAM §2a); paid-publication scope held                                                                       |
| 7   | Exact tool-schema clause                                                  | **Corrected:** the rule is in source, not ratified text; amendment offer below                                                |
| 8   | Construction order                                                        | **Reordered:** Stories and Storyteller before their indispensable Story Play consumers (§5)                                   |

## 9. Exact technical amendment offers (prepared; applied only after ratification)

**A. `docs/technical/platform/agent-core.md`**, section "Wave IV E1 selected agent foundation".

1. **After the bullet "Tool execution. TOOL validates, authorizes per effect and invokes the trusted binding."** add:

   > - Offscreen-authored local tools use strict input objects without transforms, defaults or coercion. Pinned third-party tool bindings (Mastra Workspace file and skill tools at one exact version) may apply their native deterministic schema defaults. Such a binding refuses unknown keys, records both the raw provider input and the effective validated input, and derives effect identity from the code-owned effect key, the raw-input digest and the pinned tool version. A provider call ID never identifies an effect.

2. **Replace the bullet "Skills use the open Agent Skills format with a strict profile. …"** with:

   > - Skills use the open Agent Skills format. A strict profile check runs once at publication. Discovery, catalog formatting and loading use Mastra's native skill source and tools over an exact immutable version captured by `SkillRef {name, digest}`. Activation never grants authority, and no scripts run (no sandbox is configured).

**B. AUTHZ** (`security-and-trust-boundaries.md`): AUTHZ E2 §2b, unchanged.

**C. Usage seam:** CAM E2 §2a. It is an offer to the Usage owner and its technical contract. Applied only with the Usage owner's acceptance and the native proof CAM-Q6.

## 10. Final bounded acceptance scope (what ratification would accept)

- **Accept:**
  - the architecture, package map and every **S** and **B** row in §2;
  - the **SQ** rows as selected direction whose technical acceptance waits for the named proof or amendment;
  - amendments A and B;
  - construction steps 1–4 for commissioning.
- **Do not accept yet:**
  - paid publication and terminal abandonment (seam C plus CAM-Q6);
  - distributed recovery (FND native, DEL-Q1);
  - creative quality (CAM-Q3);
  - Text Versioning deletion (census).
- **Kept explicitly open:** the FND §5a simplification candidates, evaluated at first-consumer construction.

## 11. Ratification (owner decision, 2026-12-05, reviewed candidate `3904ba3c1`)

The owner ratified the bounded architecture of §10 after ChatGPT's favorable independent defense.

- **Accepted:**
  - the selected architecture, package ownership, product direction and **S** mechanisms;
  - **SQ** rows as conditional on their named evidence.
- **Amendments A and B** are applied to `docs/technical/platform/agent-core.md` and `security-and-trust-boundaries.md`, with provenance notes. The replaced text is recoverable at `3904ba3c1`.
- **Amendment C (Usage seam)** stays an offer.
- **Held:** paid publication, terminal abandonment, distributed recovery, Worker activation and Text Versioning deletion.

**Text Versioning census (source scope, at `3904ba3c1`):**

- Zero workspace package dependents.
- No database tables or migrations.
- References only in the `eslint.config.mjs` ban list (line 90) and `scripts/repo-tools/web-lint-negatives.mjs` (lines 73, 112).
- The package stores objects only through an injected Object Storage origin. **Live bucket contents are unobserved (NOT RUN).**

Retirement may proceed as a construction Change once a stored-data check of deployed buckets is authorized. No deletion now.

**Construction planning** for steps 1–4: see [construction batch](implementation/EPIC.md).
