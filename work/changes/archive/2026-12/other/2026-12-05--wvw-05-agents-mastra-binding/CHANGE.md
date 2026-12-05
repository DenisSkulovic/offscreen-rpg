# WVW-05 | Agents: Mastra tool and skill binding, writer-sized context ceilings

**State: DONE at source scope 2026-12-05 (owner commission).** [Group](../../../../open/wave-v-writer/README.md). Source on `change/wvw-05-agents-mastra-binding` (4696ec4f6, 294495884). Agents tests 121/0, typecheck clean; Models test 120/0 and test:agent-turn 48/0 after build. Real Mastra descriptors: 9,495 bytes. Workflow-bundle exclusion of Mastra held for step 5. No native gate in this Change. Deviation accepted: Mastra-internal refusals before any provider write are known no-effect via write-entry tracking.

**Outcome.** A new `packages/ai/agents/src/tools/workspace-tools.ts`, exported through `./composition` and Node-only. It provides:

- **`workspaceToolBindings(baseWorkspace, {readTracker, resolveWorkspace, tools})`** returns `LocalToolBinding[]` for the Mastra `read_file`, `write_file`, `edit_file`, `list_files`, `delete` and `grep` tools, renamed to plain names.
  - Tools are created via `createWorkspaceTools(base, {readTracker, tools: {…}})` with `requireReadBeforeWrite: true`.
  - `apply_patch`, `search`, `mkdir`, `file_stat` and `ast_edit` are `enabled: false`.
- **`skillToolBindings(workspace)`** returns bindings for Mastra `skill` and `skill_read` via `createSkillTools`. `skill_search` is off (STO-E2-D2 fixed set).
- **One invocation contract: the existing `LocalToolBinding`** (`local-tool.ts:46–66`). No new envelope.
  - **Interface.** Every Mastra binding implements `{name, kind, definition, invoke(input, context), invokeText(text, context)}` and is registered through the existing `createLocalToolInvoker`.
  - **Context.** `context` is the existing `InvocationContext {effectKey, signal}`. `effectKey` is code-owned (it comes from `runTurn`) and is the effect identity; the provider's `toolCallId` is never used.
- **Shared primitives, extracted from `local-tool.ts` and not re-implemented:**
  - `prevalidateRaw(raw, maxInputBytes)`: abort check, unsafe keys (`__proto__`, `prototype`, `constructor`), JSON byte size;
  - `parseJsonText(text, maxInputBytes)`: the `2 × maxInputBytes` text bound, duplicate-key refusal, JSON parse;
  - `settleInvocation({isWrite, signal, effectKey, run, project})`: the post-validation half (`:192–252`), unchanged in behaviour.

  `bindLocalTool` is rewritten to call these three. Its behaviour, error codes and existing tests stay unchanged.
- **`LocalOperation` gains the existing context.** The signature becomes `(input, signal, observe, context)`. The fourth parameter is additive; existing operations ignore it. Local **write** operations (`move_file`, `discard_change`, and later `submit_proposal`) read `context.effectKey` for their receipts.
- **Per-call behaviour of a Mastra binding** (amendment A):
  1. `invokeText` → `parseJsonText`; `invoke` → `prevalidateRaw`;
  2. refuse a raw top-level key that is not in the Mastra schema's shape (`unknown-key`, recoverable, no effect);
  3. parse with Mastra's own schema. Native defaults apply; a failure is recoverable;
  4. compute `intentSha256 = sha256(canonical JSON {tool: name, toolVersion: '@mastra/core@1.82.0', raw})`. The canonical form is sorted keys with no whitespace, and `raw` is the raw input, not the effective one;
  5. resolve the per-invocation `Workspace` via `resolveWorkspace({effectKey, toolName, intentSha256, observe})` (PD-8);
  6. `settleInvocation` with `run = (observe) => tool.execute(effective, {workspace, abortSignal: signal})`. Mastra error classes map to refusal codes only after the provider has observed `known-no-effect`.
- **Custody.** `InvocationResult` gains an optional `custody: {rawInputSha256, effectiveInput, toolVersion, intentSha256}`. Mastra bindings always set it. The raw input already travels in the proposed call. The consumer's `invokeTool` adapter keeps custody with the step record (Story Play, WVW-08); `runTurn` is unchanged.
- **Intent digest for strict local tools.** `intentSha256 = sha256(canonical JSON {tool: name, toolVersion: <code constant>, raw})`, where raw equals effective.
- **Bounds.**
  - Input: the binding's `maxInputBytes` (a writer policy value, for example 256 KiB for `write_file`).
  - Output: Mastra `maxOutputTokens`, plus `maxOutputBytes`, enforced by `settleInvocation`'s projection step.

**Context ceilings (PD-4).** Raise the `CONTEXT_CAPS` values in `message-window.ts:29–34`:

| Cap | New value |
| --- | --- |
| `instructionsBytes` | 64 KiB |
| `missionInputBytes` | 96 KiB |
| `callInputBytes` | 256 KiB |
| `resultBytes` | 256 KiB |
| `initialBytes` | 256 KiB |
| `stepBytes` | 2 MiB |
| `messages` | 512 |
| `parts` | 1024 |
| `jsonDepth` | 16 |
| `jsonNodes` | 4096 |

- The override semantics stay unchanged: `resolveCaps` only lowers.
- **Why:** the writer prompt (profile ≤ 8 KiB + direction + workspace instructions + skills catalog + at-hand list) and multi-KB reads and writes exceed the current 4 KiB/1 KiB values.
- These are parameters, not mechanism (agent-core.md:58: fixture limits are not architecture). The numbers are open to reviewer challenge.

**Descriptor measurement (R1-11).** T04 measures the real Mastra file and skill descriptors and reports their bytes. No ceiling is raised: S-1 removes the discovery ceiling in WVW-06, and the WVW-08 writer admission counts descriptors.

**Turn-closure exclusion.** Add `@mastra/` to the forbidden runtime specifiers in `test/unit/turn-closure.test.mjs:54`.

**Not in scope:**

- deleting the skills runtime (WVW-06);
- any change to `run-turn.ts`, `discovery.ts` or `assemble.ts` (FND §5a candidates stay as they are);
- Workflow or Temporal use.

**Authority.** [FND E2](../../../../../designs/open/foundation-integration/E2-CONSOLIDATED.md) §2–§3, FND-E2-D1/D2. Amended [agent-core](../../../../../../docs/technical/platform/agent-core.md) (tool-schema clause, skills clause).



[TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).
