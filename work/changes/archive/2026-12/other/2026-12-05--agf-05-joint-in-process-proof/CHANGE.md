# AGF-05 | Joint E1-A in-process proof

**State:** DONE at source scope 2026-12-05 (Wave IV commission). Joint in-process agent turn proven offline through the real lane and pinned OpenRouter adapter. Finding open for AGF-06/E1-B: CTX refuses OpenRouter providerOptions on tool-call parts (fixture strips; raw refusal pinned). Native/funded NOT RUN.

**Authority:**

- [Ratified record](../../../../../designs/committee/foundation-wave-iv/portfolio-convergence.md) §5 E1-A.
- [AGT E1](../../../../../designs/open/agent-execution/E1-DRAFT.md) §7 and §9b, "One joint proof route" and "Joint execution cases".
- CTX G-CTX-06.

**One outcome.** One test file is the single joint composition root. `packages/ai/models/test/integration/agent-turn.test.ts`:

- composes `runTurn` from `@offscreen/agents/turn`;
- builds the two synthetic agents with `assembleAgent` and `resolveBindings` from `@offscreen/agents/composition` (research and editing, each with base plus environment attachments and skills);
- binds the actual private Models proposal lane (AGF-01) as `generateStep`;
- binds the TOOL invoke as `invokeTool`, closed over the owner's `AbortSignal`.

It runs in the existing no-egress isolation: an injected fixture fetch through the real OpenRouter adapter, plus a second typed `LanguageModelV4`.

Cases covered:

- the AGT §9b scenarios (research with skill, editing with skill, discovery stress, early completion and hard stop, failure/admission matrix);
- the record §5 additions: stale-revision recovery, a structured terminal object, and directory digest = in-memory digest.

Fixture Usage is the contract-faithful modeled disposition port. It is **not** money evidence.

**Scale:**

- 3 serial tasks and about 6 paths under `packages/ai/models/`. No manifest dependency or lockfile edit.
- Dev-only `@offscreen/agents: workspace:*` in Models `devDependencies`. Agents gains no edge to Models.

[Source map](SOURCE-MAP.md), [tasks](TASKS.md), [proof](PROOF.md).

**Completes E1-A source proof.** E1-A design acceptance stays with the owner and the group.
