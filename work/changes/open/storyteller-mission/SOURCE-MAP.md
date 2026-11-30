# ST-E1 | shared source and ownership map

Verified remote `main` `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`; ratified `37eb5d7a5dc8170a297913686c510122262cee92`. Local checkout, dirty state and worktrees unobserved. Nontruncated current Git tree: 39 workspace manifests under apps/packages/tools, no `packages/storyteller/src/narrative-v1`, no test file with that prefix or existing packet group. Existing Storyteller manifest `6690b4501c35646ae9c3d69593fcb6bac8f50546`, tsconfig `b13a1f086fe5eedfb7c0466b0626e93210bd03ee`, TS base `b74fa598fbf11c164c34316b36ccd877630cff0a`, Zod 4.6.5/TS 5.9.3. Current source inspection below is exact, not a full checkout audit.

Final remote main `089bd56b66465a35e287d88eed5c9b4e79d73c51`: no changed D05 source/dossier, current governing rules, or listed D02/Core canonical owner paths in tree comparison; inspection base remains d0e58167c0acb9873dafc3512ce0b358ee7e74e7.

| Actual source anchor | Selected preservation/delta |
| --- | --- |
| `packages/storyteller/package.json` exports, scripts/dependencies | Add one subpath in 06 only. Existing private package, no root/wildcard export; existing deps unchanged, lock importer unchanged. |
| `packages/storyteller/tsconfig.json`, `packages/config/typescript/base.json` | NodeNext, rootDir ., outDir dist, declaration, include src/**/*.ts and test/**/*.ts; strict/noUncheckedIndexedAccess/exactOptionalPropertyTypes. No edit. |
| `packages/storyteller/src/profiles/index.ts` `createStorytellerCatalogue`, `storytellerProfileSchema` | Legacy revision catalogue; preserve; no import in new closure. |
| `packages/storyteller/src/tasks/writer-mission.ts` `writerMissionCaptureSchema`, `writerSceneProposalSchema`, `WRITER_MANDATORY_TOOL_NAMES` | Legacy persisted schemas/mandatory tool vocabulary; preserve. No re-export or migration. |
| `packages/storyteller/src/context/index.ts` `contextRequestSections`, `boundStorytellerContext` | Legacy mechanics/context imports; no reuse. |
| `packages/storyteller/src/tasks/result-validation.ts` `validateStorytellerResult`, `prepareStorytellerRepairRequest` | Legacy result/repair; no call or change. |
| `packages/story-engine/src/storyteller/writer-loop.ts` blob `1a81101773869c67df9cc4dac675eb77dfe7f113`: imports `prepareWriterRoundWire` and tasks | Actual direct legacy caller; no repoint. |
| `packages/story-engine/src/storyteller/writer-research-runner.ts` blob `9a36ac36923ec63988ad461337a9015718e392dc`: `WriterResearchCaptureV1` | Actual direct legacy caller, research/delegation unchanged. |
| `apps/worker/src/activities/index.ts` blob `7c7aac6ae805165898f6fe0408ddcb6bfd543aaf`: `createStorytellerRuntime`, `collaborators.storyteller.complete` | Actual indirect legacy consumer; no activation. |
| `packages/storyteller/test/storyteller.test.ts` blob `d9ff8d26584a0c39e3d11c048d6b2f9e0579e1ae`, `writer-mission.test.ts` blob `486420d16e16bf79ea5bed2481d3daa776a5da0c` | Actual node:test/assert style, legacy tests unchanged; additional isolated tests compile under existing test runner. |
| `pnpm-workspace.yaml`, `turbo.json` build `^build` | Existing flat/grouped workspaces and dependency build. No new workspace, lockfile, generated schema, migration, DB, native resources or config. |

Seven previously verified direct declared consumers: apps/api, apps/game-authority, apps/worker, packages/story-engine, packages/lab-support, tools/chamber, tools/api-integration. Apps/web and apps/agent-worker do not directly depend on Storyteller. Actual source import examples above are confirmed; exhaustive list, current lock importer and source-relative/dynamic imports remain **UNVERIFIED**. GitHub ordinary and REST code search returned no matches even for known imports (REST incomplete=true). No claim that 39 manifests all re-inspected or all actual callers enumerated. Existing API/Worker/Chamber legacy paths stay unchanged. Current D02 contract/schema exact blobs `2b4bfeacbf90ed85ddcf1be167369e8da4d20c7b`, `e4b8607290f34917cf1209d2c94e85a29b4f36d6`; actual D04 proposed and D03 typed fixture remain not joint ABI. No source dependency for this isolated component.

## M01 | pre-freeze census, planner-held

Run the read-only local owner census in the handoff against the exact published planning candidate. Supply output to designer, who compares every discovered import/manifest, lock importer, build config and new path availability with this map; verify source-relative/dynamic candidates and identify any collision before packet freeze. This is a genuine evidence limitation, **not** an instruction for paid workers to discover architecture. No packet commission while missing. Source and build closure proof ST-A9 additionally required after implementation. If any actual collision or package layout change invalidates additive subpath, stop affected construction for planner correction. No legacy edits are proposed by any card.

All destinations below are planned new symbols, not claims of existing implementation. Each task card names exact source path/symbol and writes. Construction contract is local implementation detail under ratified canonical owners. No production migration, service registration or consumer changes. No data effects, runtime permissions or live resources.
