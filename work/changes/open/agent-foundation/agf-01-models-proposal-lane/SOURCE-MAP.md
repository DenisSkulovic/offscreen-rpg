# AGF-01 | Source map

Observed at `main` `083c20c13`. Rows marked *(EG-1)* name LLM-D01-01's **planned** postconditions ([its source map](../../../archive/2026-12/other/2026-12-04--llm-d01-01-native-generation-policy/SOURCE-MAP.md)), not current source.

**At readiness, after EG-1:** record the landed symbol names, the owner/observer union and the disposition port, then rewrite T01's exact anchors. If the landed owner type cannot run several logical steps without reopening, AGF-01 returns to the planner. Never reopen or close-and-reopen the operation.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/ai/models/package.json` | ESM; `build`, `test` (`node --test test/unit/*.test.mjs` on `dist`), `typecheck:openrouter`, `test:openrouter` (`timeout … unshare --user --map-root-user --net -- env -i node --test …`). Dev `ai@7.0.183`, `@openrouter/ai-sdk-provider@3.1.0`. | Add scripts `typecheck:proposal` and `test:proposal`, with the same isolation, a 180 s bound and the file `test/integration/proposal-lane.test.ts`. No dependency change. |
| `packages/ai/models/src/index.ts` | Route, bounds and observation helpers only | **Unchanged** here; deleted by AGF-00 T03 if the owner chooses D2 |
| `src/execution/execute-generation.ts` *(EG-1)* | Private owner loop: absolute deadline, independent logical/physical/quantity caps, owner versus observer, outcome union, modeled disposition port; imports no `ai`. | **Modified, additively.** From the fresh-open owner branch only, expose a lexical owner-bound step function plus a single owner close. The step function takes structural `instructions`, `messages`, a frozen schema-only tool description set, `stepId`, `logicalAttemptId`, `finalOnly`, `terminal` and remaining shared limits, and returns a `StepObservation`. It reuses the same caps, attempt and physical ordinals, deadline and disposition port. Observers never receive the step function. |
| `test/integration/openrouter-adapter.test.ts` | 15 isolated cases; offline guard (single `lo`, empty env), global fetch sentinel, injected fixture fetch | Unchanged. Its guard is copied, not imported. |
| `test/integration/generation-policy.test.ts` *(EG-1)* | Native compositions of the direct lane | Unchanged |
| new `test/integration/proposal-lane.test.ts` | — | Native composition: `generateText({ model, instructions, messages, tools, toolChoice, stopWhen: isStepCount(1), maxRetries: 0, abortSignal })`, OpenRouter adapter with an injected fixture fetch, and an independent typed `LanguageModelV4`. Imports the lane from `../../dist/execution/execute-generation.js`. |
| new `test/unit/proposal-lane.test.mjs` | Unit convention: compiled `../../dist/...` | Table-driven fake model and clock |
| `tsconfig.openrouter-test.json` pattern | `noEmit`, explicit include | New `tsconfig.proposal-test.json` including the one new integration file |
| `README.md`, `CONTRACT.md` | Realization rows | Add a private-lane row, marked NOT RUN beyond what passes |
