# Wave V writer | E2 provider-free construction group (steps 1–4)

**Status: PLANNED, not commissioned, not independently reviewed.** No source changed and nothing ran. Every proof below is NOT RUN.

## Basis

| Item | Value |
| --- | --- |
| Authority | [E2 ratification candidate](../../../designs/committee/domain-wave-v/E2-RATIFICATION-CANDIDATE.md) §5 "Exact proposed first construction scope", §6, §10, §11 (owner-ratified 2026-12-05 at reviewed candidate `3904ba3c1`). Amendments A and B are applied in [agent-core](../../../../docs/technical/platform/agent-core.md) and [security-and-trust-boundaries](../../../../docs/technical/platform/security-and-trust-boundaries.md). |
| Design inputs | E2 consolidated files: [LIB](../../../designs/open/library/E2-CONSOLIDATED.md), [RET](../../../designs/open/retrieval/E2-CONSOLIDATED.md), [WSP](../../../designs/open/workspace/E2-CONSOLIDATED.md), [STO](../../../designs/open/storyteller/E2-CONSOLIDATED.md), [CAM](../../../designs/open/campaign/E2-CONSOLIDATED.md) (plus [CAM E1](../../../designs/open/campaign/E1-STORIES-PLAY.md) §2–§6), [FND](../../../designs/open/foundation-integration/E2-CONSOLIDATED.md) |
| Planning base | `main` `5a11570e9747c514f90d6a3970f2d1ecd24b2192` (tree clean). Local dirty paths of other checkouts: unobserved. |
| Mastra facts | Verified against an installed `@mastra/core@1.82.0` in a disposable scratch install: `WorkspaceFilesystem`, `FileReadTracker`, `createWorkspaceTools` (per-tool `enabled`, `name`, `requireReadBeforeWrite`, `maxOutputTokens`), `createSkillTools`, `VersionedSkillSource`, `CompositeVersionedSkillSource`, `collectSkillForPublish`, abstract `BlobStore` and `InMemoryBlobStore` (`@mastra/core/storage`). The install closure is about 145 packages and 177 MB. |
| Route | Material multi-task delegation, because the work adds new durable state across four new packages. Each Change has CHANGE, TASKS, SOURCE-MAP and PROOF. A formal readiness review and a commission are required before dispatch. |

**ID family: `WVW-NN` (Wave V Writer).** This follows the AGF-NN group precedent. Per-design prefixes such as `LIB-E2-01` would collide with the design decision and proof IDs (`LIB-E2-D1`, `LIB-E2-Q1`), and four Changes each span two or more designs.

## Changes

| Change | Outcome | Depends on | Step |
| --- | --- | --- | --- |
| [WVW-01](wvw-01-document-collections/CHANGE.md) | `@offscreen/document-collections`: the relations plus the search projection, the migration, edits and editions, adoption validation, managed `prepare`/`commit`, and a read-only edition `WorkspaceFilesystem` | Mastra pin (custodian) | 1 |
| [WVW-02](wvw-02-search-history/CHANGE.md) | `search_documents`, `document_history` and provider `grep()` over PostgreSQL, with the shared line extractor for overlays | WVW-01 | 1 |
| [WVW-03](wvw-03-storyteller/CHANGE.md) | `@offscreen/storyteller`: profiles (revision CAS, history, restore, copy, members, archive), Mastra versioned skills on a PostgreSQL `BlobStore`, and the STO-D3 tooling reclassification | Mastra pin | 2 |
| [WVW-04](wvw-04-stories/CHANGE.md) | `@offscreen/stories`: story with its managed collection, members, immutable configuration with profile and edition capture, and `requireCurrentParticipant` | WVW-01, WVW-03 | 2 |
| [WVW-05](wvw-05-agents-mastra-binding/CHANGE.md) | Agents: Mastra tool and skill binding (`workspace-tools.ts`, `classifyMastraResult`), writer-sized context ceilings, and Mastra excluded from the turn closure | Mastra pin | 4 (binding) |
| [WVW-06](wvw-06-agents-skills-retirement/CHANGE.md) | Retire the Agents skills runtime and the `LOAD_SKILL` turn rule; migrate the Models specimen tests | WVW-05, **OD-1** | 4 (replacement) |
| [WVW-07](wvw-07-story-play-working/CHANGE.md) | `@offscreen/story-play` working custody: admission and attempt rows, working set and files, overlay provider, `move_file`/`list_changes`/`discard_change`, receipts, fence, read observations | WVW-02, WVW-04, WVW-05 | 3 |
| [WVW-08](wvw-08-writer-publication/CHANGE.md) | Writer composition, the internal post-clearance publication step, retained drafts, documents at hand, archive read | WVW-03, WVW-07 | 4 |
| [WVW-09](wvw-09-joint-qualification/CHANGE.md) | Joint provider-free qualification: initialization plus three continuations over a scripted model | WVW-08 | 4 (proof) |

