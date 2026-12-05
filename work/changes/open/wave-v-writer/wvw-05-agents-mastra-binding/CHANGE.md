# WVW-05 | Agents: Mastra tool and skill binding, writer-sized context ceilings

**State: PLANNED. Not commissioned and not reviewed.** [Group](../README.md). Branch `change/wvw-05-agents-mastra-binding`. Requires only the custodian commit (`@mastra/core` `catalog:` in `packages/ai/agents`).

**Outcome.** A new `packages/ai/agents/src/tools/workspace-tools.ts`, exported through `./composition` and Node-only. It provides:

- **`workspaceToolBindings(baseWorkspace, {readTracker, resolveWorkspace, tools})`** returns `LocalToolBinding[]` for the Mastra `read_file`, `write_file`, `edit_file`, `list_files`, `delete` and `grep` tools, renamed to plain names.
  - Tools are created via `createWorkspaceTools(base, {readTracker, tools: {…}})` with `requireReadBeforeWrite: true`.
  - `apply_patch`, `search`, `mkdir`, `file_stat` and `ast_edit` are `enabled: false`.
- **`skillToolBindings(workspace)`** returns bindings for Mastra `skill` and `skill_read` via `createSkillTools`. `skill_search` is off (STO-E2-D2 fixed set).
- **Per-call behaviour of each binding:**
  - refuse unknown keys against the raw input;
  - parse the effective input with Mastra's schema;
  - compute `rawInputSha256`;
  - resolve the per-invocation `Workspace` via `resolveWorkspace({effectKey, toolName, rawInputSha256})` (PD-8);
  - call `tool.execute(effective, {workspace, toolCallId: effectKey, abortSignal})`;
  - call `settleInvocation`, the post-validation half extracted from `bindLocalTool`, so outcome and effect classification come from the provider's `observe` facts (R1-6 as corrected in R2). Mastra error classes map only to refusal codes;
  - record the private disposition `{raw input, effective input, rawInputSha256, toolVersion: '@mastra/core@1.82.0'}`.
- **Bounds.** Output is bounded by `maxOutputTokens` plus a byte check against the context `resultBytes`.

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

**Turn-closure exclusion.** Add `@mastra/` to the forbidden runtime specifiers in `test/unit/turn-closure.test.mjs:54`.

**Not in scope:**

- deleting the skills runtime (WVW-06);
- any change to `run-turn.ts`, `discovery.ts` or `assemble.ts` (FND §5a candidates stay as they are);
- Workflow or Temporal use.

**Authority.** [FND E2](../../../../designs/open/foundation-integration/E2-CONSOLIDATED.md) §2–§3, FND-E2-D1/D2. Amended [agent-core](../../../../../docs/technical/platform/agent-core.md) (tool-schema clause, skills clause).


## R1 corrections

These bind over any conflicting text above; the contracts are in the [group README](../README.md#review-corrections-r1-independent-audit-of-6bec7e47f-2026-12-05).

- **R1-6:**
  - extract `settleInvocation` from `bindLocalTool` (`local-tool.ts:192–252`), keeping its suite unchanged; Mastra bindings call it after amendment-A validation, never the strict-object check;
  - pass `observe` to `resolveWorkspace`;
  - prove cancellation before and after commit, a throw after commit, and output over the limit after commit, through the real invoker.
- **R1-11:** T04 measures the real descriptors, not stubs. It reports them; no descriptor ceiling is raised, because S-1 removes the discovery ceiling in WVW-06 and the writer admission (WVW-08) counts descriptors.

[TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).
