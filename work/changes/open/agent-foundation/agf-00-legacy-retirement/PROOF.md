# AGF-00 | Proof schedule

All NOT RUN; the Change is PROPOSED.

| Gate | Indispensable before | Content |
| --- | --- | --- |
| A0-G00 | Readiness and commission | Owner D1–D4 recorded (2026-12-05). AGF-02 joined. Re-run the census queries of record §13.3 at the dispatch base: consumers, branches, local operator receipts and, read-only, the Temporal visibility counts. A newly found liability, retained execution, consumer or unresolved recovery obligation stops the affected deletion. Nothing external is deleted. |
| A0-G01 source/offline | Join | TASKS commands and join gate. The AGF-02 tests (and AGF-03/04 tests if joined) still pass. |
| Group | E1-A acceptance | AGF-00 joined: the replacement postcondition holds. |
| C01 / H02 | Any funded call or durable workload | Held; unaffected |

## A0-G00 census receipt (2026-12-05, integration head `4e96664bd`, after AGF-02 joined at `0f17cbd8c`)

- **Consumers.** `git grep` for `@offscreen/agents` and `@offscreen/storyteller-developer` outside their own packages, docs and the lockfile finds only the reviewed Models→Agents dev edge (`packages/ai/models/package.json`) and lint-fixture specifiers in `scripts/repo-tools/web-lint-negatives.mjs` (unchanged by this Change). No new consumer.
- **Legacy symbols** (`missionWorkflowId`, `executeMission`, `MissionV1`, `AgentDefinitionV1`, `agent-core-e1-`) outside the two packages: none in source. Remaining hits are `packages/ai/models/CONTRACT.md:34` (prose, rewritten by T03), and the seven workspace overrides and Agents importer in `pnpm-workspace.yaml`/`pnpm-lock.yaml` (the custodian's removals).
- **Pre-SDK Models symbols** outside Models: none in source; prose rows in `packages/README.md`, `packages/ai/README.md`.
- **Surviving Agents source** (`src/{turn,context,composition}`, `src/tools/local-tool.ts`, their tests and fixtures) imports none of `@ai-sdk/mcp`, `@ai-sdk/provider`, `@temporalio/*`, `long`, `protobufjs`; it uses `ai` (types in `turn`/`context`) and `zod`. `yaml` is added by AGF-03. The expected removals therefore hold: `@ai-sdk/mcp`, `@ai-sdk/provider`, `@temporalio/vercel-ai-sdk`, `@temporalio/workflow`, `long`, `protobufjs`. Re-verify after AGF-03/04 join.
- **Other branches and worktrees.** `implementation/storyteller-mission` and `change/do05-storyteller-engine-ownership` still exist as unmerged branches. This Change deletes files only on the integration branch and never touches those refs. Unobserved: their content.
- **Temporal visibility counts and operator receipts: NOT RUN / unobserved.** No Temporal server is running, and nothing external is deleted by this Change, so no liability can be created. A found retained execution or recovery obligation would still stop the affected deletion.

## Sequencing decision (coordinator, 2026-12-05)

T01 (Agents) and T02 (storyteller-developer and docs) join immediately after AGF-02 and beside AGF-03/04. **T03 (Models) is built and joined only after AGF-01 joins**, because both edit `packages/ai/models/{package.json,README.md,CONTRACT.md}` and T03 deletes `src/index.ts` and the export map. The group README records one Change with a split join.