```mermaid
graph LR
  PIN[Custodian: Mastra pin commit] --> W01[WVW-01 Collections]
  PIN --> W03[WVW-03 Storyteller]
  PIN --> W05[WVW-05 Agents binding]
  W01 --> W02[WVW-02 Search]
  W01 --> W04[WVW-04 Stories]
  W03 --> W04
  W05 --> W06[WVW-06 Skills retirement]
  OD1{{OD-1 owner}} --> W06
  W02 --> W07[WVW-07 Working custody]
  W04 --> W07
  W05 --> W07
  W03 --> W08[WVW-08 Writer + publication]
  W07 --> W08
  W08 --> W09[WVW-09 Joint qualification]
```

**Safe parallel groups** (each Change in its own worktree):

- **G1:** WVW-01, WVW-03 and WVW-05. These are disjoint packages. Their only shared writes are the migration journal (WVW-01 and WVW-03, see below), plus `eslint.config.mjs` and `module-graph.mjs`, which only WVW-03 owns.
- **G2:** WVW-02, WVW-04, and WVW-06 (once OD-1 is decided). Each waits for its own dependencies.
- **G3:** WVW-07. **G4:** WVW-08. **G5:** WVW-09. These run serially.

**Shared exclusive writers.** Each of these is serialized at join, not treated as a dependency:

- **`pnpm-lock.yaml` and dependency sections.** The group custodian applies them once, before any dispatch:
  - `@mastra/core: 1.82.0` in the `pnpm-workspace.yaml` catalog;
  - `catalog:` references in `ai/agents` and the four new packages;
  - `drizzle-orm`/`pg`/`zod 4.6.7` in the new packages;
  - workspace edges.

  A worker never edits a manifest dependency block.
- **Migration stream:** `packages/foundation/db/migrations/**`, `tools/db-migrations/src/registry/index.ts`, `tools/db-migrations/test/fixtures/schema-baseline.json`, `packages/foundation/db/test/unit/migration-journal.test.ts` and `tools/db-migrations/scripts/rolling-guards.test.mjs` (as in commit `f602aae0c`).
  - Five migrations land, in join order: WVW-01, WVW-03, WVW-04, WVW-07 and WVW-08.
  - **Generate the migration last, after merging the current integration head.** If another migration joined in the meantime, delete and regenerate it. Never renumber by hand.
- **`eslint.config.mjs` and `scripts/repo-tools/module-graph.mjs`:** WVW-03 only.
- **`packages/ai/agents/src/composition/index.ts` and its README:** WVW-05, then WVW-06.

## Repository structure

```text
before (main 5a11570e9)                       after (group joined)
packages/platform/authn                       packages/platform/authn
                                              packages/platform/document-collections   NEW  (WVW-01/02)
packages/domain/content-packages              packages/domain/content-packages
                                              packages/domain/storyteller              NEW  (WVW-03)
                                              packages/domain/stories                  NEW  (WVW-04)
                                              packages/domain/story-play               NEW  (WVW-07/08/09)
packages/ai/agents/src/skills/*  (629 lines)  deleted                                       (WVW-06)
packages/ai/agents/src/turn/control-tools.ts  deleted                                       (WVW-06)
packages/ai/agents/src/tools/local-tool.ts    retained; + tools/workspace-tools.ts          (WVW-05)
packages/foundation/db/migrations 0000,0001   + four generated migrations
tools/db-migrations/src/registry/{auth,usage} + collections, storyteller, stories, story-play
```

There is no `packages/platform/workspace`, no `document-workbench`, no `retrieval` package and no Mastra wrapper package (WSP-E2-D4, DOM-E2-D2).

**Existing source:**

- **Retained:** `agents/src/{turn,context,composition}` (caps and turn-closure edits only), `local-tool.ts`, `models`, `usage`, `db`, `object-storage`, `text-versioning` (no deletion; census only).
- **Replaced:** `agents/src/skills/*`, `control-tools.ts` and the `LOAD_SKILL` rule (`run-turn.ts:48`, `:289–290`), in WVW-06.
- **Changed:** `module-graph.mjs:94` (remove `@offscreen/storyteller` from `SQL_FREE_CLOSURE_ROOTS`), `eslint.config.mjs:439–474` (lift the Storyteller db ban) and `:90` (server-only specifiers).

