# Wave V E2 | Ratification candidate (final architecture convergence)

**Standing:** owner commission "Wave V final architecture convergence", 2026-12-05.

- **Baseline:** `main` `b84049e2e`.
- **Status:** this is the **ratification candidate** for independent defense. It records owner-selected design direction. It is **not** technical acceptance, qualification or a construction commission.
- **Sources:** the per-design detail stays in the `E2-CONSOLIDATED.md` candidates. The decision history is in [TECHNOLOGY-CONSOLIDATION](TECHNOLOGY-CONSOLIDATION.md). Canonical product amendments of 2026-12-05 are already binding.

## 1. Selected architecture

| Package | Owns | Key technology |
| --- | --- | --- |
| `domain/stories` | Identity, members, immutable configuration, profile capture, adoption pins, managed collection association | Drizzle |
| `domain/story-play` | Decisions and attempts, publication, history, writer composition, **private working-file custody**, retained drafts, documents at hand, the story archive | Agents turn core, Mastra Workspace tools and skills, Temporal per-step Activities (when gated) |
| `domain/storyteller` | Profiles (immutable revisions, sharing, copy-first) and writing skills (Mastra versioned skills, PostgreSQL BlobStore) | Mastra, Drizzle |
| `platform/document-collections` | Committed documents, immutable bodies, editions and intervals, adoption, grants, managed publication, lexical search, read-only edition provider | PostgreSQL FTS and trigram, Mastra `WorkspaceFilesystem` |
| `ai/agents` (existing) | Turn core, outcomes, batch admission, context, bindings. The skills runtime is replaced by Mastra. | AI SDK + Mastra tools |
| `ai/models`, `commerce/*`, `domain/content-packages` | Unchanged | — |

**Not created:** Campaign, Workspace, Workbench, Retrieval and delegation packages; any memory, skills, tool or execution framework.

Apps stay thin, and the ownership graph is acyclic: Play → Stories → {Storyteller, Document Collections}. Nothing calls into Play.

## 2. Decision register (final standing)

**Legend:**

- **S:** selected.
- **SQ:** selected, qualification- or amendment-dependent.
- **B:** binding (already accepted).
- **O:** open.

| ID | Standing | Decision |
| --- | --- | --- |
| LIB-E2-D1 | S | 8 MiB initial body ceiling; separate bounds for batches, collection, reads and outputs; numbers are adjustable policy |
| LIB-E2-D2 | SQ | Immutable PostgreSQL bodies, relational history, server identity, atomic managed publication (LIB-Q1) |
| LIB-E2-D3 | B | Collaborators read retained history (AUTHZ policy A) |
| WSP-E2-D4 = DOM-E2-D2 | S | Working-file custody in Story Play |
| WSP-E2-D2 | S | Mastra file tools plus `move_file`, `list_changes`, `discard_change`; `apply_patch` off |
| WSP-E2-D1 = CAM-E2-D1 | S | Attempt-isolated custody, recoverable within the same authorized execution; retained drafts are a separate private capability |
| WSP-E2-D3 | S | Host-managed cleanup after affirmative settlement only |
| WSP key semantics | SQ | Identity-keyed rows, live-only path uniqueness, monotonic per-set revisions, no row deletion while open (WSP §3; WSP-Q1) |
| WSP-E2-D5 | **O** | Can a never-settled attempt retain drafts? Default: no. |
| CAM-E2-D2 | S | One manuscript document per published passage |
| CAM-E2-D3 | SQ | E1 §10.4: retain the sealed result; publish after clearance; terminal abandonment only after full settlement. **Needs a financial-clearance contract.** |
| CAM-E2-D4 | B | Disclosure class (canonical product 2026-12-05) |
| CAM-E2-D5 | S | Documents at hand: about 20, recency order, refreshed by parent reads and accepted changes |
| RET-E2-D1 | S | `path:line:column`: 1-based line; 1-based column in UTF-16 code units; `read_file` offsets in lines; no UTF-8 byte offsets |
| DEL-E2-D1 | SQ | Same-Run child via ordinary invocation (DEL-Q1) |
| DEL-E2-D2 | S | Explicitly scoped read-only draft access; no scratch, writes or expansion |
| STO-E2-D1 | SQ | Mastra versioned skills plus a minimal PostgreSQL BlobStore (STO-Q1) |
| STO-E2-D2 | S | Built-in plus profile-selected skills; exact versions captured |
| STO-E2-D3 | S | Storyteller SQL-free reclassification (applied in construction) |
| FND-E2-D1 | SQ | Native schema defaults. **Needs an `agent-core.md` amendment.** Raw and effective input both kept. |
| FND-E2-D2 | SQ | Mastra skills replace the custom runtime. **Needs formal amendment.** |
| FND-E2-D3 | B | Per-step Temporal Activities (option 4) |
| FND-E2-D4 | S | Read observations in durable step results via `readTracker`; table as fallback |
| FND §5a | **O** (by design) | Turn core, `message-window`, manifest/bindings, discovery: necessity evaluated against the first consumer |
| DOM-E2-D1 | S | Direct pinned Mastra imports in actual consumers |
| DOM-E2-D3 | S (conditional) | Retire Text Versioning after a census; retain Object Storage |
| DOM-E2-D4 | SQ | Finance-first and domain lock order (native concurrency proof) |
| AUTHZ-E2-D1 | Prepared | Consolidated technical amendment (AUTHZ E2 §2b) |
| AUTHZ-E2-D2 | B | V1 archive (canonical product) |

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

