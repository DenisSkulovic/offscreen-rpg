# WR-E1-02 | task queue

Base SHA: `38b4a2da9d0a47f8569a687c596c25f5e05bb1d1`; recheck target before dispatch. Change state: Proposed, selected task: none. Contract: [application](../../../../../docs/technical/platform/agent-worker.md), [group](../README.md). Shared path lock: parent; serial T01–T03; separate worktrees for parallel Changes.

## T01 | Workspace and pure profile | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: current Core exports

May write: `apps/agent-worker/{package.json,tsconfig.json,src/workloads/storyteller/profile.ts,src/workloads/storyteller/workflow.ts,test/profile.test.mjs}`, root `pnpm-lock.yaml`

Must not write: legacy app, Agent Core, host package, root scripts/workspace overrides

Read: Core `src/index.ts`, `src/missions/{contracts,validate}.ts`, `src/runtime/execute.ts`; [canonical workload](../../../../../docs/technical/platform/agent-worker.md#fixed-synthetic-workload-and-build)

Algorithm: Private ESM workspace, extends existing Core TS convention rootDir src/dist; dependencies @offscreen/agent-core workspace:*, @temporalio/workflow/worker/activity 1.24.0, @temporalio/vercel-ai-sdk 2.0.0, @ai-sdk/provider 4.0.39; dev @offscreen/config, typescript 5.9.3/@types/node 22.20.3. Use exact seven-key plain-object profile check, typed denied invalid-mission, canonical mission ID helper, actual workflowInfo identity; static definition/empty capabilities/always-refuse dispatcher, then executeMission. No second loop. Profile module exports fixed names, `parseMission(raw): MissionV1|null`, `createMission(uuid,input)`, pure result validation. Build scripts `build: tsc && node dist/build-bundle.js`, `typecheck: tsc --noEmit`, `test: node --test test/*.test.mjs`; build script only complete T03. One importer update under parent, no global upgrades.

Test: focused profile fixture after build

Negative: maxSteps 2, extra keys, wrong UUID/definition, blank/oversize input, nonempty tools fail; exact output shape and limits

Stop: Core interface/pins disagree

Receipt: importer diff and pure contract test

## T02 | Native synthetic plugin | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T01

May write: `apps/agent-worker/src/models/synthetic.ts`, `test/synthetic.test.mjs`

Must not write: Core fixture imports, provider network adapters

Read: Core `test/fixtures/model.mjs::createLanguageModel/createFixturePlugin`, `src/context/assemble.ts`, `src/loop/generate.ts`; canonical workload

Algorithm: Construct v4 Provider + LanguageModel, system exact trusted text and one user text <=4096, no extra roles, tools or nontext, no supportedUrls. Return fixed text content, finishReason unified stop/raw undefined, deterministic finite synthetic usage (input/output total 0), warnings []; no hidden controls. `createSyntheticPlugin(observe?)` constructs AiSdkPlugin with refusing download, no MCP; model get activity identity using Context.current in daemon callback (build/replay never calls model). Optional observation sink only static bounded phases; observer failure must not change effect result. Test unsupported methods through installed configured plugin with fake activity context/valid native option shapes where needed, plus direct adapter checks; no registration removal.

Test: node --test test/synthetic.test.mjs after T03 compile

Negative: embedding/stream/download/nontext/wrong model/tool flags refuse; no outbound fetch or user-derived logs

Stop: exact installed plugin inventory differs or provider shape incompatible

Receipt: exact configured activities and focused PASS

## T03 | Plugin-aware prebuild | PLANNER-READY (subject to Change readiness)

DEPTH=PATCH

Requires: T01/T02

May write: `apps/agent-worker/src/build-bundle.ts`, `test/bundle.test.mjs`

Must not write: runtime fallback, new package, image or legacy source

Read: SDK bundleWorkflowCode pinned seam, offline design probe, app profile and synthetic exports

Algorithm: Bundle compiled Workflow entry using real AiSdkPlugin, instrument hook for test only. Store code bytes and version/hash JSON (format v1 with `bundleSha256` lowercase 64hex, exact package pins), atomic temp rename in dist; hash actual bytes. Resolve installed package versions through manifest traversal as specimen; reject wrong versions. Verify configureWorker/Replay preserve codePath and no workflowsPath; same plugin and converter settings at build/run/replay; no fixture closure or ignored forbidden modules. Build artifact contains no runtime environment secrets.

Test: PROOF root commands once

Negative: hook omitted, wrong hash/version, absent registration fail; runtime build is not accepted substitute

Stop: installed pinned plugin cannot compile app closure

Receipt: bundle receipt, graph/lockfile/test status