## Provider-free and publication safety (PD-2)

- **Scripted model, tests only.** The model enters only through the Agents `generateStep` port, built by test fixtures as in `packages/ai/agents/test/fixtures/scripted-ports.mjs` (`createScriptedPorts`). No production module imports a scripted port, and Models has no production `generateStep` (`@offscreen/models` exports only `./package.json`).
- **Publication.** WVW-08 builds only the post-clearance transaction body `commitPublication(tx, …)`. It runs story authority → attempt fence → `commitManagedEdition(tx)` → `story_publication` and documents → at-hand → settlement.
  - It lives in `src/publication/commit.ts` and is **not** reachable through `package.json` `exports`.
  - No exported publish operation, decision admission (T0), HTTP route or Activity is built.
  - There is no clearance parameter, flag or injectable port.
- **Step 5 adds the only public entry,** `publishAttempt = tx { Usage inspectOperationInTransaction + publicationClearance; commitPublication }` (CAM E2 §2a), after the Usage seam and CAM-Q6 are accepted.
- **Test rows.** Tests create admission and attempt rows with direct fixture inserts and call `commitPublication` by relative import inside the package's own tests.
- **Evidence.** WVW-09 includes a negative export check: `exports` resolution cannot reach `commitPublication`, and a repo grep finds no non-test importer.
- **Open for review.** This position is consequential. An independent reviewer and the owner should confirm it. If it is rejected, publication cannot be tested without a held seam, so WVW-08 T05 and WVW-09 would stop. Nothing would be designed around it.

## Proof

| Change | Gate before join (source scope) | Native PostgreSQL (NOT RUN, named owner) |
| --- | --- | --- |
| WVW-01 | build, typecheck, unit, registry identity, `check:history` | LIB-Q1, LIB-Q2, LIB-Q3: acceptance lead on a disposable cluster |
| WVW-02 | build, unit (line and UTF-16 column extractor vs Mastra local grep) | RET-Q1, RET-Q2, RET-Q3 |
| WVW-03 | build, unit, module-graph, lint | STO-Q1 (unit part runs offline), STO-Q2 |
| WVW-04 | build, unit | Stories invariants (CAM E1 §2) |
| WVW-05 | agents test, turn-closure, FND-Q2 classification at the pin | none |
| WVW-06 | agents and models tests, `test:agent-turn` | Models durable specimen rerun (owner of AGF-06 proof) |
| WVW-07 | build, unit | WSP-Q1, FND-Q1, FND-Q2/WSP-Q2, FND-Q5 (in-process part), AUTHZ-Q1 |
| WVW-08 | build, unit | CAM-Q5, publication rollback |
| WVW-09 | the scripted joint suite | CAM-Q1, CAM-Q4, CAM-Q5, AUTHZ-Q3 on one disposable cluster |

- **Native suites run serially.** Migration `0001` asserts the cluster-global roles `game_migrate` and `game_runtime`, so parallel suites would collide on one cluster.
- **Held downstream owners:**
  - **Step 5:** FND native, the cross-worker part of FND-Q5, DEL-Q1, CAM-Q6.
  - **Step 6:** CAM-Q3.

## Planner decisions (for reviewer confirmation)

- **PD-1 ID family:** as above.
- **PD-2 Publication safety:** as above.
- **PD-3 Search projection in WVW-01's migration.** The body insert writes `document_search_body` in the same transaction (RET E2:36). Migration ownership therefore stays with one Change.
  - **Added bound:** PostgreSQL `tsvector` must be under 1 MB. A body whose projection fails (SQLSTATE `54000`) is refused as a typed recoverable `body-not-indexable`, with no partial state.
  - This is a new refusal inside the 8 MiB body cap. It is flagged as Medium for the LIB/RET owner.
- **PD-4 Agents context ceilings.** WVW-05 raises the numbers in `CONTEXT_CAPS` and keeps "lower only" semantics. This is a parameter change: agent-core says fixture limits are not architecture.
- **PD-5 Native PG fixtures.** Each package gets its own small `test/fixtures/postgres.ts`, following the existing per-package convention (`db`, `usage`), with one shared variable `DB_TEST_ADMIN_URL`.
  - A shared helper would need a new `@offscreen/db` export, and `module-graph.mjs:34` allows only `.` and `./migrate`.
  - That helper is raised as a simplification candidate, not adopted.
