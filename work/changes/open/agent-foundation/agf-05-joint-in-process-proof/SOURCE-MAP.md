# AGF-05 | Source map

Observed at `main` `083c20c13`. Rows marked *(AGF-0N)* are planned postconditions of that Change.

| Anchor | Fact | Planned delta |
| --- | --- | --- |
| `packages/ai/models/package.json` | No workspace devDependencies besides `@offscreen/config` | `devDependencies` add `"@offscreen/agents": "workspace:*"` (custodian, with lockfile). Scripts add `typecheck:agent-turn` (`tsc -p tsconfig.agent-turn-test.json`) and `test:agent-turn` (`timeout --kill-after=5s 180s unshare --user --map-root-user --net -- env -i "$(command -v node)" --test test/integration/agent-turn.test.ts`). |
| `scripts/repo-tools/module-graph.mjs` | Distinguishes runtime and dev edges and rejects unexported subpaths (AGT §9b evidence) | Check only. The `ai` → `ai` family dev edge must pass. |
| `src/execution/execute-generation.ts` *(AGF-01)* | Owner-bound step function | Imported from `../../dist/execution/execute-generation.js` (same package) |
| `@offscreen/agents/turn`, `/composition` *(AGF-02–04)* | Public subpaths | Only these cross-package imports. No `src`/`dist` deep imports. |
| `test/integration/openrouter-adapter.test.ts` | Isolation guard pattern | Copied, not imported |
| new `tsconfig.agent-turn-test.json` | — | `noEmit`, includes the one file |
| new `test/integration/agent-turn.test.ts`, `test/integration/agent-turn/fixtures.ts` | — | Synthetic records store, scripted model frames, counters |
| `README.md`, `CONTRACT.md` | — | Joint proof realization row |
