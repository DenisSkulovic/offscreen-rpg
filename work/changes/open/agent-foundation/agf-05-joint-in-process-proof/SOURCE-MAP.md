# AGF-05 | Source map

Observed at `main` `083c20c13`. Rows marked *(AGF-0N)* are planned postconditions of that Change.

| Anchor | Fact | Planned delta |
| --- | --- | --- |
| `packages/ai/models/package.json` | `@offscreen/agents: workspace:*` dev edge present at `a9805fd50` | Scripts add `typecheck:agent-turn` (`tsc -p tsconfig.agent-turn-test.json`) and `test:agent-turn` (`timeout --kill-after=5s 180s unshare --user --map-root-user --net -- env -i "$(command -v node)" --test test/integration/agent-turn.test.ts`). |
| `scripts/repo-tools/module-graph.mjs` | Distinguishes runtime and dev edges and rejects unexported subpaths (AGT §9b evidence) | Check only. The `ai` → `ai` family dev edge must pass. |
| `src/execution/execute-generation.ts` *(AGF-01)* | `openProposalLane(...)` → owner `step` (refreshed AGF-01 source map) | Imported from `../../dist/execution/execute-generation.js` (same package) |
| `@offscreen/agents/turn`, `/composition` *(AGF-02–04)* | Public subpaths | Only these cross-package imports. No `src`/`dist` deep imports. |
| `test/integration/openrouter-adapter.test.ts` | Isolation guard pattern | Copied, not imported |
| new `tsconfig.agent-turn-test.json` | — | `noEmit`, `rootDir: "."`, `allowImportingTsExtensions: true`, `erasableSyntaxOnly: true`. Includes `test/integration/agent-turn.test.ts` and `test/integration/agent-turn/**/*.ts` (F04). Relative imports between the new `.ts` files use `.ts` specifiers (F06). |
| new `test/integration/agent-turn.test.ts`, `test/integration/agent-turn/fixtures.ts` | — | Synthetic records store, scripted model frames, counters, and the `invokeNative` composition (`generateText`, `isStepCount(1)`, `maxRetries: 0`). **Fixture sourcing (F12):** the two skill specimens are read at runtime as bytes from `packages/ai/agents/test/fixtures/skills/` by a fixed repository-relative path. That is a read-only `fs` read, not an import, so there is one copy and no drift. The research and editing operations are re-declared from the TOOL dossier specimens; the AGF-04 scenario is not reused here. |
| `README.md`, `CONTRACT.md` | — | Joint proof realization row |
