# Writer | E2 provider-free epic (steps 1–4)

**Text storage (owner ratification 2026-12-06):** [STOR-INV-1](../document-collections/STORAGE-INVESTIGATION.md) is ratified: STOR-D1, STOR-D2, P-1 and synchronous erasure. [WVW-10](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-10-text-storage/ISSUE.md), the storage correction (with OD-W10-1), is DONE at source scope and joined on `implementation/domain-wave-v` at `10aaebc81` (2026-12-06, owner join authorization; migration 0005). That join releases the storage hold on WVW-07/08/09 body work. The owner commissioned that batch on 2026-12-06. WVW-07 is joined. WVW-08 is DONE at source scope. [WVW-09](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-07--wvw-09-joint-qualification/ISSUE.md) is DONE at source scope and joined (2026-12-07): joint native qualification 147/147, independent review ACCEPT. Group acceptance (G03/G04) is NOT RUN and is not waived. WVW-10's remaining joint obligations, transferred to [STOR-INV-1 §10](../document-collections/STORAGE-INVESTIGATION.md#10-decisions-and-remaining-evidence) and not passed: G03/STOR-Q1 and G04/STOR-Q4 (acceptance lead), STOR-Q2 (WVW-07/09) and STOR-Q5 (retained). Joined WVW-01..08, R01 and WVW-10 source, migrations 0000–0007, tests, branches and evidence are preserved. The archived WVW-02, WVW-04, WVW-07, WVW-08, WVW-09 and WVW-10 records are in this tree. Their implementation-branch joins remain `de2731304`, `566e8972b`, `669e533a6`, `56c5a11a4`, `2fb3d4ee5` and `10aaebc81`.

**Status (2026-12-07):** WVW-01, 02, 03, 04, 05, 06, R01, 07, 08, 09 and 10 are DONE at source scope (11/11 construction Changes). Their source is `implementation/domain-wave-v` `2fb3d4ee54c8cbe510e7a0c19863e8caff384977` (WVW-09 join), integrated to main by the nonfinal source checkpoints below. Join markers: WVW-04 `566e8972b`, WVW-02 `de2731304` (lint fix `c00aabe57`), WVW-10 `10aaebc81` (migration 0005), WVW-07 `669e533a6`, WVW-08 `56c5a11a4`, WVW-09 `2fb3d4ee5`. The 2026-12-05 main checkpoint (`b87da163c`) contained WVW-01, 03, 05, 06 and R01 only. The group stays open for acceptance. WVW-08 G01 passed: build, typecheck, Story Play unit 96/96, Collections unit 172/172, and the focused native seal regression 13/13. The native publication suite and the joint suite passed inside WVW-09: story-play integration 147/147 (serial, Node 24.19.0, disposable PostgreSQL 18.7), story-play unit 96/96, agents unit 125/125, independent correction review ACCEPT at `d26ae73e8`. The earlier 128 PASS / 17 FAIL candidate `5516cdda0` is superseded history. Two lint errors pre-exist in files this group does not touch. WVW-10 G03/STOR-Q1 and G04/STOR-Q4 remain NOT RUN with the acceptance lead. STOR-Q2 and STOR-Q5 remain open. Recorded construction facts: WVW-04 migration 0004 adds `UNIQUE(profile_id, id)` to `storyteller_profile_revision` and `createStoryInTransaction` is the single creation path; WVW-02 records that Mastra 1.82.0 `grep?()` cannot carry `incomplete`. `test:agent-durable` (Temporal) and group acceptance are NOT RUN. This checkpoint is source integration, not Design acceptance. It does not activate publication, admission, a Worker or a deployment.

## Source checkpoint (2026-12-06)

| Item              | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Main before       | `b91a59c63deb5f488d79c786fbfac16a5fbb47b1`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Source            | `implementation/domain-wave-v` `56c5a11a493253d9ca7e032528f8783afa67d10c`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Publication       | The commit that adds this section, fast-forwarded to `main`. No force.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Merged-tree check | Production paths (`packages/`, `apps/`, `tools/`, `pnpm-lock.yaml`, `eslint.config.mjs`, `scripts/`) are identical to the source. Main's commits since the merge base are documentation and policy only, with no path overlap. Migrations `0000`–`0007` are contiguous in `_journal.json` (idx 0–7). `@offscreen/story-play` exports `.` and `./db` only; `commitPublication`, `publishGenerated` and `admitInTransaction` have no importer outside the package's own tests. Apps do not depend on the package. The migration registry is the schema consumer. |
| Reused evidence   | WVW-08 G01, including Collections unit 172/172, Story Play unit 96/96 and the focused native seal 13/13, at this source. Not re-run, because the production tree is unchanged.                                                                                                                                                                                                                                                                                                                                                                                 |
| Not passed        | WVW-10 G03/STOR-Q1 and G04/STOR-Q4; group acceptance; operational activation.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

## Correction checkpoint (2026-12-07)

| Item                     | Value                                                                                                                                                                                                                                         |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Main before              | `367316e0159cd2614372a689cadfcaf1005885a0`                                                                                                                                                                                                    |
| Source                   | `implementation/domain-wave-v` `2fb3d4ee54c8cbe510e7a0c19863e8caff384977` (WVW-09 joined on `56c5a11a4`)                                                                                                                                      |
| Publication              | An ordinary merge into `main`. No force.                                                                                                                                                                                                      |
| Changed production paths | `packages/ai/agents/src/tools/workspace-tools.ts`, `packages/domain/story-play/src/{working/filesystem.ts,working/grep.ts,writer/compose.ts}`. No dependency, migration or export change. None of these changed on main since the merge base. |
| Reused evidence          | WVW-09 joint native 147/147, story-play unit 96/96 and agents unit 125/125 at `d26ae73e8`, independent review ACCEPT. Not re-run, except the proportionate checks recorded in the merge commit.                                               |
| Not passed               | WVW-10 G03/STOR-Q1 and G04/STOR-Q4 (acceptance lead); STOR-Q5 (retained); group acceptance; operational activation.                                                                                                                           |
| Downstream edge          | WVW-09 on main satisfies W6-11's WVW-09 prerequisite. W6-11's other prerequisites remain binding.                                                                                                                                             |

## HOR frozen baseline — WVW-R02 on main (2026-12-07)

| Item                                         | Value                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Main before                                  | `e0efb5880efc28fa12c3a0ea509eb739eea02e35`                                                                                                                                                                                                                                                                   |
| Source                                       | `change/wvw-r02-retrieval-correction` `44f98eecc` (selective merge; not `implementation/domain-wave-v` `a67158ac2` wholesale)                                                                                                                                                                                |
| Publication                                  | `main` `3876988b4a767c11478beff15d44ed5ff8e8a66a`. No force.                                                                                                                                                                                                                                                 |
| Resolution                                   | Kept Wave VI admission, execution, `runWriterTurn` hosting and WEB-SESSION command scope on conflict; took WVW-R02 retrieval settlement, grep/search consistency, codec saturation handling and focused proof.                                                                                               |
| Proportionate checks (integration custodian) | `@offscreen/story-play` typecheck PASS; unit 305/305; `@offscreen/document-collections` unit 186/186; `@offscreen/text-versioning` unit+qualification 13/13; `@offscreen/agents` unit 135/135. Native story-play integration suites NOT RUN on the merged revision. Full monorepo `turbo typecheck` NOT RUN. |
| Not passed                                   | WVW-R02 independent corrective acceptance; WVW-10 G03/G04; group acceptance; W6 native/browser qualification.                                                                                                                                                                                                |

**Owner authorization (2026-12-05, given directly by the owner):**

