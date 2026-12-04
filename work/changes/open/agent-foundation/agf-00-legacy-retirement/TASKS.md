# AGF-00 | Tasks (PROPOSED)

**Dispatch prerequisites:** owner D1 and D3 (D2 for T03), AGF-02 joined, focused readiness check, commission. Linked worktree `change/agf-00-legacy-retirement` cut from the integration head. Deletions and documentation edits are done by one implementer per task; manifest, override and lockfile edits are done by the group coordinator as custodian.

| Task | Writes only | Proof |
| --- | --- | --- |
| T01 Agents | The Agents paths in SOURCE-MAP; `packages/ai/agents/README.md`. Custodian: Agents `package.json` dependencies and exports, `pnpm-workspace.yaml` overrides, `pnpm-lock.yaml`. | `pnpm install --frozen-lockfile` after the custodian re-resolution; `pnpm --filter @offscreen/agents build`, `typecheck` and `test` |
| T02 storyteller-developer and docs | Delete `packages/platform/storyteller-developer/`; `docs/technical/platform/{agent-core,agent-worker}.md`; `packages/README.md`; `packages/ai/README.md`. Custodian: `pnpm-lock.yaml`. | Same install; root `pnpm build` and `pnpm typecheck`; `python3 scripts/check_docs.py` |
| T03 Models (D2 only) | The D2 rows in SOURCE-MAP. Custodian: Models `package.json` export and `zod`. | `pnpm --filter @offscreen/models` `build`, `typecheck`, `test`, `test:openrouter` and `test:generation` |

Run T01 first; T02 and T03 may follow in either order. Each task is a deletion plus a documentation rewrite with no new logic. Stop if any deleted symbol is still referenced.

## Join gate (parent)

- `git grep -n -E "missionWorkflowId|executeMission|executeTypedMission|MissionV1|AgentDefinitionV1|storyteller-developer|storytellerDeveloper|vercel-ai-sdk|agent-core-(typed-)?e1-" -- ':!work/**'` returns only `tools/dev-environments` (owner-recorded residue) and pinned historical links.
- With D2: `git grep -n -E "inferenceRoute|checkEffectiveBounds|validateRouteObservation|providers/openrouter" -- packages docs` returns nothing.
- Lockfile delta: only removals, plus re-resolution within declared ranges to versions already locked; no newly introduced package version. Record the delta.
- `pnpm repo:module-graph`: no new violation. `git diff --check`.