- **PD-6 WSP per-file limit = the 8 MiB LIB body cap.** The rationale and the column text both say so (WSP E2:44, :51). The aggregate candidate-area limit is the 8 MiB publication batch. "512 KiB per file" is treated as a stale value (contradiction C2).
- **PD-7** Several captured skill versions are mounted through Mastra's native `CompositeVersionedSkillSource`. This is a native mechanism inside STO-E2-D1, not an extension.
- **PD-8 Per-invocation workspace.** Mastra tools are created once, and each call passes a per-invocation `Workspace` in the tool context (Mastra resolves `context.workspace`).
  - The working provider receives `{effectKey, intentSha256}` for its receipt.
  - `intentSha256 = sha256(tool name + raw input)` (FND-E2-D1, amended agent-core).
- **PD-9 Read observations.** Read observations are an in-memory, per-turn list of `{scope, document_id, revision}` behind Mastra's `FileReadTracker` interface (FND-E2-D4 preferred form).
  - The provider records the **served** revision and ignores the later `stat`.
  - The `working_read` fallback is not built.
  - Carrying observations through durable step results across Activities belongs to step 5.
- **PD-10 Story Play schema split.** WVW-07 creates admission, attempt and working tables. WVW-08 creates publication, publication documents, at-hand and retained drafts. Each migration contains only the tables its Change uses.
- **PD-11 Spoiler preference.** The archive read takes `showSpoilers` as input. Persisting the reader preference belongs to the later API/web owner. No route is built here.
- **PD-12 Search tool placement.** Collections exports the `search_documents` and `document_history` functions, and Story Play binds them as local tools. This avoids a platform→`@offscreen/agents` edge. RET E2 placed "the two tool bindings" in Collections.
- **PD-13 Grep dialect.** The provider `grep` accepts a conservative JavaScript/PostgreSQL-common regex subset. Other patterns get Mastra `UnsupportedGrepPatternError` (recoverable). PostgreSQL only narrows candidates and JavaScript decides the matches (WVW-02). Proven by RET-Q1.
- **PD-14 Lock order in publication.** Story root → managed collection root (inside `commitManagedEdition`) → attempt → working set. The attempt is verified after the edition is applied, and any mismatch rolls back. This keeps CAM E1 §6 order without a new Collections lock export.
- **PD-15 Managed access classes (LIB E1 §5).** Not built. Spoiler protection uses CAM E2 §1b disclosure in Story Play. The classes are held, not dropped.

## Planner-blocked decisions

- **OD-1 (owner; blocks WVW-06 only).** Retiring the skills runtime breaks the accepted Models specimen tests.
  - **Evidence:** they use `load_skill_v1`/`read_skill_resource_v1` (`packages/ai/models/test/integration/agent-turn.test.ts:40–117,541`) and `skillTools` (`test/integration/durable/activities.ts:30,114–265`).
  - **Problem:** migrating them to Mastra `skill`/`skill_read` needs `@mastra/core` as a devDependency of `@offscreen/models`. The ratified pin list covers only `ai/agents`, `story-play`, `storyteller` and `document-collections`.
  - **Options:**
    - (a) approve that test-only devDependency;
    - (b) remove the skills scenarios from the Models specimen. This narrows accepted E1-A proof and is not recommended;
    - (c) keep the old runtime until step 5.
  - **Recommendation:** (a).
  - **Writer impact:** none. The writer uses Mastra skills through WVW-05 either way.

- **OD-2 (owner or design; blocks only the typed-settings part of WVW-04 configuration capture).** No technical contract exists for the eight creative controls or the per-domain canon-invention matrix.
  - **Evidence:** `docs/product/storyteller/profiles-and-settings.md:21–60` defines them, and `:120–135` states that capture is a known gap. `docs/technical/storyteller/` does not exist.
  - **What WVW-04 does:** it captures the profile pin, the references and the direction text. Typed settings are held, not invented.

Publication **can** be built and tested without a bypass under PD-2.

## FND §5a proportionality findings (recommendations only; nothing adopted)

