# AGF-00 | Tasks (PROPOSED)

**Dispatch prerequisites:** AGF-02 joined, A0-G00 census refresh, focused readiness check, commission (owner D1–D4 approved 2026-12-05). Linked worktree `change/agf-00-legacy-retirement` cut from the integration head. Deletions and documentation edits are done by one implementer per task; manifest, override and lockfile edits are done by the group coordinator as custodian.

| Task | Writes only | Proof |
| --- | --- | --- |
| T01 Agents | The Agents paths in SOURCE-MAP; `packages/ai/agents/README.md`. Custodian: Agents `package.json` dependencies and exports, `pnpm-workspace.yaml` overrides, `pnpm-lock.yaml`. | `pnpm install --frozen-lockfile` after the custodian re-resolution; `pnpm --filter @offscreen/agents build`, `typecheck` and `test` |
| T02 storyteller-developer and docs | Delete `packages/platform/storyteller-developer/`; `docs/technical/platform/{agent-core,agent-worker}.md`; `packages/README.md`; `packages/ai/README.md`. Custodian: `pnpm-lock.yaml`. | Same install; root `pnpm build` and `pnpm typecheck`; `python3 scripts/check_docs.py` |
| T03 Models | The Models rows in SOURCE-MAP. Custodian: Models `package.json` export map and the Zod move. | `pnpm --filter @offscreen/models` `build`, `typecheck`, `test`, `test:openrouter` and `test:generation` |

Run T01 first; T02 may follow (its frozen install runs after T01's lockfile re-resolution; **the lockfile is edited only by the custodian, serialized**). **T03 runs only after AGF-01 joins** (shared Models `package.json`, `README.md`, `CONTRACT.md`). Each task's proof is `rm -rf dist`, then `build`, then `test` (the unit tests import `dist`). AGF-03 and AGF-04 do not edit the Agents `package.json`; they do edit its README and barrels, resolved by an ordinary merge at join. Each task deletes its package's `dist/` before rebuilding. Each task is a deletion plus a documentation rewrite with no new logic. Stop if any deleted symbol is still referenced.

## Join gate (parent)

- `git grep -n -E "missionWorkflowId|executeMission|executeTypedMission|MissionV1|AgentDefinitionV1|storyteller-developer|storytellerDeveloper|vercel-ai-sdk|agent-core-(typed-)?e1-" -- ':!work/**'` returns only `tools/dev-environments` (owner-recorded residue) and pinned historical links.
- `git grep -n -E "inferenceRoute|checkEffectiveBounds|validateRouteObservation|providers/openrouter" -- packages docs '*.md'` returns nothing except pinned historical links (the C01 section links at `411babf41`).
- Export boundary (build the Agents `dist` first; wrap each probe in `try { await import(...) } catch (e) { console.log(e.code) }`), probed with `node --input-type=module -e` from `packages/ai/models` (package self-reference, plus its dev edge to Agents):
  - `import('@offscreen/models')`, `import('@offscreen/models/dist/execution/execute-generation.js')`, `import('@offscreen/agents')` and `import('@offscreen/agents/workflow')` each fail with `ERR_PACKAGE_PATH_NOT_EXPORTED`;
  - `import('@offscreen/agents/turn')` resolves.
- Clean output: after `rm -rf dist` and the build, `find packages/ai/{agents,models}/dist -name '*.js'` lists only surviving modules.
- `pnpm lint:web:negatives` passes.
- Lockfile delta: only removals, plus re-resolution within declared ranges to versions already locked; no newly introduced package version. Record the delta.
- `pnpm repo:module-graph`: no new violation. `git diff --check`.