- **Decisions:** OD-1, OD-2, OD-3, OD-4, OD-5 (passage-level ranked search) and S-1 are approved as recorded at `da55e5406`, together with PD-2.
- **Commission:** WVW-01, WVW-03 and WVW-05 are commissioned for construction. Construction starts on integration target `implementation/domain-wave-v`, created from `main` at the commit that records this authorization.
- **Resources:** one isolated, disposable PostgreSQL 18 instance for the native qualification: creation, use and cleanup. Native suites run serially.
- **Excluded:** paid inference calls, production migrations, Worker activation and deployment. No source changed and nothing ran. Every proof below is NOT RUN. Where this file or a packet conflicts with [Review corrections R1 and R2](#review-corrections-r1-independent-audit-of-6bec7e47f-2026-12-05), R1 governs.

## Basis

| Item          | Value                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authority     | [E2 ratification candidate](../E2-BASELINE-CANDIDATE.md) §5 "Exact proposed first construction scope", §6, §10, §11 (owner-ratified 2026-12-05 at reviewed candidate `3904ba3c1`). Amendments A and B are applied in [agent-core](../../../../../../docs/technical/platform/agent-core.md) and [security-and-trust-boundaries](../../../../../../docs/technical/platform/security-and-trust-boundaries.md).                                                          |
| Design inputs | E2 consolidated files: [LIB](../document-collections/E2-CONSOLIDATED.md), [RET](../retrieval/E2-CONSOLIDATED.md), [WSP](../workspace/E2-CONSOLIDATED.md), [STO](../storyteller/E2-CONSOLIDATED.md), [CAM](../campaign/E2-CONSOLIDATED.md) (plus [CAM E1](../campaign/E1-STORIES-PLAY.md) §2–§6), [FND](../foundation-integration/E2-CONSOLIDATED.md)                                                                                                                 |
| Planning base | `main` `5a11570e9747c514f90d6a3970f2d1ecd24b2192` (tree clean). Local dirty paths of other checkouts: unobserved.                                                                                                                                                                                                                                                                                                                                                    |
| Mastra facts  | Verified against an installed `@mastra/core@1.82.0` in a disposable scratch install: `WorkspaceFilesystem`, `FileReadTracker`, `createWorkspaceTools` (per-tool `enabled`, `name`, `requireReadBeforeWrite`, `maxOutputTokens`), `createSkillTools`, `VersionedSkillSource`, `CompositeVersionedSkillSource`, `collectSkillForPublish`, abstract `BlobStore` and `InMemoryBlobStore` (`@mastra/core/storage`). The install closure is about 145 packages and 177 MB. |
| Route         | Material multi-task delegation, because the work adds new durable state across four new packages. Each Change has CHANGE, TASKS, SOURCE-MAP and PROOF. A formal readiness review and a commission are required before dispatch.                                                                                                                                                                                                                                      |

**ID family: `WVW-NN` (Wave V Writer).** This follows the AGF-NN group precedent. Per-design prefixes such as `LIB-E2-01` would collide with the design decision and proof IDs (`LIB-E2-D1`, `LIB-E2-Q1`), and four Changes each span two or more designs.

## Changes

| Change                                                                                                                                                                                          | Outcome                                                                                                                                                                                                                                                                                                     | Depends on                     | Step                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| [WVW-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-05--wvw-01-document-collections/CHANGE.md)     | `@offscreen/document-collections`: the relations plus the search projection, the migration, edits and editions, adoption validation, managed `prepare`/`commit`, and a read-only edition `WorkspaceFilesystem`                                                                                              | Mastra pin (custodian)         | **DONE at source scope**, joined `7a445dd22` (unit 35/35; native N01 17/17 on disposable PostgreSQL 18.7; migration 0003)      |
| [WVW-02](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-02-search-history/ISSUE.md)                    | `search_documents`, `document_history` and provider `grep()` over PostgreSQL, with the shared line extractor for overlays                                                                                                                                                                                   | WVW-01                         | 1                                                                                                                              |
| [WVW-03](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-05--wvw-03-storyteller/CHANGE.md)              | `@offscreen/storyteller`: profiles (revision CAS, history, restore, copy, members, archive), Mastra versioned skills on a PostgreSQL `BlobStore`, and the STO-D3 tooling reclassification                                                                                                                   | Mastra pin                     | **DONE at source scope**, joined `abe70cee8` (unit 18/0; native STO-Q1/Q2 12/12 on disposable PostgreSQL 18.7; migration 0002) |
| [WVW-04](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-04-stories/ISSUE.md)                           | `@offscreen/stories`: story with its managed collection, members, immutable configuration with profile and edition capture, and `requireCurrentParticipant`                                                                                                                                                 | WVW-01, WVW-03                 | 2                                                                                                                              |
| [WVW-05](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-05--wvw-05-agents-mastra-binding/CHANGE.md)    | Agents: Mastra tool and skill binding (`workspace-tools.ts`, `classifyMastraResult`), writer-sized context ceilings, and Mastra excluded from the turn closure                                                                                                                                              | Mastra pin                     | **DONE at source scope**, joined `48f71a174` (agents 121/0, models 120/0, agent-turn 48/0; Workflow bundle held for step 5)    |
| [WVW-R01](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-05--wvw-r01-read-authority/CHANGE.md)         | Read authority corrections to WVW-01/03 (review F01–F04) and WVW-05 hardening (review M1–M3, L4–L5)                                                                                                                                                                                                         | WVW-01, WVW-03, WVW-05         | **DONE**, joined `81a0f0723` (native 20/20 and 14/14)                                                                          |
| [WVW-06](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-05--wvw-06-agents-skills-retirement/CHANGE.md) | Retire the Agents skills runtime and the `LOAD_SKILL` turn rule; migrate the Models specimen tests (OD-1 approved); remove tool discovery (S-1); add the terminal submission tool kind (OD-3)                                                                                                               | WVW-05                         | **DONE at source scope**, joined `42b571985` (agents 120/0, models 120/0, agent-turn 46/0; agent-durable NOT RUN)              |
| [WVW-07](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-07-story-play-working/ISSUE.md)                | `@offscreen/story-play` admission and working custody: admission, attempt and command-receipt relations, the provider-free admission body, the story content store with erasure, working revisions and effect records, the overlay provider, local tools, the bounded `grep` tool, fence, read observations | WVW-02, WVW-04, WVW-05, WVW-10 | 3. **DONE at source scope, joined 2026-12-06**                                                                                 |
| [WVW-08](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-08-writer-publication/ISSUE.md)                | Purpose-specific writer composition and sealing; publication relations with the admission-to-publication composite FKs; the internal `commitPublication` body with its generated and prepared-opening predicates; retained drafts; immutable at-hand rows; archive and history reads                        | WVW-03, WVW-06, WVW-07, WVW-10 | 4. **DONE at source scope.** G01 PASS. Native publication proof NOT RUN, carried by WVW-09                                     |
| [WVW-09](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-07--wvw-09-joint-qualification/ISSUE.md)               | Joint provider-free qualification of the whole boundary: foundation, opening and three continuations over a scripted model, plus an authored prepared opening                                                                                                                                               | WVW-08                         | 4 (proof). **DONE at source scope, joined 2026-12-07**                                                                         |
| [WVW-10](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--wvw-10-text-storage/ISSUE.md)                      | Text storage correction (STOR-INV-1): Text Versioning renewed as the shared zstd codec; Collections content as collection-scoped delta chains with an indexed-text projection; on-demand historical search; one migration with backfill                                                                     | WVW-02, WVW-04 (joined)        | 3, before WVW-07. **DONE at source scope, joined 2026-12-06**                                                                  |
| [WVW-R02](wvw-r02-retrieval-correction/ISSUE.md)                                                                                                                                                | Retrieval correction: search consistency, authority, effect settlement and observation defects, A04 reconciliation and focused qualification                                                                                                                                                                | WVW-09, WVW-10                 | Corrective. **Source joined to `main` `3876988b4` (2026-12-07 HOR baseline); independent acceptance pending**                  |

```mermaid
graph LR
  PIN[Custodian: Mastra pin commit] --> W01[WVW-01 Collections]
  PIN --> W03[WVW-03 Storyteller]
  PIN --> W05[WVW-05 Agents binding]
  W01 --> W02[WVW-02 Search]
  W01 --> W04[WVW-04 Stories]
  W03 --> W04
  W05 --> W06[WVW-06 Skills, discovery, terminal tool]
  W02 --> W10[WVW-10 Text storage]
  W04 --> W10
  W10 --> W07[WVW-07 Working custody]
  W02 --> W07
  W04 --> W07
  W05 --> W07
  W03 --> W08[WVW-08 Writer + publication]
  W06 --> W08
  W07 --> W08
  W08 --> W09[WVW-09 Joint qualification]
```

**Safe parallel groups** (each Change in its own worktree):

- **G1:** WVW-01, WVW-03 and WVW-05. These are disjoint packages. Their only shared writes are the migration journal (WVW-01 and WVW-03, see below), plus `eslint.config.mjs` and `module-graph.mjs`, which only WVW-03 owns.
- **G2:** WVW-02 and WVW-04 (after WVW-01 passes its native gate N01), and WVW-06 (after WVW-05). Each waits for its own dependencies.
- **G3:** WVW-07. **G4:** WVW-08. **G5:** WVW-09. These run serially.

**Shared exclusive writers.** Each of these is serialized at join, not treated as a dependency:

- **`pnpm-lock.yaml` and dependency sections (staged, R1-13).**
  - **Before any dispatch,** the custodian commits only the `@mastra/core: 1.82.0` catalog pin and its `catalog:` reference in `ai/agents`.
  - **New packages:** On the Change branch, in the Change worktree, the worker creates the package's `package.json` (name, exports, scripts) together with its first source. The custodian adds the dependency block and the lockfile update on that same Change branch before the first build. Nothing is committed to the integration branch for a package before its Change joins.
  - **The migrations manifest** (`tools/db-migrations/package.json`) gains each database-owning package inside that Change's migration task, under the migration-stream serialization.
  - **OD-1:** the `@mastra/core` devDependency of `@offscreen/models` comes before WVW-06 T02.
  - A worker never edits a manifest dependency block.
- **Migration stream:** `packages/foundation/db/migrations/**`, `tools/db-migrations/src/registry/index.ts`, `tools/db-migrations/test/fixtures/schema-baseline.json`, `packages/foundation/db/test/unit/migration-journal.test.ts` and `tools/db-migrations/scripts/rolling-guards.test.mjs` (as in commit `f602aae0c`).
  - Six migrations land, in join order: WVW-01, WVW-03, WVW-04, WVW-10, WVW-07 and WVW-08.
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
packages/foundation/db/migrations 0000–0005   + 0006 (WVW-07), 0007 (WVW-08)
tools/db-migrations/src/registry/{auth,usage} + collections, storyteller, stories, story-play
```

There is no `packages/platform/workspace`, no `document-workbench`, no `retrieval` package and no Mastra wrapper package (WSP-E2-D4, DOM-E2-D2).

**Existing source:**

- **Retained:** `agents/src/{turn,context,composition}` (caps and turn-closure edits only), `local-tool.ts`, `models`, `usage`, `db`, `object-storage`, `text-versioning` (renewed by WVW-10 as the shared zstd codec; no deletion).
- **Replaced:** `agents/src/skills/*`, `control-tools.ts` and the `LOAD_SKILL` rule (`run-turn.ts:48`, `:289–290`), in WVW-06.
- **Changed:** `module-graph.mjs:94` (remove `@offscreen/storyteller` from `SQL_FREE_CLOSURE_ROOTS`), `eslint.config.mjs:439–474` (lift the Storyteller db ban) and `:90` (server-only specifiers).

## Provider-free and publication safety (PD-2)

- **Scripted model, tests only.** The model enters only through the Agents `generateStep` port, built by test fixtures as in `packages/ai/agents/test/fixtures/scripted-ports.mjs` (`createScriptedPorts`). No production module imports a scripted port, and Models has no production `generateStep` (`@offscreen/models` exports only `./package.json`).
- **Admission and publication bodies.** WVW-07 builds the provider-free admission body `admitInTransaction` (no quote, no Usage step). WVW-08 builds the private body `commitPublication(tx, …)` in the [shared §3.2 order](../../2026-12-10--first-playable/CONVERGENCE.md#32-commitpublication-order), with two predicates, `publishGenerated` and `publishPreparedOpening`.
  - They live under `src/admission/` and `src/publication/` and are **not** reachable through `package.json` `exports`.
  - No exported admission or publish operation, finance-first T0, HTTP route or Activity is built. Everything is inactive and fixture-only.
  - There is no clearance parameter, flag or injectable port.
- **Step 5 adds the public generated entry:** the DUR clearance read in the same transaction, followed by `publishGenerated`, plus the finance steps around `admitInTransaction`, after the Usage seam and CAM-Q6 are accepted. The prepared-opening entry is activated by the launch route once SCP release verification exists.
- **Test rows.** Tests create admissions through `admitInTransaction` and publish through the internal bodies, by relative import inside the package's own tests. Raw inserts appear only in deliberate constraint-violation cases.
- **Evidence.** WVW-09 includes a negative export check: `exports` resolution cannot reach `commitPublication`, and a repo grep finds no non-test importer.
- **Open for review.** This position is consequential. An independent reviewer and the owner should confirm it. If it is rejected, publication cannot be tested without a held seam, so WVW-08 T05 and WVW-09 would stop. Nothing would be designed around it.

## Commission (WVW-07/08/09, 2026-12-06)

**COMMISSIONED by the owner on 2026-12-06**, as one dependency-ordered batch on `implementation/domain-wave-v`, from packets `4cd7d4820`. The commission comes from the owner's direct approval of the [commission briefing](https://claude.ai/artifact/RyHQQoAYR7rA2yq5j3vYLs).

- **Authorized:**
  - merging these planning documents into main, and main into the target;
  - one isolated disposable PostgreSQL 18 instance and a local Temporal dev server, for provider-free tests;
  - guarded joins into the target after review.
- **Excluded:** paid calls, live provider keys, production migrations, deployment, shared Worker or namespace activation, integration of implementation source into main, and funded activation.
- **Execution:** later tasks are released as their recorded predecessors join, with no repeated routine approvals.
- **Readiness:** a focused independent review of main `6f93fcd1c` against `implementation/domain-wave-v` `10aaebc81` found five blocking findings and five Mediums. Those findings are applied in the packets. The packets are READY (dependency-gated) subject to the focused confirmation of those corrections.
- **Execution order for one commission:**
  - WVW-07: T01 → T02 → T03 → {T04, T05} → T06;
  - WVW-08: T05a (needs only WVW-10) and T01 → {T02, T04b, T06a migration} → T03 → T04 → T05; T06b native suite authored alongside and run at group acceptance;
  - WVW-09: T01 → T02.
- **Collisions** (serialized by the Change order):
  - `document-collections/src/index.ts`: WVW-07 T05, then WVW-08 T05a;
  - `src/admission/admit.ts`: WVW-07 T02, then WVW-08 T04b;
  - `src/working/{filesystem,move}.ts`: WVW-07 T03, then WVW-08 T03;
  - Stories `src/{stories/locks.ts,participant.ts,index.ts}`: WVW-07 T02 only;
  - the migration stream is regenerated last in each Change after merging the target (WVW-07 0006, WVW-08 0007).
- **First dispatch:** WVW-07 T01, on `change/wvw-07-story-play-working` cut from the target after main (which carries the current packets) is merged into it.

## Wave VI shared contracts

WVW-07/08/09 implement the provider-free part of the [first-playable shared contracts](../../2026-12-10--first-playable/CONVERGENCE.md) (§1 lifecycle and admission, §2.1 command receipts, §2.2 the provider-free T0 order, §3 publication and historical checkpoints, §3.3 content custody and erasure, §4.1 records). Where those contracts and an older R1–R3 text below differ, the shared contracts govern and the packets follow them. Finance, quotes, Temporal, `story_play_step` generation evidence and activation stay with step 5 and the Wave VI construction owners. Physical text storage follows the owner-ratified [STOR-INV-1](../document-collections/STORAGE-INVESTIGATION.md#71-shape-and-rules): WVW-10 provides the shared codec and Collections storage, and WVW-07 applies the same rules to the story scope (content scope lock, chain policy, erasure with dependent re-encoding, I-1).

## Codec saturation and publication

`CodecBusyError` is transient: not missing content, corruption, a refusal or a financial outcome. Writer tools return recoverable `busy`; a write not proven to be without effect stays `unknown`. Publication lets the error through unconverted and the caller must let it roll the whole transaction back: the attempt stays `sealed`, no publication or edition survives, and the same prepared values stay valid. Retry belongs to the durable caller (Wave VI). The package contract is in the [Story Play README](../../../../../../packages/domain/story-play/README.md#codec-saturation).

## Grep safety (RET/WSP/FND)

**Problem.** `extractLines` runs a synchronous `RegExp.exec`. The 64 MiB scan bound, statement timeouts and dialect refusal do not interrupt it, so a polynomial pattern over an 8 MiB body can block the process. Mastra 1.82.0's built-in grep tool also runs its own walk on the event loop (60 s budget, checked only between files) when a provider `grep` throws or when the target is a single file. Its `FilesystemGrepResult[]` result has no channel for reporting an incomplete scan.

**Decision: worker-thread isolation plus one Story Play `grep` local tool.**

- **Tool surface.**
  - Every writer workspace sets `mastra_workspace_grep: {enabled: false}`.
  - Story Play binds one `grep` tool with `bindLocalTool` (WVW-07 T05, used across all mounts in WVW-08 T02):
    - Input, as a strict object: `{pattern, path?, caseSensitive?, contextLines? (0..5), maxResults? (≤1,000)}`.
    - Output: `{matches: [{path, line, column, text}], incomplete: null | 'deadline' | 'aborted' | 'resource' | 'scan-limit' | 'result-limit'}`.
  - A refused pattern is recoverable.
  - This keeps the strict schema, the effect-fact sink and the effect row. The model sees an incomplete scan as structured data, and there is no host walk.
- **Execution.**
  - New code in `@offscreen/document-collections`: `search/bounded-match.ts` with `match-worker.ts`. It starts one `node:worker_threads` Worker per grep operation.
    - No pool. Spawn cost measured at 18–23 ms.
    - `resourceLimits`: old generation 64 MB, young generation 16 MB, stack 4 MB.
    - Bodies are sent as strings by structured clone. A UTF-8 transfer would turn lone surrogates into U+FFFD and change JavaScript regex semantics.
    - Matches stream back per body, so the matches already collected survive termination.
    - A per-process semaphore admits at most 2 concurrent grep workers. Waiting counts against the deadline.
  - **One aggregate operation deadline,** `GREP_DEADLINE_MS = 5,000`. It covers semaphore waiting, SQL candidate pages, decoding of working-file chains and of non-indexed historical editions (STOR-INV-1 P-1), the overlay and matching. Collections' `scan-bytes` and `statement-timeout` map to the tool's `scan-limit` and `deadline`. Each page query runs under `SET LOCAL statement_timeout` equal to the remaining deadline, and abort cancels the in-flight query. The deadline and the tool's `AbortSignal` both call `worker.terminate()`. The read runs in one `REPEATABLE READ` snapshot with no row locks (WVW-10 `grepEdition` asserts the isolation level), so nothing is locked while waiting or matching; authority is re-checked with locks in the effect transaction before any result returns (WVW-07 read fence).
  - **Packaging.** The worker is loaded with `new Worker(path.join(__dirname, 'match-worker.js'))` from the compiled module (`@offscreen/document-collections` is CommonJS under `NodeNext`, so `import.meta.url` is unavailable); a build-then-load smoke test proves the emitted file. The executor is generic Collections code carried by WVW-07 T05 and reviewed by the Collections owner at join.
  - **Failures.** `ERR_WORKER_OUT_OF_MEMORY` and a stack `RangeError` map to `resource`.
  - **Integration.** `grepEdition` and the overlay take `{deadline, signal}`. The SQL page loop checks the deadline between pages.
- **Rejected:**
  - **The `hooks.beforeToolCall` short-circuit.** It runs inside `Tool.execute`, bypasses that layer's input and output validation and inner wrappers, and returns only a string.
  - **Accepting the fallback.**
  - **RE2 or a second search implementation.** It would change the accepted JavaScript semantics.
  - **A secondary host search, a hook framework, or a fork.**
- **Evidence (scratch, Node v24.19.0, no network; 2026-12-06).** `/tmp/claude-1000/s/234826955602/scratchpad/grep-exp/`.

  | Case                                                                                                         | Result                                                                                                 |
  | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
  | `a*a*a*a*b` on 50,000 characters, and `(a+)+$`                                                               | Terminated at deadline +1–3 ms (200 ms and 1,000 ms deadlines). The main-thread tick gap stayed ≤11 ms |
  | Abort                                                                                                        | Returned at +1 ms                                                                                      |
  | 35-pattern semantics corpus (`u`/`v`/`i`/`m`/`s`, lookbehind, named groups, backreferences, surrogate pairs) | Identical to the main thread                                                                           |
  | 5,000 × 2 KiB bodies                                                                                         | 29 ms with a fresh worker                                                                              |
  | One 8 MiB body                                                                                               | 124 ms                                                                                                 |
  | Memory blow-up                                                                                               | `ERR_WORKER_OUT_OF_MEMORY` in about 250 ms, with the main process unaffected                           |

  The Mastra facts are cited in the WVW-07 and WVW-08 SOURCE-MAPs. The earlier Node 22 specimen has no located receipt. The construction coordinator has none, so it is not relied on.

- **Proof (WVW-07 PROOF "Grep bounds", WVW-09).** On the pinned runtime:
  - catastrophic patterns are terminated within the deadline plus 100 ms, and the event loop stays responsive;
  - the semantics corpus, including a lone surrogate, matches the main thread;
  - abort works;
  - memory exhaustion maps to `resource`;
  - a deadline across many SQL pages is honoured;
  - the manifest has no `mastra_workspace_grep`.

## Proof

| Change | Gate before join (source scope)                                                                                                                                               | Native PostgreSQL (NOT RUN, named owner)                                                                                                                   |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WVW-01 | build, typecheck, unit, registry identity, `check:history`; **native N01 (LIB-Q1–Q3, chunk storage) before join**                                                             | N01 is the early release gate: acceptance lead on an authorized disposable cluster                                                                         |
| WVW-02 | build, unit (line and UTF-16 column extractor vs Mastra local grep); native RET-Q1 and RET-Q3 with thresholds before join                                                     | RET-Q2                                                                                                                                                     |
| WVW-03 | build, unit, module-graph, lint                                                                                                                                               | STO-Q1 (unit part runs offline), STO-Q2                                                                                                                    |
| WVW-04 | build, unit                                                                                                                                                                   | Stories invariants (CAM E1 §2)                                                                                                                             |
| WVW-05 | agents test, turn-closure, FND-Q2 classification at the pin                                                                                                                   | none                                                                                                                                                       |
| WVW-06 | agents and models tests, `test:agent-turn`                                                                                                                                    | Models durable specimen rerun (owner of AGF-06 proof)                                                                                                      |
| WVW-07 | build, unit                                                                                                                                                                   | admission and replay, WSP-Q1, working revisions and content, effect records, FND-Q1, FND-Q2/WSP-Q2, FND-Q5 (in-process part), AUTHZ-Q1, grep bounds        |
| WVW-08 | G01 PASS: build, typecheck, unit 96/96, collections unit 172/172, focused native seal 13/13, no new module-graph violation, private publication bodies unreachable            | PASSED in WVW-09 (147/147): relation integrity, CAM-Q5, publication atomicity, storage, prepared opening, archive and drafts, revocation serialization     |
| WVW-09 | Joint native PASS at `d26ae73e8`: story-play integration 147/147, unit 96/96, agents unit 125/125; independent review ACCEPT. Two pre-existing lint errors in untouched files | WVW-08's native publication suite is carried and passed here (147/147). WVW-10 G03/STOR-Q1 and G04/STOR-Q4 remain NOT RUN (acceptance lead). No activation |

- **Native suites run serially.** Migration `0001` asserts the cluster-global roles `game_migrate` and `game_runtime`, so parallel suites would collide on one cluster.
- **WVW-09 history (superseded).** Candidate `5516cdda017a119273a91fe7703f851b40e4a64b` recorded 128 PASS and 17 FAIL on disposable PostgreSQL. It was corrected and passed at `d26ae73e8` (147/147); see the archived WVW-09 PROOF. G03/STOR-Q1 and G04/STOR-Q4 remain NOT RUN.
- **Held downstream owners:**
  - **Step 5:** FND native, the cross-worker part of FND-Q5, DEL-Q1, CAM-Q6.
  - **Step 6:** CAM-Q3.

## Review corrections R1 (independent audit of `6bec7e47f`, 2026-12-05)

An independent design and construction audit of this group raised findings H01–H13. Each finding was checked against the packets and the actual source; all are confirmed. H02 is Medium (the design and proof were already right; only the task text was wrong). This section is the single owner of the corrected contracts. The packets point here.

| ID    | Finding                                                                                                                                                                    | Correction                                                    | Changes        |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | -------------- |
| R1-1  | H01: deletions could not be selected, and selection by path could pick a replacement document                                                                              | Change selection (below)                                      | 07, 08, 09     |
| R1-2  | H02: the CAS token rule in WVW-07 T03 lost the discarded-row revision                                                                                                      | CAS token (below)                                             | 07             |
| R1-3  | H03: working-scope observations would enter durable at-hand state                                                                                                          | At-hand conversion (below)                                    | 08, 09         |
| R1-4  | H04: `runTurn` returns on the terminal object (`run-turn.ts:177–189`), so a sealing refusal cannot be corrected inside the turn                                            | **OD-3** (owner)                                              | 08, 09         |
| R1-5  | H05: WVW-09 refused a reader without play rights, contradicting AUTHZ (read access suffices)                                                                               | Archive uses `can_read` only                                  | 08, 09         |
| R1-6  | H06: the Mastra binding bypassed the `bindLocalTool` effect-fact sink (`local-tool.ts:192–252`)                                                                            | Effect facts (below)                                          | 05, 07         |
| R1-7  | H07: whole-body PostgreSQL regex narrowing can miss line-anchored matches; no merge order                                                                                  | Search contract (below)                                       | 02, 07         |
| R1-8  | H08: the PD-3 `body-not-indexable` refusal coupled storage to the search index                                                                                             | PD-3 refusal **withdrawn**; **OD-4** (owner) for the fallback | 01, 02         |
| R1-9  | H09: no persisted link from a profile revision to its skills; no adoption identity or mount alias                                                                          | Persistent identities (below)                                 | 03, 04, 08     |
| R1-10 | H10: later read cutoffs and receipt-replay order were not stated                                                                                                           | Read authority (below)                                        | 01, 02, 07, 08 |
| R1-11 | H11: raising `CONTEXT_CAPS` does not cover the descriptor budget, tool output or turn limits                                                                               | Writer admission policy (below)                               | 05, 08         |
| R1-12 | H12: earlier passages were editable, and sealing did not freeze an exact digest                                                                                            | Sealing and passage protection (below)                        | 07, 08, 09     |
| R1-13 | H13: one pre-dispatch dependency commit cannot reference packages that do not yet exist; the migrations manifest was not staged; Stories had no reason to depend on Mastra | Staged manifests (below)                                      | all            |

**R1-1 Change selection.**

- **Proposal entries:**
  - `{path}` selects the live candidate document at `path` (created, edited, or the target of a move);
  - `{removed: basePath}` selects the removal of the base document whose base-edition path is `basePath`. Base paths are unique within one edition, so this is unambiguous.
- **Resolution.** `captureSelected(tx, setId, selection)` resolves each entry against the change list (`effective_documents` compared with the base edition), never against the live view alone. Each entry yields `{document_id, kind (added | modified | moved | removed), base_version_id, path | null, body_sha256 | null, revision}`.
- **Reused paths.** If a removed base path is reused by a new document, `{path: P}` selects the new document and `{removed: P}` the removal, and both may be selected. A moved base document selected at its new path carries the rename and keeps its `document_id`.
- **Recoverable refusals:**
  - a path with no change;
  - a scratch path;
  - the same `document_id` selected twice;
  - `removed` naming a document that is not removed.

**R1-2 CAS token.** A path's token is the revision of that document's working row in any state (`live`, `removed` or `discarded`). It is 0 only when the set has no row for the document. Proof: read a base document, edit it, discard the edit, then write with the original token 0. The write is refused.

**R1-3 At-hand conversion.** Inside the publication transaction, after the edition commit:

- **`working:scratch`:** dropped.
- **`working:candidate`:**
  - becomes `managed` if the `document_id` is a member of the new committed edition;
  - otherwise dropped (an unselected new document or a selected removal).
- **`adoption:<id>`:** kept only if `<id>` belongs to the configuration captured for this attempt.
- **Changed supporting documents:** `managed`.
- **Removed documents:** dropped.

Only a `read_file` body is a read. Search and grep hits are discoveries and never enter at hand, and neither do a mutation tool's preparation reads.

The result is written as the new publication's immutable `story_publication_at_hand` rows (at most 20). Earlier publications' rows are never changed. Proof: a scratch read and an unselected new document never appear; an adopted read keeps its exact adoption scope.

**R1-6 Effect facts (corrected in R2; the R1 text routed Mastra schemas through `bindLocalTool`, whose strict-object check at `local-tool.ts:140–143`, run at bind time, would refuse them).**

- **One shared function, not a new layer.** Extract the post-validation half of `bindLocalTool` (`local-tool.ts:192–252`) into one exported function in the same file, `settleInvocation({isWrite, signal, effectKey, run, project})`. It owns, unchanged:
  - the fact sink, where an applied fact is never overwritten and uncertainty is never downgraded;
  - the known-effect rule;
  - cancellation, both before and after the effect;
  - refusal mapping;
  - projection failure.

  `bindLocalTool` keeps its strict-schema validation and calls it; its behaviour and existing tests are unchanged.

- **Mastra bindings** validate as amendment A states:
  - refuse unknown keys against the raw input;
  - run Mastra's own schema, so native defaults apply;
  - record `{raw input, effective input, rawInputSha256, toolVersion}`;
  - then call `settleInvocation` with `run = (observe) => tool.execute(effective, {workspace: resolveWorkspace({effectKey, intentSha256, observe}), abortSignal})`.

  They never pass through the strict-object check.

- **Effect identity is code-owned:** `effectKey` comes from Agents, never from the provider's `toolCallId`.
- **Owner facts.** Providers report `known-applied` (with the receipt id) right after commit, and `known-no-effect` for every refusal decided before a write. A Mastra error class becomes a recoverable refusal only after `known-no-effect`.
- **Effect rows.** One row per invoked call. A mutation's receipt and row commit with the mutation. A call known to have applied nothing records a receiptless outcome and is answered as a refusal; lost authority before that record makes it `denied`. An unknown outcome and a denied call record none. A mutation tool's provider reads are preparation and record nothing.
- **Proof, through the real Agents invoker:**
  - cancellation before and after commit;
  - a throw after commit;
  - output over the limit after commit;
  - a defaulted Mastra field recorded as effective input;
  - an unknown raw key refused.

  The existing `bindLocalTool` suite must pass unchanged.

**R1-7 Search contract.**

- **Candidate narrowing:**
  - uses newline-sensitive matching (the embedded `(?n)` option), so `^`, `$`, `.` and negated brackets act per line, as in the JavaScript extractor;
  - must always be a superset;
  - a pattern that cannot be narrowed safely falls back to required-literal trigrams, or to no narrowing.
- **Bounds.** Page and timeout bounds still apply. Reaching a bound returns an explicit `incomplete`.
- **One order:**
  - `grep` results: path (`COLLATE "C"`), then line;
  - `search_documents`: rank descending, then path (`C`), then `document_id`.
- **Working rows** are ranked with WVW-02 `rankWorkingBodies`: the same per-chunk expression, computed on the fly, so no whole-body vector is ever built. The set quotas bound the cost.
- **Merging.** Base and working results merge before `limit`; truncation is `incomplete`.
- **Proof:** across both views, including a rename, a removal, a discard, and `^`/`$` matches on lines other than the first.

**R1-9 Persistent identities.**

- **Skills.** Storyteller adds `storyteller_profile_revision_skill(profile_revision_id, skill_version_id)`, PK of both. It holds at most 8 rows per revision, is written in the revision's transaction, and is immutable.
  - A mission's skills are exactly those of the captured profile revision, and `skillSourceFor` takes those ids.
  - Built-in craft skills stay held with the publisher.
- **Adoption.**
  - The adoption identity is the frozen pair `<collection_id>@<edition>`; the at-hand scope is `adoption:<collection_id>@<edition>`.
  - `story_configuration_reference` gains `alias`: a server-derived, path-safe slug, `UNIQUE(story_id, configuration_revision, alias)`.
  - The mount is `/reference/<alias>`.
  - Adopting a newer edition is a new identity, as CAM-E2-D5 requires.
  - No new table.

**R1-10 Read authority and replay (serialization contract corrected in R2).**

- **Authoritative rows:**
  - the `story_member` row: membership, `can_read` and `can_play`;
  - the `story_play_attempt` row: status and `executor_ref`.

  Revocation (Stories) updates or deletes the member row under its existing order, story root then member row `FOR UPDATE`. Replacing an attempt (Story Play) updates the attempt row `FOR UPDATE`.

- **Reads.** Every model-facing read and every archive read runs in a transaction that **first** takes `FOR SHARE` on the member row (the archive needs `can_read`; working, scratch, drafts and `/reference` need `can_play`). For Play mounts it then takes `FOR SHARE` on the attempt row (`running`, exact `executor_ref`). Only then does it read the data, with each statement under the remaining operation deadline. Grep and ranked search instead take every page, authority checks included, from one lock-free `REPEATABLE READ` snapshot and hold no lock while matching. Before any result returns, one settlement transaction (shared content scope lock, member `FOR SHARE`, attempt `FOR NO KEY UPDATE` for the ordinal) stores the exact result and its effect row; a fence failure there returns `denied` and writes nothing. A successful row of a read call is final ([WVW-R02 behavior](wvw-r02-retrieval-correction/ISSUE.md#current-retrieval-behavior)).
- **Lock order** is the existing one, member then attempt, never reversed. Reads take no story-root, collection-root or grant lock. Write fences take the attempt `FOR NO KEY UPDATE`.
- **What this guarantees:**
  - A revocation that commits first is seen by every later read, because a locking read sees the latest committed row.
  - A read that holds the share lock first completes, and the revocation waits for it to commit.
- **The disclosure cutoff is the revocation's commit.** Bytes returned by a read that committed before it count as already disclosed; they cannot be recalled, and nothing claims otherwise.
- **`/reference`:** the captured alias must be in the attempt's configuration. There is no upstream grant check, because adoption is frozen.
- **Writes** keep fence → set lock → receipt lookup → CAS. A fenced caller never sees receipt contents. A same-intent replay returns the stored result, even when its CAS token is now stale.
- **Proof** (native, two connections):
  - a read holding the share lock blocks a revocation until it commits;
  - a revocation committed first makes the next read `denied` with no content;
  - a removed participant's replay is denied;
  - an archive reader losing `can_read` follows the same order.

**R1-11 Writer admission policy (adjusted in R2 for S-1).**

- **One policy.** Story Play owns one code-owned `WRITER_POLICY`:
  - turn limits: steps, tool attempts, output tokens and the submission reserve (OD-3);
  - per-binding `maxOutputBytes` (for example 64 KiB for `read_file`);
  - context caps, passed through `resolveCaps` (lower only, beneath the raised PD-4 ceilings).
- **Descriptors.** With S-1 approved, the discovery descriptor ceiling (`DISCOVERY_LIMITS.maxDescriptorBytes`) goes away with discovery. It is neither raised nor reused. Instead, the real descriptor bytes count against the writer's context admission in `WRITER_POLICY`.
- **WVW-05 T04** reports the measured real Mastra file and skill descriptors.
- **WVW-08 T02** asserts that the **real** writer manifest is admitted: all Mastra tools, `move_file`, `list_changes`, `discard_change`, `search_documents`, `document_history` and `submit_proposal`, with their actual schemas.
- **Proof** (WVW-08 T06), admitted:
  - the maximum supported prompt (profile 8 KiB, maximum direction, 20 at-hand entries, skills catalog, workspace instructions);
  - a 64 KiB read, a large edit, and accumulated results up to the step cap, plus the submission reserve.

  One over-limit case is refused with its exact code.

**R1-12 Sealing and passage protection.**

- **Seal.** One transaction:
  1. fence;
  2. `working_set FOR UPDATE`;
  3. `captureSelected` (R1-1) and the passage;
  4. validate;
  5. store the captured rows and `sealed_digest = sha256(canonical JSON of {story_id, attempt_id, purpose, base_edition, selection rows, passage, offeredIntentions, privateRetain, releaseDrafts})`; an initialization has no passage or intentions;
  6. attempt `sealed`.
- **Published passages.** A document that is the passage of an earlier publication (`story_publication_document.role = 'passage'`) is immutable:
  - the working provider refuses to write, move or delete it (recoverable `published-passage`, known-no-effect). **Built in WVW-08 (R3-06),** which creates `story_publication_document`;
  - sealing refuses it again.
- **Publication** reads only the sealed rows and never re-resolves paths. `prepared` must carry the same digest, story and attempt.
- **Negative tests:**
  - modifying an earlier passage;
  - a duplicate selection;
  - a prepared result from another story;
  - a stale base after a competing publication: rollback, nothing written;
  - a lost acknowledgement: replay returns the existing publication.

**R1-13 Staged manifests.**

- **Pre-dispatch custodian commit.** It now contains only the `@mastra/core` catalog pin and its `catalog:` reference in `ai/agents`.
- **New packages.** On the Change branch, in the Change worktree, the worker creates the package's `package.json` (name, exports, scripts) together with its first source. The custodian adds the dependency block and the lockfile update on that same Change branch before the first build. Nothing is committed to the integration branch for a package before its Change joins. (corrected after the R3 review)
- **Migrations manifest.** `tools/db-migrations/package.json` gains `@offscreen/<package>` together with that package's registry re-export and migration. That happens inside the database-owning Change and under the migration-stream serialization, in the order 01, 03, 04, 10, 07, 08.
- **Stories** has **no** `@mastra/core` dependency.
- **PD-2 export check, widened (WVW-09):**
  - no `src/index.ts` re-export of `publication/` or `admission/`;
  - no non-test importer of them;
  - no non-test caller of `commitManagedEdition` outside `story-play/src/publication/`.

### Owner decisions (R2; directly authorized by the owner on 2026-12-05, with OD-5 added)

| Decision | Outcome                                                                                                                                                                                                                                                                                                                                                                                  | Where it lands                               |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **OD-1** | **Approved:** `@mastra/core` as a **test-only** devDependency of `@offscreen/models`                                                                                                                                                                                                                                                                                                     | WVW-06                                       |
| **OD-2** | **Approved for the scripted construction stage only.** Typed creative settings must have a technical contract and be captured before real-provider play.                                                                                                                                                                                                                                 | WVW-04 (held part)                           |
| **OD-3** | **Approved, refined.** `submit_proposal` is a terminal submission tool (contract below).                                                                                                                                                                                                                                                                                                 | WVW-06 (Agents turn), WVW-08 (tool and seal) |
| **OD-4** | **Approved as an investigation direction.** The 8 MiB storage ceiling is independent of indexability. Unmatched documents are never returned. **Resolved in R3 to chunked PostgreSQL FTS:** direct matching would have needed an Offscreen re-implementation of `websearch_to_tsquery` (AND, `OR`, phrase, negation), which is the approved condition for using the chunked alternative. | WVW-01, WVW-02                               |
| **S-1**  | **Approved:** remove Agents dynamic tool discovery                                                                                                                                                                                                                                                                                                                                       | WVW-06                                       |
| **PD-2** | **Approved,** with the R1-13 safeguards and all financial safeguards preserved                                                                                                                                                                                                                                                                                                           | WVW-08, WVW-09                               |

**OD-3 terminal submission contract.**

- **Definition.** A turn definition may select `terminal: {tool: 'submit_proposal'}` in addition to `text | object`. It is the conventional AI SDK pattern: the reference is `stopWhen: hasToolCall(name)`. The difference is that the turn stops on **successful submission**, not on the call itself.
- **Singleton.** `submit_proposal` must be the only call in its batch. A mixed batch is refused as a whole, before any effect: every call gets a recoverable `submission-not-alone`, the step counts, and the turn continues.
- **Outcomes:**
  - **`ok`** (sealed, known-applied, with its receipt): the turn finishes at once, with the sealed reference. There is no further generation, no further tool call and no second proposal; working writes are already fenced by the sealed attempt.
  - **`recoverable`** (known-no-effect, for example a scratch path, draft capacity, a published passage or an invalid field): the refusal returns to the model, which corrects the proposal in the same context and budget.
  - **`unknown`**: the turn stops with its `recoveryRef`, and the attempt is held for exact recovery from the seal receipt. Nothing is regenerated.
  - **`denied` / `failed`**: the existing classes apply.
- **Final step.** The existing final-only step (`run-turn.ts:123–126`, which exposes no tools) is reconciled as follows. Under a tool terminal, the final-only step exposes **only** `submit_proposal`. `finalOutputTokens` reserves the submission input size, so the writer is never forbidden from using the tool it needs to finish. A recoverable refusal in the final-only step may be corrected only within the remaining reserve; when the reserve is exhausted, the turn ends with the existing `step-limit` outcome and a known no-effect for the submission. A text-only answer under a tool terminal consumes the final step, exactly as a text answer does today under an object terminal.
- **Where it is built.** The Agents part, the terminal kind with its final-step and singleton rules, lands in WVW-06, together with S-1. Both edit `run-turn.ts`, so one Change owns those edits. The tool and the seal land in WVW-08.
- **Canonical record.** The [agent-core](../../../../../../docs/technical/platform/agent-core.md) "Terminal output" clause is amended. CAM E2's terminal row is updated.

**OD-4 search contract (chunked, R3).**

- **Storage.** WVW-01 stores every body up to 8 MiB.
- **Chunk rows.** For each body it writes `document_search_chunk(body_sha256, chunk_ordinal, start_cp, end_cp, tsv NOT NULL)` rows from the pure `chunkBounds` (at most 4,096 code points, ending at natural text boundaries), within PostgreSQL's `tsvector` limits (16,383 maximum position, 256 positions per lexeme, 1 MB), and qualified natively in N01. This replaces `document_search_body`, so the table count is unchanged.
- **Query semantics** are PostgreSQL's own `websearch_to_tsquery`, evaluated per chunk:
  - a document matches when one of its chunks matches;
  - its score is the best chunk's `ts_rank`;
  - working text is ranked the same way (`rankWorkingBodies`).
- **Passage-level semantics (OD-5, owner approval pending).** For bodies larger than one chunk, AND requires all terms in one chunk, negation is evaluated per chunk, and phrases do not cross chunk boundaries. `OR`, single terms and `grep` are unaffected. The reviewer considers this a reasonable trade-off for the writer's research. It is a semantic difference from document-level search, so it needs your approval. Until then, WVW-02 is not dispatched; WVW-01 can be, because chunk storage is the same either way.
- **Acceptance.** RET-Q1 and RET-Q3, with provisional reviewer-endorsed targets: ranked search p95 ≤ 300 ms and `grep` p95 ≤ 1 s over 5,000 documents. Corpus size, hardware, cache state and query distribution are recorded. These are not production guarantees.
- No embeddings, service or background job.

**S-1 removal (WVW-06).**

- **Delete:** `composition/discovery.ts`, `SELECT_TOOL_GROUP`/`select_tool_group_v1`, discovery state and staging in `run-turn.ts` (`:127–132`, `:199–216`), the manifest `groups`/`selector` fields and the obsolete tests.
- **The definition exposes its authorized tool set directly.**
- **Preserved:** tool authorization, batch admission, schema validation and exact effect handling.
- **Reintroduction** waits for an actual consumer.

### R3 construction corrections (re-review of `e17001ae3`, 2026-12-05)

The R2 re-review found that several corrections had reached this README but not the task cards, plus eight concrete defects. R3 corrects the **task cards, allowed paths, source maps and proof gates directly**, and removes the per-packet "R1 corrections" appendices.

| ID    | Defect                                                                                                                      | Correction (where)                                                                                                                                                                                                                                 |
| ----- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R3-01 | `tsv NOT NULL` contradicted the NULL fallback; the provider authorized only at construction; the native proof came late     | Chunked rows with `tsv NOT NULL`; `authorize(tx)` inside every read; the chunk-storage proof is separate from search; native N01 before join (WVW-01)                                                                                              |
| R3-02 | JavaScript fallback was not equivalent to `websearch_to_tsquery`; working bodies could overflow                             | OD-4 resolved to chunked FTS; `rankWorkingBodies`; deterministic `grep` progression; measurable thresholds (WVW-01, WVW-02, WVW-07)                                                                                                                |
| R3-03 | Selection allowed any member; the receipt was checked before the lock and authority; the skill table was missing from tasks | OWNER or built-in only (copy-first); lock → authorize → receipt → CAS; seven tables in T01–T03 (WVW-03)                                                                                                                                            |
| R3-04 | Mastra binding interface incomplete                                                                                         | The existing `LocalToolBinding` and `InvocationContext`; extracted `prevalidateRaw`, `parseJsonText` and `settleInvocation`; `custody`; a pinned-version intent digest; `effectKey` to local writes via the operation's `context` (WVW-05, WVW-07) |
| R3-05 | Terminal tool scoped to `run-turn.ts` only                                                                                  | Type propagation through `assemble`, `manifest`, `ports`, `run-turn` and `outcome`; reserved submission attempts; a bounded final phase; valid mixed-batch results; the Models discovery scenario removed, others kept (WVW-06)                    |
| R3-06 | Passage protection depended on a later table                                                                                | Moved into WVW-08, which may edit the working provider                                                                                                                                                                                             |
| R3-07 | Seal recovery and publication replay were blocked by fences and the stale base; composition used the current edition        | `resolveWorkingEffect` (any status, non-mutating); replay before `commitManagedEdition`; `/story` over `working_set.base_edition` (WVW-07, WVW-08)                                                                                                 |
| R3-08 | The joint test read and wrote after sealing                                                                                 | All draft work before submission; no generation after the seal is asserted (WVW-09)                                                                                                                                                                |
| —     | WVW-04 locking and creation order; contradictory manifest staging                                                           | Member-row `FOR SHARE` participant check; the global lock order; collection before story; staged manifests above                                                                                                                                   |

**Focused review of the roots at `9e1ed9ea2` (independent reviewer, 2026-12-05):**

- **WVW-03 and WVW-05:** recommended for owner commission, with no further planning cycle.
- **WVW-01:** chunk size reduced to 4,096 code points, and the passage-level semantics recorded as **OD-5**. OD-5 gates WVW-02 only, because chunk storage is the same either way.
- **Manifest staging** corrected: package manifests are created with their source in the Change worktree.
- **The reviewer confirmed the six R2 decisions as recommendations.** They become binding only on the human owner's own authorization.

**Readiness after R3:**

- corrected, not re-reviewed, not commissioned;
- the **release roots are WVW-01, WVW-03 and WVW-05**, which have no in-group dependency and can be reviewed and commissioned on their own;
- WVW-02 and WVW-04 follow WVW-01's native gate N01;
- WVW-06 follows WVW-05;
- WVW-07 → WVW-08 → WVW-09 last.

## Planner decisions (for reviewer confirmation)

- **PD-1 ID family:** as above.
- **PD-2 Publication safety:** as above.
- **PD-3 Search projection in WVW-01's migration.** The body insert writes `document_search_chunk` rows in the same transaction (RET E2:36; chunked per OD-4/R3). Migration ownership therefore stays with one Change. No body is ever refused for search reasons.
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
- **PD-10 Story Play schema split and migration order.**
  - **WVW-07** creates the admission, attempt, command-receipt, content, working, working-revision and tool-effect relations, including the referenced uniqueness `UNIQUE(id, story_id, publication_sequence, publication_kind, publication_provenance)` on admission and `UNIQUE(id, admission_id)` on attempt.
  - **WVW-08** creates the publication, publication-document, `story_publication_at_hand` and retained-draft relations, together with `UNIQUE(story_id, sequence, kind)`. It installs the admission-to-publication composite FK, the attempt FK, and the admission base FK `(story_id, base_sequence, base_kind)` → publication.
  - **WVW-09** proves the complete boundary natively.
  - Each migration contains only the relations its Change uses. The intermediate source stays inactive and fixture-only.
- **PD-11 Spoilers deferred for the POC** ([shared §6](../../2026-12-10--first-playable/CONVERGENCE.md#6-developer-poc-scope-spoiler-deferral)). There is no `disclosure` column, proposal field or `showSpoilers` input. The archive reads are unfiltered and are activated only in the development POC deployment.
- **PD-12 Search tool placement.** Collections exports the `search_documents` and `document_history` functions, and Story Play binds them as local tools. This avoids a platform→`@offscreen/agents` edge. RET E2 placed "the two tool bindings" in Collections.
- **PD-13 Grep dialect.** The provider `grep` accepts a conservative JavaScript/PostgreSQL-common regex subset. Other patterns are refused (recoverable). PostgreSQL only narrows candidates and JavaScript decides the matches (WVW-02), executed under [grep safety](#grep-safety-retwspfnd). Proven by RET-Q1.
- **PD-14 Lock order in publication.** Story root (`FOR NO KEY UPDATE`, serializing publications per story) → member (`FOR SHARE`) → shared story content scope lock (STOR-INV-1) → managed collection root (inside `commitManagedEdition`) → attempt → working set. The attempt is verified after the edition is applied, and any mismatch rolls back. This keeps CAM E1 §6 order without a new Collections lock export.
- **PD-15 Managed access classes (LIB E1 §5).** Not built. CAM E2 §1b disclosure is deferred for the POC (PD-11). Both are held as future intent, not dropped.

## Planner-blocked decisions

- **OD-1 (approved in R2, option (a)).** Retiring the skills runtime breaks the accepted Models specimen tests.
  - **Evidence:** they use `load_skill_v1`/`read_skill_resource_v1` (`packages/ai/models/test/integration/agent-turn.test.ts:40–117,541`) and `skillTools` (`test/integration/durable/activities.ts:30,114–265`).
  - **Problem:** migrating them to Mastra `skill`/`skill_read` needs `@mastra/core` as a devDependency of `@offscreen/models`. The ratified pin list covers only `ai/agents`, `story-play`, `storyteller` and `document-collections`.
  - **Options:**
    - (a) approve that test-only devDependency;
    - (b) remove the skills scenarios from the Models specimen. This narrows accepted E1-A proof and is not recommended;
    - (c) keep the old runtime until step 5.
  - **Recommendation:** (a).
  - **Writer impact:** none. The writer uses Mastra skills through WVW-05 either way.

- **OD-2 (approved in R2 for the scripted stage only).** No technical contract exists for the eight creative controls or the per-domain canon-invention matrix.
  - **Evidence:** `docs/product/storyteller/profiles-and-settings.md:21–60` defines them, and `:120–135` states that capture is a known gap. `docs/technical/storyteller/` does not exist.
  - **What WVW-04 does:** it captures the profile pin, the references and the direction text. Typed settings are held, not invented.

Publication **can** be built and tested without a bypass under PD-2.

## FND §5a proportionality findings (recommendations only; nothing adopted)

| Candidate                                            | Finding at the first consumer                                                                                                                                                                                                 | Recommendation                                                                                                                                                                                |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Turn core (`run-turn.ts`, `limits.ts`, `outcome.ts`) | The writer needs batch admission, the five outcome classes and the object terminal (agent-core.md:25). It uses neither the discovery path (`run-turn.ts:127–132`, `:199–216`) nor the skill-control path (`:48`, `:289–290`). | Keep for the writer. Ask the owner to approve removing the discovery and skill-control paths together with the discovery candidate. Compare against a plain consumer loop once step 5 exists. |
| `message-window.ts`                                  | The writer starts each step from a fresh context. It does not use `selectWindow` (`:342`) or completed-turn windows. The default caps are about 1/50 of what the writer needs.                                                | Keep. Raise the ceilings only (PD-4). Evaluate the `prepareStep` alternative at step 5, where durable continuation exists.                                                                    |
| `assemble.ts` + `manifest.ts` + `bindings.ts`        | The writer needs the manifest digests for durable rebuild later. `assemble.ts:104–106` assumes a Zod `inputSchema`, so Mastra bindings must take the `LocalToolBinding` shape.                                                | Keep and fit Mastra bindings to the existing shape; this does not extend the mechanism. Put a plain typed definition object to the owner.                                                     |
| `discovery.ts`                                       | The writer has a fixed set of 11 tools plus 3 skill tools. No Change adds groups.                                                                                                                                             | **Approved for removal (S-1, R2)**; WVW-06 deletes it.                                                                                                                                        |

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
- Lost-acknowledgement replay of a Mastra tool's own output text (C6). A settled read's stored result is not replayed either: the durable step owner recovers it.
- Spoiler classification and preference (PD-11), before any production archive activation.
- For the player-data-lifecycle and DUR owners: erasure is by exact digest. Stored tool results are separate content rows that may hold source text, nothing links them to their sources, and withdrawing derivatives is not constructed.
- For the player-data-lifecycle owner: the `content-erased` write refusal reveals whether given bytes were erased in that story; acceptable while inactive, to be decided before activation.

## Branches and worktrees

- **Target:** `implementation/domain-wave-v`, created from verified `main` that contains the ratified design (`5a11570e9` or later). It is created by the commissioned coordinator, not by this planner.
- **Per Change:** branch `change/wvw-NN-<slug>` in its own linked sibling worktree cut from the target head.
- **Guard:** the [pre-edit checks](../../../../../../.agents/rules/git-lifecycle.md#issue-branch-procedure) against `implementation/domain-wave-v`.
- **Joins:** take the `change-lifecycle.mjs integrate` lock. Retire worktrees with `change-lifecycle.mjs retire`.
- **Exceptions:** the direct-`main` exception does not apply. Nothing joins `main` until owner acceptance.

## Contradictions and gaps (evidence)

| #   | Finding                                                                                                                                                                                                    | Evidence                                                                                                                                         | Handling                                                                          |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| C1  | "Seven relations" vs an eighth search table                                                                                                                                                                | Candidate:112, LIB E2:57 vs RET E2:36                                                                                                            | Eight tables in WVW-01 (PD-3). Low.                                               |
| C2  | Per-file limit: 512 KiB vs the 8 MiB LIB cap                                                                                                                                                               | WSP E2:44 and :51 vs LIB E2:108                                                                                                                  | PD-6. Medium. A 2.6 MB walkthrough document would fail at 512 KiB.                |
| C3  | Agents caps are far below writer needs                                                                                                                                                                     | `message-window.ts` `CONTEXT_CAPS`; `model-context.test.mjs:176–196`; observed Mastra descriptors total 11,734 bytes vs `local-tool.ts:68` 1,024 | PD-4. High for WVW-08 if not raised.                                              |
| C4  | `tsvector` 1 MB vs the 8 MiB body cap                                                                                                                                                                      | RET E1-EXPLORATION:75; LIB E2:108                                                                                                                | No refusal (R1-8); fallback OD-4.                                                 |
| C5  | Publication order includes financial disposition, while step 4 must have no paid operation                                                                                                                 | CAM E2 §2 "Publication" row vs Candidate:114                                                                                                     | PD-2                                                                              |
| C6  | WSP-Q1 "lost acknowledgement resolved from the receipt" holds at the provider. A replayed Mastra `edit_file` cannot reproduce its original output text, because Mastra builds that text after `writeFile`. | Mastra `edit_file` (`workspace-*.js` `editFileTool`: read, replace, `writeFile`, then format output)                                             | Provider-level proof in WVW-07. Tool-level replay is held for step 5. Medium.     |
| C7  | FND-Q5 requires "Activity A … Activity B on another worker"                                                                                                                                                | FND E2 Q5 row                                                                                                                                    | Two separate in-process runtimes in WVW-07. The Temporal part is held for step 5. |
| C8  | The Candidate §6 local-tool list includes `research`                                                                                                                                                       | Candidate:126                                                                                                                                    | Held (DEL, step 5)                                                                |
| C9  | No production `generateStep` exists                                                                                                                                                                        | `packages/ai/models/package.json` exports only `./package.json`                                                                                  | Consistent with provider-free scope. Owned by step 5.                             |
