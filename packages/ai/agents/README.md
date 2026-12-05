# Agents

`@offscreen/agents` is the Wave IV E1 agent foundation: one lightweight, generic harness over native AI SDK types and ordinary TypeScript composition. It has no root export. The only public subpaths are `./turn` (Workflow-safe) and `./composition` (Node only). The earlier mission engine was retired by AGF-00 (history: [Agents technical contract](../../../docs/technical/platform/agent-core.md#retired-legacy-mission-engine-agf-00) and its pinned pre-retirement revision). This package does not own story fiction, storage adapters, billing, or provider wire protocols. Selected meaning stays in the [Agents technical contract](../../../docs/technical/platform/agent-core.md#wave-iv-e1-selected-agent-foundation-owner-ratified-2026-12-04) and the [package map](../../README.md).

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

## Build and test

`pnpm --filter @offscreen/agents build`, `typecheck` and `test` (`node --test test/unit/*.test.mjs`) are the source gate. Tests import the compiled `dist/`, so run `rm -rf dist && pnpm build` first after deletions. Fixtures live under `test/fixtures/` and are not a public export.

## Limits still in force

Provider-free, in-process and scripted-port proof only. The Workflow bundle, native Temporal behavior, a real Models lane and any funded or durable workload are NOT RUN and held by C01/H01/H02 (see the Wave IV E1 contract). All numeric turn limits are fixture limits, not production policy.
