# WVW-05 | Tasks (PLANNED)

**Writes:** only `packages/ai/agents/**` (`src/tools/workspace-tools.ts`, `src/composition/index.ts`, `src/context/message-window.ts`, `test/**`, `README.md`). Never `package.json` dependency blocks.

## T01 | Binding and classification | PLANNER-READY

- **DEPTH:** high: effect identity and outcome classes.
- **Requires:** the custodian commit.
- **May write:** `src/tools/local-tool.ts` (extract `settleInvocation` only; R1-6), `src/tools/workspace-tools.ts`, `src/composition/index.ts` (export only), `test/unit/workspace-tools.test.mjs`, `test/fixtures/mastra/**`.
- **Read:**
  - FND E2 §3 (sketch and classification table);
  - `src/tools/local-tool.ts:20–66` (`LocalToolBinding`, `InvocationContext`, `InvocationResult`, `LocalToolRefusal`);
  - `src/composition/assemble.ts:97–115` (descriptor from the Zod `inputSchema`);
  - Mastra `workspace/tools/types.d.ts` (`WorkspaceToolConfig`);
  - specimen `mastra-env.mjs` (`toAiSdk`).
- **Algorithm:**
  - `definition = tool({description, inputSchema})`, schema-only with no `execute`.
  - `invoke`:
    1. check the raw keys against the schema's shape, and refuse extras as `recoverable`;
    2. `safeParse`; a failure is `recoverable`;
    3. compute the sha;
    4. resolve the workspace;
    5. execute;
    6. classify.
  - `AuthorityDenied` is matched by `name === 'AuthorityDenied'` and a code-owned marker, so Agents never imports a domain package.
  - Mastra error classes map to recoverable, except that its `PermissionError` is never `denied`.
  - Any other throw from a write tool → `unknown`, with `recoveryRef = effectKey`. From a read tool → `failed`.
  - Write `kind` for `write_file`, `edit_file` and `delete`.
- **Test:** with an in-memory Mastra filesystem fixture, cover every Mastra error type at the pin (FND-Q2), an extra key, the raw and effective record, and that the provider `toolCallId` is ignored for identity.
- **Negative:** `apply_patch` is absent; no host path appears.
- **Stop:** Mastra does not honour `context.workspace` at 1.82.0 (PD-8).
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
