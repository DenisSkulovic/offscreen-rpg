# AGF-02 | Tool binding, context assembly and agent composition

**State:** DONE at source scope 2026-12-05 (commissioned by the Wave IV construction launch). Group: [agent-foundation](../../../../open/agent-foundation/README.md). Source on `change/agf-02-tool-context-composition`; tests 62/62, typecheck, turn-closure PASS; Workflow bundle and native Temporal NOT RUN (AGF-06 D1); independent source acceptance rides the E1-A joint review.

**Authority:**

- [Ratified record](../../../../../designs/committee/foundation-wave-iv/portfolio-convergence.md): §3.2 (seam types, including the M08 `isCancelled`/`cancelled` additions and the M04 slot rule), §3.3 (source shape and two subpaths), §3.4.
- [TOOL E1](../../../../../designs/open/agent-tools/E1-DRAFT.md) §§4–8 plus its amendment.
- [CTX E1](../../../../../designs/open/agent-context/E1-DRAFT.md) §§4–8 plus its amendment.
- [CAP E1](../../../../../designs/open/agent-capabilities/E1-DRAFT.md) §§3–7 plus its amendment.

**One outcome.** `@offscreen/agents` gains the shared component functions that both hosts use, behind two curated subpaths:

- **`./turn` (Workflow-safe).** Seam types `StepRequest`, `StepObservation`, `ToolOutcome` and `TurnPorts`. CTX pure assembly: `assembleModelContext`, plus the history window and pairing in `message-window.ts`. CAP's `AgentManifest` type and validation, and exposure staging (`discovery.ts`).
- **`./composition` (Node-side).** `assembleAgent → {manifest, bindings}` and `resolveBindings(manifest, trustedScope)`. The latter refuses any manifest that is not identical to the trusted definition's assembly (WIV-M06 E1 rule). Also `bindLocalTool` and invocation with five-class outcomes plus `cancelled`.

**Synthetic fixtures.** The research and editing tool fixtures are `read_record_v1`, `search_records_v1`, `read_editable_v1` and `replace_label_v1`, plus CAP's 100-tool stress catalog.

**Not edited here.** Legacy exports `.` and `./workflow` and the legacy files. AGF-00 deletes them after this Change joins (record §13.4).

**Scale:**

- 5 tasks: T01; then T02 and T03 in parallel; T04 after T02; T05 last.
- About 16 paths under `packages/ai/agents/`.
- No new dependency. Zod and `ai` are already runtime dependencies here, but `./turn` imports `ai` **types only** and no Zod.

[Source map](SOURCE-MAP.md), [tasks](TASKS.md), [proof](PROOF.md).

**Downstream:** AGF-03 (composition barrel, `bindLocalTool`), AGF-04 (ports, CTX, CAP), AGF-05/06.
