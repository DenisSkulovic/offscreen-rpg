# AGF-02 | Source map

Observed at `main` `083c20c13`.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/ai/agents/package.json` | ESM. Exports `.` and `./workflow` (`dist/*.{js,d.ts}`). Scripts `build` (`tsc`), `typecheck`, `test` (`node --test test/unit/*.test.mjs`). Runtime dependencies include `ai@7.0.183` and `zod@4.6.7`. | Add exports `./turn` (`dist/turn/index.{js,d.ts}`) and `./composition` (`dist/composition/index.{js,d.ts}`). No dependency change. |
| `tsconfig.json` | NodeNext, `rootDir src`, `outDir dist`, declarations, `include src/**/*.ts` | Unchanged |
| `src/index.ts`, `src/workflow.ts` | Legacy mission and Workflow exports | **Unchanged** |
| `src/context/assemble.ts` | Legacy `assembleContext(definition, mission)`; exact output asserted by `test/unit/admission.test.mjs` | **Unchanged.** The new CTX files sit beside it. |
| `src/tools/{dispatch,registry,typed-read}.ts` | Legacy static mission tools | **Unchanged.** The new file `src/tools/local-tool.ts` sits beside them. |
| `test/unit/*.test.mjs` | Import compiled `../../dist/...` | New tests follow the same convention |
| new `src/turn/ports.ts` | — | Record §3.2 types verbatim (with the M08 additions). Types only, from `ai`. |
| new `src/turn/control-tools.ts` | — | `SKILL_CONTROL_TOOLS`, the SKL versioned control-tool names shared by AGF-03 and AGF-04 |
| new `src/turn/index.ts` | — | `./turn` barrel: ports, CTX, manifest, discovery. Never imports `composition/{assemble,bindings,index}`, `tools/` or `skills/`. |
| new `src/context/assemble-model-context.ts`, `message-window.ts` | — | CTX §4. Pure, with no Node, I/O, `ai` runtime or Zod imports. Byte bounds via `TextEncoder`, which the Temporal sandbox provides. Refuse rather than truncate. Admits `error-json`/`error-text` outputs only for `recoverable`. |
| new `src/composition/manifest.ts`, `discovery.ts` | — | Serializable `AgentManifest`, structural validation and exposure-selection staging (CAP §3–4). Workflow-safe. |
| new `src/composition/assemble.ts`, `bindings.ts`, `index.ts` | — | `assembleAgent`, `resolveBindings` (identical-to-trusted-assembly check) and the `./composition` barrel. Node-side. |
| new `src/tools/local-tool.ts` | — | `bindLocalTool(descriptor, operation)`: a schema-only native `tool()` (no `execute`) plus a separate trusted invoke function. Zod strict input validation, an `AbortSignal`, and a private disposition sink recorded before projection. Classification into `ok`, `recoverable`, `denied`, `failed`, `cancelled` and `unknown`. |
| new `test/fixtures/local-tools/{research,editing,catalog}.mjs` | — | Synthetic operations, including the editing slot that binds facts only on applied or unknown effects (M04), and CAP's 10×10 + 1 stress catalog |
| new `test/unit/{local-tool,model-context,composition,turn-closure}.test.mjs` | — | See TASKS |
| `README.md` (package) | Purpose, exports, refusals | Add the two subpaths and their symbols |