| # | Item | Evidence | Needed |
| --- | --- | --- | --- |
| 1 | FND-E2-D1 conflicts with the accepted strict-schema clause | `docs/technical/platform/agent-core.md` (owner-ratified): no transforms or defaults; Mastra schemas carry defaults (FND E2 §6) | Formal amendment before construction relies on Mastra tool schemas |
| 2 | CAM-E2-D3 relies on "financial clearance" and "affirmatively permanent refusal" | No USG/ENT interface defines either today | Owner contract (USG/ENT) before the recovery edge is accepted |
| 3 | Read observations in step results must fit payload custody | FND private-payload rule | Carry `document_id` and revision only; verify in FND-Q5 |
| 4 | `read_file` header shows mount-relative paths while `grep` shows full paths | workspace-reuse E1 observation | Upstream issue or local tolerance (WSP-Q3) |
| 5 | PostgreSQL character positions vs UTF-16 columns | RET-E2-D1 | Conversion tested in RET-Q1 |

None of these blocks independent defense. Items 1 and 2 block only their affected construction scope.

## 5. Qualification and construction order (by real dependency)

| Step | Work | Proof (all NOT RUN) | Gate |
| --- | --- | --- | --- |
| 0 | Independent defense of this candidate; ratify; apply the AUTHZ amendment, the `agent-core` amendment (FND-D1, D2) and Text Versioning census | Review verdicts | Owner ratification |
| 1 | `document-collections`: tables, bodies, editions, managed publication, edition provider, search | LIB-Q1–Q3, RET-Q1–Q3 (native PostgreSQL, provider-free) | Construction commission |
| 2 | `story-play` working custody: working set and files, overlay provider, `move_file`/`list_changes`/`discard_change`, receipts, fence, read observations | WSP-Q1, FND-Q1/Q2/Q5, AUTHZ-Q1 | After 1 |
| 3 | Writer composition in-process: Agents `runTurn` with Mastra tools and skills over a **scripted model**; initialization and continuation missions; `WriterProposal`; atomic passage plus corpus publication; documents at hand; retained drafts | CAM-Q1, CAM-Q5, CAM-Q4 and AUTHZ-Q3 (archive) | After 2 |
| 4 | `stories` (minimal management and configuration) and `storyteller` profiles and skills (STO reclassification) | STO-Q1/Q2 | Parallel with 2 and 3 |
| 5 | Durable execution: Temporal per-step Activities, Usage T0/T1/T2, fencing across Runs, research child same-Run | FND native, DEL-Q1, DOM-D4 concurrency, CAM-D3 (after the USG contract) | After 3; Worker activation needs separate authorization |
| 6 | Real provider and creative quality | CAM-Q3 representative writer evaluation | **Separate paid-call authorization** |
| 7 | Text Versioning retirement | Census result | After 0 |

**Smallest coherent initial slice (steps 1–3, provider-free).** One story with a managed collection runs a creative-initialization mission and continuation missions:

- through the real Agents turn core, with native Mastra tools and skills;
- over PostgreSQL bodies, working custody and the read-only reference provider;
- publishing a manuscript passage and supporting documents atomically;
- refreshing documents at hand;
- serving the story archive with spoiler protection.

It uses a **scripted model** only to make the interfaces and integrity provable without paid calls. **This is the first construction stage of the full document-oriented writer product, not a reduced product scope.** The creative-corpus objectives and their creative-quality evaluation (step 6) remain required.

## 6. Existing source: retain, replace, retire

| Source on `main` | Disposition |
| --- | --- |
| `packages/ai/agents/src/turn/*` (about 560 lines), `context/*` (486), `composition/*` (619) | **Retain** as accepted. Explicit simplification candidates (FND §5a), evaluated at first-consumer construction. |
| `packages/ai/agents/src/skills/*` (629) | **Replace** with Mastra skills (FND-D2, STO-D1) after amendment and qualification |
| `packages/ai/agents/src/tools/local-tool.ts` (284) | **Retain** for Offscreen tools (`move_file`, `list_changes`, `discard_change`, `search_documents`, `document_history`, `research`). Mastra tools bind beside it (FND §3). |
| `packages/foundation/text-versioning` | **Retire** after the census (no package consumer found on `main`). No deletion now. |
| `packages/foundation/object-storage` | **Retain** (media, portraits, other consumers) |
| `packages/ai/models`, `commerce/*`, `domain/content-packages`, `foundation/{db,config,cache,observability}`, `platform/authn` | Retain |
| `scripts/repo-tools/module-graph.mjs`, `eslint.config.mjs` | **Change** in construction: Storyteller reclassification (STO-D3); a Mastra exclusion from Workflow closures |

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
