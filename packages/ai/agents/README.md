# Agent Core

`@offscreen/agents` is the retained E1 grouped workspace for legacy generic mission contracts and Workflow-safe execution. [AI-D01](../../../docs/technical/platform/agent-core.md#selected-boundary) selects native SDK composition in new domain consumers rather than a replacement universal agent engine. All existing contracts, histories and source stay until H01 custody closure; no new production start, Workflow/Worker activation or retirement is selected. Selected meaning stays in the [Agent Core technical contract](../../../docs/technical/platform/agent-core.md#concrete-mission-contract) and the [package map](../../README.md). This package does not own story fiction, storage adapters, billing, or provider wire protocols.

## Wave IV E1 foundation subpaths (AGF-02)

Two new curated subpaths sit beside the legacy root and `./workflow` exports, which AGF-00 deletes. No dependency changed.

| Subpath | Safe in | Contents |
| --- | --- | --- |
| `./turn` | Temporal Workflow and Node | Seam types `StepRequest`, `StepObservation`, `ToolOutcome`, `TurnPorts`; `SKILL_CONTROL_TOOLS`; CTX `assembleModelContext`, `buildToolResultMessage`, `CONTEXT_CAPS`; CAP `validateManifest`, `AgentManifest` types, `planExposure`, `stageSelection`, `SELECT_TOOL_GROUP`. Imports `ai` as types only and never Zod, Node built-ins, `yaml` or `@temporalio/*`. `test/unit/turn-closure.test.mjs` walks the compiled closure and enforces this. |
| `./composition` | Node only | `assembleAgent`, `resolveBindings(manifest, trustedInput)`, `bindLocalTool`, `createLocalToolInvoker`, `LocalToolRefusal`. |

Refusals are returned values, not thrown: context and manifest functions return `{ok:false, code}`; a refused model context is never truncated. `resolveBindings` rebuilds bindings only when the carried manifest is identical to the trusted assembly, otherwise `manifest-mismatch`. A local tool is a schema-only native `tool()` with no `execute`; its trusted invoke path classifies outcomes into `ok`, `recoverable`, `denied`, `failed`, `cancelled` and `unknown`, and never classifies an unknown error as a known no-effect. Offline only: the Workflow bundle and native Temporal behavior are NOT RUN here (AGF-06 D1).

### Turn core (AGF-04, `./turn`, Workflow-safe)

`runTurn(definition, admitted, ports)` is the host-neutral loop over `TurnPorts`; the in-process and Workflow hosts supply the ports. Per step it assembles bounded context, exposes the manifest's tools (staged groups apply from the next step), and validates the whole proposal batch before any tool runs: over-limit, unknown or hidden name, `load_skill_v1` with any companion call, or an empty batch is refused with zero `invokeTool` calls. Attempts are reserved for the whole batch and never refunded. The last step is a final-only step with no tools (also forced when attempts or the deadline reserve run out, and after a text stop under `terminal: 'object'`). Sticky stops: an `unknown` tool outcome keeps its recovery reference and stops generation; `denied` stops. Cancellation and the deadline are checked before every step and tool start; an earlier fault is never overwritten by later text or a late cancellation. The outcome is a closed set of 18 codes over the states `completed`, `denied`, `limit-reached`, `cancelled` and `failed`; `completed` needs no unresolved effect and settled cleanup. All numeric limits (`fixtureTurnLimits`: 4 steps, 4 tool attempts, 2 calls per step, ...) are **fixture limits**, not production policy. `select_tool_group_v1` is handled inside the core and never reaches `invokeTool`. Scripted-port unit proof only; Workflow and native behavior are NOT RUN.
### Portable Agent Skills (AGF-03, `./composition`, Node only)

`prepareSkillBundle` validates a bytes-based Agent Skill (`SKILL.md` plus bounded resources) under a strict profile: fatal UTF-8, no BOM, NUL, bare CR, YAML directive, anchor, merge key, duplicate or unknown key, or non-string metadata, and fixed ceilings (8 bundles, 64 KiB `SKILL.md`, 32 files, 256 KiB per bundle, 32 KiB per resource, 4 path segments). The digest covers the file set and is independent of file order. `createDirectorySkillSource` reads a directory into the same bytes and refuses symlinks, special files and hard-link aliases; its digest equals the in-memory digest. `skillTools` binds the two control tools named by `SKILL_CONTROL_TOOLS`: `load_skill_v1` must be the only call in a batch, a repeat load is a no-op acknowledgement with no second body, at most 2 skills are active, and a read outside an active bundle returns the same `not-available`. `allowed-tools` is inert text and never changes exposed tools. Refusals are returned values. The caller must `release` a pending load that fails or is cancelled. Native and Workflow behavior is NOT RUN here.

## Current source

The public root export is serializable `AgentDefinitionV1`, `MissionV1`, and `MissionOutcomeV1` plus `missionWorkflowId`, which returns `agent-core-e1-${missionId}`. There is no Worker, client, or model import in that closure. `src/workflow.ts` exports `executeMission` and the trusted binding types. It runs one `generateText` call through `TemporalLanguageModel` (`maximumAttempts: 1`, 10s start-to-close, 2s heartbeat, wait-for-cancellation). Sticky denial, tool failure, and unfinished calls stop further generation. Cancellation is rethrown. The Workflow log records the workflow id and terminal counts only. The former `verification/qualification.mjs` harness is historical and was retired; retained test fixtures remain under `test/fixtures/`. Its bounded native dev result is recorded below under Limits still in force; this is not a production mission consumer.

Internal admission is `admitMission` and `assembleContext`. `createMissionLedger` / `resolveOutcome` keep a per-run step and tool budget: denial outranks limit, then failure, then a normal nonempty stop. These modules do not import Temporal or the AI SDK. Requested tools are copied and never expanded. The fixture envelope is 1–3 steps, 2 tool attempts, and 4096 UTF-16 code units of instructions or input.

`selectCapabilities` returns only names present in the static binding list, in request order. Duplicate or illegal registry names throw `invalid-registry`. A name outside that list throws `tool-not-allowed`. `validateToolInput` rejects non-JSON and arguments over 1024 UTF-16 code units before schema parsing. `createSdkTools` builds SDK tools only for that selected list. It denies a bad argument, reserves a tool attempt before dispatch, and records `tool-failed` when the synthetic Activity result is not a string of at most 4096 units. Cancellation is not recorded as an ordinary failure. There is no dynamic function lookup and no real tool.

`pnpm --filter @offscreen/agents build` and `typecheck` compile `src`. `pnpm --filter @offscreen/agents exec tsc -p tsconfig.test.json` checks the test Workflow adapter (`test/fixtures/mission.workflow.ts`). Offline discovery:

| Area | Path | Discovery |
| --- | --- | --- |
| Unit | `test/unit/*.test.mjs` | `pnpm test` |
| Integration (offline harness) | `test/integration/*.test.mjs` | `pnpm test` |
| Native qualification consumers | `verification/*.mjs`, `test/fixtures/mission.workflow.ts` | Not in `pnpm test`; joint runner only |

`test` runs `node --test test/unit/*.test.mjs` and must stay offline: it does not set `E1_QUALIFY`, a Temporal address, or credentials. The native `qualify` runner was retired (DB-D01 R1). Test fixtures live under `test/fixtures/` and are not a public export. They provide two immutable definitions, a conversation-driven `e1-synthetic` model, and a guarded synthetic tool Activity. The host passes that plugin's rejecting download hook to `AiSdkPlugin` and does not configure MCP. Offline package build, typecheck, the test tsconfig, and `test` are the source gate. These offline gates do not establish native behavior; the later DE-E1-03 receipt below is the bounded native proof.

## Durable Execution E1 integration (rehosted, source only)

The native Temporal qualification suite (`verification/`) was retired (DB-D01 R2); test fixtures remain for unit tests.

DE-E1-AR-M01 (Medium, nonblocking): preserve existing history-schedule and no-second-generation-tool assertions, and explicitly prove initial/final native Run ID equality, exactly two physical model starts and one completed physical tool across both Worker generations in the replacement scenario. The rehosted replacement scenario asserts those exact physical counts and run-id equality in source and fake-host tests; the subsequent native run observed them at the bounded scope below. DE-E1-AR-M02 observation completeness remains with the [telemetry owner](../../../docs/technical/observability/telemetry-and-diagnostics.md#durable-execution-e1-qualification-traces). Retain the original acceptance gaps except where the exact subsequent native receipt closes them; no silent waiver.

## Limits still in force

One synthetic text model, static fixture tools, and retained Temporal history only. No production consumer, real provider, SQL, or package move. Future gates are the [intentionally limited resolution](../../../docs/technical/platform/agent-core.md#intentionally-limited-resolution-and-future-gates) table. Medium findings AC-M01 through AC-M04 stay with their named owners in that contract.

Status: build, typecheck, test tsconfig and the offline `test` suite are the source gate (DE-E1-02). Native qualification PASSED 2026-11-29 at `7da9ad3de205122207d997f3954433717cbd89d6` ([evidence](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/evidence/runs/2026-11-29-durable-execution-e1.md)): all 29 maintained cases including replay (zero observations) and fresh-Worker recovery (same run, two physical model starts, one completed tool, no second-generation tool, M01), traces for `researcher-tool` (5) and `fresh-worker` (8) verified exactly in Tempo. Exact-run result handles with `followRuns: false` (M03). Graceful Worker replacement only; hard crash, server failover, exactly-once external effects and the historical full security/license qualification remain unproven.
