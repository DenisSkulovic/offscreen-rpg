# AGF-00 | Source map

Observed at `main` `2cc2f9c46` (census in [record §13.3](../../../../designs/committee/foundation-wave-iv/portfolio-convergence.md#133-replacement-postcondition-and-ai-d01-h01)). Rows marked *(AGF-02)* are that Change's planned postconditions.

| Anchor | Fact | Delta |
| --- | --- | --- |
| `packages/ai/agents/src/{index,workflow}.ts` | Legacy root and `./workflow` exports | Delete |
| `packages/ai/agents/src/{loop,missions,runtime,policy,telemetry}/**` | Legacy mission engine (11 files) | Delete |
| `packages/ai/agents/src/tools/{dispatch,registry,typed-read}.ts` | Legacy static tools | Delete. `src/tools/local-tool.ts` *(AGF-02)* stays. |
| `packages/ai/agents/src/context/assemble.ts` | Legacy `assembleContext` | Delete. `assemble-model-context.ts`, `message-window.ts` *(AGF-02)* stay. |
| `packages/ai/agents/test/unit/{admission,fixtures,limits,registry,typed-contracts}.test.mjs` | Legacy-only tests | Delete |
| `packages/ai/agents/test/fixtures/{definitions.ts,mission.workflow.ts,model.mjs,scenarios.mjs,tools.mjs}` | Legacy-only fixtures | Delete. `test/fixtures/local-tools/**` *(AGF-02)* stays. |
| `packages/ai/agents/tsconfig.test.json` | Checks the legacy Workflow fixture only | Delete |
| `packages/ai/agents/package.json` | Exports `.`, `./workflow` and *(AGF-02)* `./turn`, `./composition`. Dependencies `@ai-sdk/mcp`, `@ai-sdk/provider`, `@temporalio/vercel-ai-sdk`, `@temporalio/workflow`, `ai`, `long`, `protobufjs`, `yaml`, `zod` | Remove `.` and `./workflow`. Remove each legacy-only dependency only after `git grep` over the surviving package (`src`, `test`, `tsconfig*.json`, `package.json` scripts) and the repository's tooling and build configuration finds no use. Expected: all six go, plus `@ai-sdk/provider`. |
| `pnpm-workspace.yaml` | Seven `@temporalio/vercel-ai-sdk@2.0.0>…` overrides | Delete the seven lines. `allowBuilds` unchanged (`protobufjs` is still built for `@temporalio/*`). |
| `packages/platform/storyteller-developer/**` | Synthetic developer client and profile; imports `@offscreen/agents`; no consumer since HOR-WORKER-01 and HOR-TOOLS-01 | Delete the workspace (11 tracked files) |
| `pnpm-lock.yaml` | Agents and storyteller-developer importers | Custodian re-resolution only |
| `docs/technical/platform/agent-core.md` | "Retained legacy mission boundary", "Concrete mission contract" and legacy evidence paragraphs | Replace with a short historical note and a pinned link to the pre-retirement revision. Keep the generally applicable rules (a model output is not a permission grant; history retention is not business idempotency). |
| `docs/technical/platform/agent-worker.md` | Describes the demolished Agent Worker and the storyteller-developer mission | Mark historical: keep the title and a pinned link; delete the storyteller-developer contract sections |
| `packages/README.md`, `packages/ai/README.md`, `packages/ai/agents/README.md` | Legacy rows and text | Describe the remaining surface only |
| `scripts/repo-tools/web-lint-negatives.mjs` | Lists `@offscreen/agents` and `@offscreen/models` specifiers as forbidden web imports (lint fixtures, not resolution) | Unchanged; `pnpm lint:web:negatives` in the join gate |
| `packages/ai/models/src/{index.ts,routing/**,requests/**,providers/openrouter/**,execution/model-result.ts}` | Pre-SDK wire, route and receipt utilities; root export used only by `test/unit/route.test.mjs` | Delete |
| `packages/ai/models/package.json` | Export `.` → `dist/index`; `dependencies` `@ai-sdk/provider` (used by `stream-guard.ts`), `zod` (used only by `routing/` in `src`; also by both surviving integration tests) | Replace `exports` with `{ "./package.json": "./package.json" }`. Move `zod` 4.6.7 to `devDependencies`. Keep `@ai-sdk/provider`. Scripts unchanged; `test/unit/*.test.mjs` still matches `execute-generation` and `stream-guard` tests. |
| `packages/{ai/agents,ai/models}/dist/` | Untracked `tsc` output; `tsc` does not delete outputs of removed sources | Delete `dist/` before the rebuild. After it, `dist/` holds only surviving modules. |
| `packages/ai/models/test/unit/{decimal,model-result,normalize,route,wire}.test.mjs` | Tests of those utilities | Delete. Their cases stay readable at `411babf41` and listed as C01 obligations in inference. |
| `packages/ai/models/{README,CONTRACT}.md`, `docs/technical/platform/inference.md` | Route, wire and receipt sections | Replace with a pinned historical link. Keep the realized generation policy and the C01 obligations section (already written 2026-12-05). |
