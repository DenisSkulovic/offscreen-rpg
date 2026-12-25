# Agent code mode | deferred design proposal

**State:** recorded 2026-12-04 by the [Wave IV central convergence](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/reviews/portfolio-convergence.md). **Unlaunched backlog candidate: not selected, designed, ready or commissioned.** No queue change, owner decision or successor Change exists. Reactivation requires an explicit owner launch through [work authority](../../../.agents/rules/decision-rights.md) and the [design method](../../../.agents/rules/design.md).

**Original Design and provenance:** [CAP-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-capabilities/E1-DRAFT.md) §5 Code Mode investigation (blob `4ecfe2c45b338507aba395b004b1722e14e6b928` at `cc7200fd7`); [TOOL-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-tools/E1-DRAFT.md) §1 exclusions (blob `37d0a836c3e6086a49ee471bf56fdb62515bc451` at `cc7200fd7`); convergence record at the commit that publishes it.

## Intended capability

Programmatic tool composition: model-generated programs calling typed allowlisted tool RPCs in an isolated executor (Dynamic Workers, OS-isolated process/container, or vetted WASM) with hard CPU/memory/time/output bounds and per-call TOOL admission and effect accounting.

**Native starting point (WIV-M03, 2026-12-04):** begin from the pinned `ai@7.0.183` mechanism before any bespoke design: native `experimental_toolCallers` (`Experimental_ToolCallerTool`) programmatic tool calling, and `toolSearch` with `toolDiscovery: 'conversation'`, evaluated against per-call TOOL admission, shared attempt accounting and an isolated executor. Experimental API: qualify the exact pin before use. Not commissioned.

## E1 boundary

Deferred entirely.

## Reason for deferral

Executors inspected lack proven hard limits in our runtime; new operational estate; benefits unmeasured for our workloads.

## Inherited constraints

Never run generated code in the API/Worker process; every underlying call individually admitted with stable effect identity; no ambient network, filesystem, env or credentials. Inherits unchanged: C01, H01, H02 ([Models](../../../packages/ai/models/REQUIREMENTS.md#required-behavior)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent security boundaries](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

## Dependencies

`advanced-tool-execution`, security review, executor selection.

## Reactivation trigger

Measured token/step cost from data-dependent loops over many admitted calls that parallel calls or domain batch operations cannot address.
