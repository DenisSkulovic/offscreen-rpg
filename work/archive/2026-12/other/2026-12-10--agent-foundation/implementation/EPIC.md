# Agent foundation | E1 epic

**Design standing:**

- Wave IV E1 was owner-ratified on 2026-12-04 at `94dd32a2a883dfda0a91f658d1cda76fb66f47c6` ([acceptance](../BASELINE-APPROVAL.md), [review 01](../reviews/portfolio-review-01.md)).
- E1-B and the durable owner clause were owner-accepted on 2026-12-04 after [refocus 01](../reviews/refocus-01.md) ([final acceptance](../BASELINE-APPROVAL.md#final-acceptance-of-e1-b-owner-2026-12-04); [record §12](../reviews/portfolio-convergence.md#12-owner-ratification-and-centralized-correction-2026-12-04)).
- Canonical owner: [Agents](../../../../../../docs/technical/platform/agent-core.md#wave-iv-e1-selected-agent-foundation-owner-ratified-2026-12-04).
- **Owner reconciliation (2026-12-05):** [record §13](../reviews/portfolio-convergence.md#13-owner-directed-reconciliation-before-construction-2026-12-05). The programme now ends in **replacement**: AGF-00 retires the legacy engine before E1 acceptance. **Owner D1–D4 approved** ([acceptance](../BASELINE-APPROVAL.md#owner-decisions-d1d4-2026-12-05)). The plan is settled in principle. **Wave IV construction was released and commissioned on 2026-12-05** after Wave III closed (final `main` `68235c758`, merged into this branch at `6ecabcdb4`). EG-1 holds as complete-generation source acceptance **with conditions**, not unconditional qualification.

Planned at `main` `083c20c13` by Claude Code as central planner. After [readiness review 01](reviews/plan-review-01.md) and its corrections, AGF-02 is READY and AGF-03 to AGF-05 are READY behind dependency gates. **Commissioned 2026-12-05 (owner launch):** AGF-02, and AGF-03, AGF-04, AGF-05 behind their dependency gates. AGF-00, AGF-01 and AGF-06 stay behind their focused readiness gates and are not dispatched until Ready.

## Register

| Change                                                                                                                                                                                               | Outcome                                                                                                                            | Status / gate                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [AGF-00](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-05--agf-00-legacy-retirement/CHANGE.md)             | Retire the legacy mission engine, storyteller-developer and their dependencies (Models pre-SDK utilities with D2)                  | **DONE at source scope**, closed and joined `27f9f4c46` (T01/T02 `96bb037db`). One agent implementation remains; Agents exports only `./turn` and `./composition`; Models has no public export; lockfile removals only; native NOT RUN. **Joined before E1-A acceptance, as required.**                            |
| [AGF-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-05--agf-01-models-proposal-lane/CHANGE.md)          | Private Models proposal lane and structured terminal step, native no-egress proof                                                  | **DONE at source scope**, joined `d7ed817bf` (models 184/26/31/15; independent source check JOIN; funded custody, lost-ACK readback and real-port atomicity NOT established)                                                                                                                                       |
| [AGF-02](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-05--agf-02-tool-context-composition/CHANGE.md)      | TOOL, CTX and CAP functions; `./turn` and `./composition` exports                                                                  | **DONE at source scope**, joined `0f17cbd8c` (agents 62/62, typecheck, turn-closure PASS; Workflow bundle and native NOT RUN)                                                                                                                                                                                      |
| [AGF-03](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-05--agf-03-portable-skills/CHANGE.md)               | Bytes-based Agent Skills, digest identity, skill tools; `yaml@2.9.1`                                                               | **DONE at source scope**, joined `4d1f0e7df` (agents 78/78; native and Workflow NOT RUN)                                                                                                                                                                                                                           |
| [AGF-04](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-05--agf-04-turn-core/CHANGE.md)                     | Host-neutral turn core with scripted-port unit proof                                                                               | **DONE at source scope**, joined `87f222dbe` (agents 113/113 with AGF-03; limits are fixture limits; native and Workflow NOT RUN)                                                                                                                                                                                  |
| [AGF-05](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-05--agf-05-joint-in-process-proof/CHANGE.md)        | Joint E1-A: two synthetic agents through the actual Models lane, in-process                                                        | **DONE at source scope**, joined `8a4047a2c`: `test:agent-turn` 43/43 offline through the real lane and pinned adapter. Its providerOptions finding is **resolved by AGF-05-R01**.                                                                                                                                 |
| [AGF-05-R01](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-05--agf-05-r01-provider-continuation/CHANGE.md) | Preserve the exact provider-originated empty `reasoning_details` marker; refuse other continuation state; remove the fixture strip | **DONE at source scope**, joined `ce4f26c82`: agents 91, `test:agent-turn` 48/48 unmodified, models 120/26/31/15; focused impact review JOIN WITH RECORDED FINDINGS. Marker is wire-neutral on adapter 3.1.0; reasoning models, streaming and nonempty details unsupported (typed refusal); real provider NOT RUN. |
| [AGF-06](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-05--agf-06-durable-specimen/CHANGE.md)              | E1-B provider-free durable specimen, gates D1–D8                                                                                   | JOINED 2026-12-05 (native A6-G01 PASS 29/29; E1-B acceptance owner-held)                                                                                                                                                                                                                                           |

## Dependencies and collisions

```text
EG-1 ──> AGF-01 ─────────┐
AGF-02 ──> AGF-03 ───────┼──> AGF-05 ──> AGF-06
      ├──> AGF-04 ───────┘
      └──> AGF-00 (legacy retirement; joined before E1-A acceptance)
```

- **Source dependencies.**
  - AGF-03 extends AGF-02's `./composition` barrel and uses its `bindLocalTool`.
  - AGF-04 consumes AGF-02's `ports.ts` and CTX/CAP functions. AGF-03 and AGF-04 both consume AGF-02's `SKILL_CONTROL_TOOLS` and are independent of each other. They conflict only on barrels and the package README, so they are serialized at join, not at build.
  - AGF-05 composes AGF-01's lane with AGF-02–04.
  - AGF-06 reuses AGF-05's composition and fixtures.
  - AGF-00 needs AGF-02's source so the Agents build and test globs are not empty. It is otherwise independent and may run beside AGF-03/04.
- **Parallel.** AGF-01 is independent of AGF-02/03/04 (different package, no shared files) and can run in parallel once EG-1 holds.
- **Ownership collisions** (serialized, not directional):
  - `packages/ai/agents/package.json`: AGF-02 adds the exports; AGF-00 removes the legacy exports and (custodian) dependencies.
  - `src/turn/index.ts` and `src/composition/index.ts` barrels: AGF-02, AGF-03, AGF-04.
  - `packages/ai/agents/README.md`: AGF-02, AGF-03, AGF-04, AGF-00. `packages/ai/models/{README,CONTRACT}.md`: AGF-01, AGF-05, AGF-06.
  - `packages/ai/models/package.json` (scripts only) and its test tsconfig files: AGF-01, AGF-05, AGF-06.
  - `pnpm-lock.yaml` and `pnpm-workspace.yaml`: only the custodian, for the `main` merge and AGF-00.
- **Single manifest and lockfile custodian.** The group coordinator alone edits dependency sections and `pnpm-lock.yaml`.
  - All owner-reviewed dependencies were applied once, before any dispatch, at `implementation/agent-foundation` `a9805fd50`: `yaml@2.9.1` (Agents), the Models→Agents dev edge, and `@temporalio/{worker,testing,workflow,activity,client}@1.24.0` (Models dev).
  - Resolution delta: the only new locked version is `@temporalio/testing@1.24.0`. Two dedupes go to already-locked versions: Worker `protobufjs` 8.8.0→8.7.1 (declared `^8.7.1`; equals the Agents pin) and webpack `@types/estree` 1.0.9→1.0.10. The rest are peer-context snapshots of unchanged versions.
  - Frozen install, existing suites and typecheck pass. The module graph adds only the reviewed edge; `main` already fails module-graph on unrelated script imports.
  - Any further dependency change returns to the owner. AGF-00's removals are proposed as owner decision D3.

## Branches and joins

- Target: `implementation/agent-foundation`, created from `main` `e4157ef74` (which carries the accepted Design) and pushed. The integration checkout is `/home/dskul/projects/offscreen-rpg-agent-foundation`. Head `a9805fd50` carries the dependency commit.
- Per Change: `change/agf-0N-<slug>`, in its own linked sibling worktree cut from the integration head, after the [pre-edit checks](../../../../../../.agents/rules/git-lifecycle.md#issue-branch-procedure).
- **First coordinator step (any commission): merge the final Wave III `main`.**
  - **Final Wave III `main` is `68235c75875944d44bda0fc27dd92bd169b2292f`** (Wave III coordinator, 2026-12-05). USG-D01-01 was the last lockfile writer, frozen install is clean there, and no further Wave III change touches the lockfile.
  - Merge that exact revision into `implementation/agent-foundation` with an ordinary `git merge` under the join lock. The only conflict is `pnpm-lock.yaml`; `packages/ai/models/package.json` auto-merges.
  - **Rehearsed 2026-12-05** in a disposable detached worktree (removed afterwards; the integration branch is untouched). Starting from `main`'s lockfile, `pnpm install --lockfile-only --offline` (pnpm 11.19.0) resolved 1,092 packages and downloaded 0. The delta against `68235c758`:
    - the Agents importer equals the reviewed one;
    - the Models importer equals it apart from the peer context of the same `@temporalio/{testing,worker}@1.24.0` versions;
    - the only new package is `@temporalio/testing@1.24.0`;
    - removals are `@types/estree@1.0.9` (reviewed) and `nanoid@3.3.19`. The latter is an in-range dedupe: `postcss@8.5.23` now uses the already-locked `nanoid@3.3.20`;
    - everything else is peer-context snapshots.
  - The rehearsal is evidence for the plan, not the custodian's merge.
  - The single custodian resolves the lockfile by native regeneration from the merged manifests (`pnpm install`), never by hand-merging, then runs `pnpm install --frozen-lockfile`.
  - The custodian verifies that the delta against final `main` equals the reviewed `a9805fd50` delta: `yaml`, the Models→Agents dev edge, the five `@temporalio/*@1.24.0` dev packages and their recorded in-range dedupes. Anything else stops for resolution.
  - The merge also brings LLM-D01-01 onto the branch. AGF-00 later makes the only other lockfile change (removals).
- **How LLM-D01-01 reaches the integration branch (ordinary merge):**
  1. ~~LLM-D01-01 is constructed and joined to `implementation/llm-execution`.~~ Done.
  2. ~~It is merged to `main` by its ordinary integration.~~ Done at `7a4b04b0b` (streaming L-G01 finding open; AGF uses complete generation only).
  3. The coordinator merges `main` into `implementation/agent-foundation` with an ordinary `git merge` under the join lock. Conflicts are limited to `packages/ai/models/{package.json,README.md,CONTRACT.md}`, where scripts and rows are additive.
  4. AGF-01's Change branch is cut after that merge.

  No cherry-pick, rebase of published history, or direct merge of `implementation/llm-execution` into this branch.

- No Change joins `main`. Design-level acceptance (E1-A joint proof, then E1-B) and main integration are separate owner gates.

## Held and excluded scopes

- Production Workflows, Worker roles, namespaces, funded bindings and providers: C01/H01/H02 held.
- Plugin use for new work.
- Any backlog capability.
- AGF-01 to AGF-06 do not edit the legacy Agents files; AGF-00 deletes them (record §13.4).
- No `apps/*`, `packages/domain/*` or `packages/commerce/*` edits.

## Evidence gates

| Gate     | Meaning                                                                                                                    | Owner             | State                                                                                                                                                                                                                                                                                                                                                                                 |
| -------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **EG-1** | LLM-D01-01 accepted and joined                                                                                             | Wave III pipeline | **Source half holds:** Done at source scope and merged to `main` at `7a4b04b0b`; `execute-generation.ts` exports `executeGeneration` over injected `GenerationPorts`. **Holds (2026-12-05):** complete generation ACCEPT WITH CONDITIONS, no High, at `68235c758`; AGF-01 owns the five conditions. Streaming is not accepted (native L-G01 NOT RUN) and does not gate AGF.           |
| **EG-2** | Host Temporal CLI 1.10.1 binary installed by checksum, per the [route](../../../../../../infra/host/windows-wsl/README.md) | Group custodian   | **Holds.** Installed 2026-12-04 at `~/.local/opt/temporal-cli-1.10.1/temporal`. Archive `sha256:4c1500e2…20b1` and release `checksums.txt` verified before extraction. Extracted binary `sha256:960afddde142595ea4bf6c74f0213b4634a4ef2ef8778c2e930af2cce30d7c8a`, `temporal version 1.10.1 (Server 1.32.2, UI 2.56.4)`, also under `unshare --net` with `env -i`. No server started. |
| **EG-3** | Owner-reviewed dependencies locked and installed                                                                           | Group custodian   | **Holds** at `a9805fd50` (see above)                                                                                                                                                                                                                                                                                                                                                  |