| Candidate | Finding at the first consumer | Recommendation |
| --- | --- | --- |
| Turn core (`run-turn.ts`, `limits.ts`, `outcome.ts`) | The writer needs batch admission, the five outcome classes and the object terminal (agent-core.md:25). It uses neither the discovery path (`run-turn.ts:127–132`, `:199–216`) nor the skill-control path (`:48`, `:289–290`). | Keep for the writer. Ask the owner to approve removing the discovery and skill-control paths together with the discovery candidate. Compare against a plain consumer loop once step 5 exists. |
| `message-window.ts` | The writer starts each step from a fresh context. It does not use `selectWindow` (`:342`) or completed-turn windows. The default caps are about 1/50 of what the writer needs. | Keep. Raise the ceilings only (PD-4). Evaluate the `prepareStep` alternative at step 5, where durable continuation exists. |
| `assemble.ts` + `manifest.ts` + `bindings.ts` | The writer needs the manifest digests for durable rebuild later. `assemble.ts:104–106` assumes a Zod `inputSchema`, so Mastra bindings must take the `LocalToolBinding` shape. | Keep and fit Mastra bindings to the existing shape; this does not extend the mechanism. Put a plain typed definition object to the owner. |
| `discovery.ts` | The writer has a fixed set of 11 tools plus 3 skill tools. No Change adds groups. | Recommend deletion; the owner decides. Packets must not use or extend it. |

## Held scope (still required, not dropped)

- Paid publication, decision admission T0 and retry, terminal abandonment.
- Distributed recovery, Temporal per-step Activities, Worker activation.
- The `research` child tool (DEL, step 5).
- Real providers and creative quality (CAM-Q3).
- Production migration execution.
- Text Versioning deletion.
- LIB `copyCollection`, public visibility and retire/restore.
- STO portraits, the built-in profile and skill publisher, and built-in corpus craft content.
- LIB managed access classes (PD-15).
- Typed creative settings capture (OD-2).
- Stories invitations, recency, finish and archive.
- Lost-acknowledgement replay of a Mastra tool's own output text (C6).
- The persisted spoiler preference.

## Branches and worktrees

- **Target:** `implementation/domain-wave-v`, created from verified `main` that contains the ratified design (`5a11570e9` or later). It is created by the commissioned coordinator, not by this planner.
- **Per Change:** branch `change/wvw-NN-<slug>` in its own linked sibling worktree cut from the target head.
- **Guard:** `node scripts/repo-tools/change-branch-guard.mjs --change WVW-NN --target implementation/domain-wave-v --design domain-wave-v`.
- **Joins:** take the `change-lifecycle.mjs integrate` lock. Retire worktrees with `change-lifecycle.mjs retire`.
- **Exceptions:** the direct-`main` exception does not apply. Nothing joins `main` until owner acceptance.

## Contradictions and gaps (evidence)

| # | Finding | Evidence | Handling |
| --- | --- | --- | --- |
| C1 | "Seven relations" vs an eighth search table | Candidate:112, LIB E2:57 vs RET E2:36 | Eight tables in WVW-01 (PD-3). Low. |
| C2 | Per-file limit: 512 KiB vs the 8 MiB LIB cap | WSP E2:44 and :51 vs LIB E2:108 | PD-6. Medium. A 2.6 MB walkthrough document would fail at 512 KiB. |
| C3 | Agents caps are far below writer needs | `message-window.ts` `CONTEXT_CAPS`; `model-context.test.mjs:176–196`; observed Mastra descriptors total 11,734 bytes vs `local-tool.ts:68` 1,024 | PD-4. High for WVW-08 if not raised. |
| C4 | `tsvector` 1 MB vs the 8 MiB body cap | RET E1-EXPLORATION:75; LIB E2:108 | PD-3 refusal. Medium. |
| C5 | Publication order includes financial disposition, while step 4 must have no paid operation | CAM E2 §2 "Publication" row vs Candidate:114 | PD-2 |
| C6 | WSP-Q1 "lost acknowledgement resolved from the receipt" holds at the provider. A replayed Mastra `edit_file` cannot reproduce its original output text, because Mastra builds that text after `writeFile`. | Mastra `edit_file` (`workspace-*.js` `editFileTool`: read, replace, `writeFile`, then format output) | Provider-level proof in WVW-07. Tool-level replay is held for step 5. Medium. |
| C7 | FND-Q5 requires "Activity A … Activity B on another worker" | FND E2 Q5 row | Two separate in-process runtimes in WVW-07. The Temporal part is held for step 5. |
| C8 | The Candidate §6 local-tool list includes `research` | Candidate:126 | Held (DEL, step 5) |
| C9 | No production `generateStep` exists | `packages/ai/models/package.json` exports only `./package.json` | Consistent with provider-free scope. Owned by step 5. |
