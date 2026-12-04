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

## Refresh at the landed APIs (coordinator, 2026-12-05, integration head after AGF-01)

AGF-01, AGF-02, AGF-03, AGF-04 and AGF-00 T01/T02 are joined. These replace the planned shapes above.

| Consumed | Landed fact |
| --- | --- |
| `@offscreen/agents/composition` | `assembleAgent(AssembleInput) -> {ok:true, manifest, bindings} | {ok:false, code, detail}` (results, not throws). `resolveBindings(manifest, trustedInput)` takes the trusted `AssembleInput`, re-assembles and requires canonical equality (`manifest-mismatch`). `AgentBindings = {names, toolsFor(exposure) -> schema-only tools, invoke(name, input, InvocationContext{effectKey, signal}) -> InvocationResult}`. `bindLocalTool`, `createLocalToolInvoker`, `LocalToolRefusal`. Skills: `prepareSkillBundle`, `createSkillArtifactSource`, `createDirectorySkillSource`, `skillTools({source, eligible, maxResultBytes?}) -> {bindings, summaries, preflight, commit, release, activeRefs}` (the caller `commit`s a pending load on success and `release`s it on failure or cancellation). |
| `@offscreen/agents/turn` | `runTurn(definition: {manifest, instructions, hostProcedures?, caps?}, admitted: {taskId, runId, turnId, mission, userInput, overview?, scopeRef, historyOmitted?, completedTurns?, limits}, ports: TurnPorts) -> TurnOutcome`. `fixtureTurnLimits(deadlineAt)` (4 steps, 4 attempts, 2 calls/step), `resolveTurnLimits`. `select_tool_group_v1` is handled inside the core and **never reaches `invokeTool`**. `effectKey` is `${turnId}:e${ordinal}`. Outcome is the closed 18-code set. `StepObservation.proposals` carries `responseMessages`. The core has no token usage input (fixed remaining fields). |
| AGF-04 fixture | `test/fixtures/scripted-ports.mjs` exports `RESEARCH_SCENARIO` and scripted-port builders in the **Agents** package; they are test fixtures, not public. AGF-05 does not import them (no deep import); it uses its own scripted native model frames. |
| Lane (`dist/execution/execute-generation.js`) | `openProposalLane(taskId, policy, ports, executor, signal) -> {kind:'owner', operationId, step(request), close()}` or observation-only/terminal denied; `stepOperation(operationId, executor, request, policy, ports, signal)`. Ports: `Pick<GenerationPorts,...>` plus `selectTools(exposure)`, `outputSpec?`, `bindStep`, `settleAttempt(LaneAttempt, LaneObservation)`, `invokeNative`. Port contract items 1-11 in the AGF-01 source map are the fixture port's specification. A `step` result maps directly to `StepObservation` (structural match). |
| Native helper | `test/integration/proposal-lane/native.ts` (AGF-01) holds the usage-to-quantity mapping; AGF-05 `fixtures.ts` imports it by relative path (same package) so there is one mapping. |
| Skills specimens | `packages/ai/agents/test/fixtures/skills/{evidence-review,scoped-revision}` read as bytes at runtime from a fixed repository-relative path (read-only `fs`, not an import). |

**Port adapter shape.** `TurnPorts.generateStep(request)` calls the owner's `step`; `invokeTool` dispatches skill-control tools to `skillTools` bindings and everything else to `bindings.invoke`, with `commit`/`release` of pending skill loads by outcome. The fixture Usage port is the contract-faithful modeled port (items 1-11), never money evidence.

**Obligations this Change must discharge from earlier gates:** exactly one POST per logical step; no internal SDK retry (port contract item 9); a closed owner refuses steps; the research scenario's step-1 skill load and step-2 read follow the AGT §9b counts. Agents build must precede the Models typecheck (both dists).
