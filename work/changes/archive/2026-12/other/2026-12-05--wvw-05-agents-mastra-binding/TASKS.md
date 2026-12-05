# WVW-05 | Tasks (PLANNED)

**Writes:** only `packages/ai/agents/**` (`src/tools/workspace-tools.ts`, `src/composition/index.ts`, `src/context/message-window.ts`, `test/**`, `README.md`). Never `package.json` dependency blocks.

## T01 | Binding and classification | PLANNER-READY

- **DEPTH:** high: effect identity and outcome classes.
- **Requires:** the custodian commit.
- **May write:** `src/tools/local-tool.ts` (the three extractions, the `LocalOperation` context parameter and the `custody` field only), `src/tools/workspace-tools.ts`, `src/composition/index.ts` (export only), `test/unit/workspace-tools.test.mjs`, `test/fixtures/mastra/**`.
- **Read:**
  - FND E2 §3 (sketch and classification table);
  - `src/tools/local-tool.ts:20–66` (`LocalToolBinding`, `InvocationContext`, `InvocationResult`, `LocalToolRefusal`);
  - `src/composition/assemble.ts:97–115` (descriptor from the Zod `inputSchema`);
  - Mastra `workspace/tools/types.d.ts` (`WorkspaceToolConfig`);
  - specimen `mastra-env.mjs` (`toAiSdk`).
- **Algorithm:**
  1. In `local-tool.ts`, extract `prevalidateRaw`, `parseJsonText` and `settleInvocation` (CHANGE), and add the optional fourth `context` parameter to `LocalOperation`. Rewrite `bindLocalTool` over them, with no behaviour change: run the existing `local-tool` tests before and after; their results must be identical.
  2. Add the optional `custody` field to `InvocationResult`.
  3. In `workspace-tools.ts`, build each Mastra binding as a `LocalToolBinding`:
     - `definition = tool({description, inputSchema: mastraSchema})`, schema-only with no `execute`;
     - `invoke` and `invokeText` follow CHANGE steps 1–6, and `custody` is set.
  4. `AuthorityDenied` is matched by `name === 'AuthorityDenied'` and a code-owned marker, so Agents never imports a domain package.
  5. Mastra's `PermissionError` is never classified as `denied`.
- **Test** (in-memory Mastra filesystem fixture and an observing stub provider, through `createLocalToolInvoker`):
  - every Mastra error type at the pin (FND-Q2);
  - an unknown raw key, an unsafe key, a duplicate key through `invokeText`, and an over-size input;
  - a defaulted field: `effectiveInput` differs from raw, and `intentSha256` is computed from raw and the pinned version;
  - the provider `toolCallId` is ignored for identity;
  - cancellation before commit (`cancelled`, effect none);
  - cancellation after commit (`cancelled`, effect applied, receipt kept);
  - a throw after commit (effect applied, not `unknown`);
  - output over `maxOutputBytes` after commit (`failed`/`projection-failed`, effect applied);
  - a local write operation receives `context.effectKey`.
- **Negative:** `apply_patch` is absent; no host path appears; the `bindLocalTool` suite is unchanged.
- **Stop:**
  - Mastra does not honour `context.workspace` at 1.82.0 (PD-8);
  - Mastra's input schema is not a Zod 4 schema accepted by `z.toJSONSchema` (`assemble.ts:97–115`).
- **Receipt.**

## T02 | Skill bindings | PLANNER-READY

- **Requires:** T01.
- **May write:** same file and test.
- **Read:** FND E2 §2 skills row; Mastra `skills/tools.d.ts`.
- **Algorithm:** `createSkillTools(workspace.skills)` → `skill` and `skill_read` bindings, both of kind read.
- **Test:** an `InMemoryBlobStore` + `CompositeVersionedSkillSource` fixture; `skill` and `skill_read` serve the pinned bytes.
- **Negative:** no `skill_search`.
- **Stop.**

## T03 | Ceilings and closure | PLANNER-READY

- **Requires:** none.
- **May write:** `src/context/message-window.ts` (constants only), `test/unit/model-context.test.mjs`, `test/unit/turn-closure.test.mjs`.
- **Read:** `message-window.ts:29–70`; `model-context.test.mjs:176–196`.
- **Algorithm:**
  - Change the constants.
  - Rewrite the boundary assertions so they derive from `CONTEXT_CAPS` rather than literals (1024/4096).
  - Add the `@mastra/` ban.
- **Test:** the existing suite.
- **Negative:** `resolveCaps` still refuses raising.
- **Stop:** a test asserts semantics beyond the numbers.

## T04 | Writer-sized descriptor check and docs | PLANNER-READY

- **Requires:** T01–T03.
- **May write:** `README.md`, `test/unit/workspace-tools.test.mjs`.
- **Algorithm:** assemble a manifest with the six Mastra file tools and the two skill tools, using their real descriptors (R1-11; the five Offscreen tools are measured in WVW-08 T02). Assert that assembly succeeds, and record the exact descriptor bytes in the receipt (R1-11). No ceiling is raised.
- **Stop:** assembly refuses them. Report it; do not change discovery, which WVW-06 removes.
- **Receipt.**
