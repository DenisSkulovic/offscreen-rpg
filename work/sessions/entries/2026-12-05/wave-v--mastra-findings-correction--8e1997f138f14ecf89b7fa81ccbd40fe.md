# Wave V | Mastra findings correction and integrated specimen brief (2026-12-05, Claude Code)

**Supersedes in part:** [mastra-native-receipt](wave-v--mastra-native-receipt--c2f17d2830ab4938ba6e89704b0dd0dc.md), "Decision state". The receipt and observations in that entry still stand.

## Owner input

The owner relayed a ChatGPT review and approved its reply. Its points:

- **The first-pass comparison was circular.** It treated architecture choices as product requirements: Temporal, one Activity per step, the custom loop, the five-class outcome protocol, a self-built Workspace. Failing to reproduce our design is not a framework failure.
- **Fixable defaults must not be weighted like fundamental limits.** These include hidden retries, child-context inheritance and telemetry.
- **Rejecting Mastra would not vindicate our designs.** Our own mechanisms still need independent challenge.
- **Safe handling of an ambiguous effect is distinct from guaranteed recovery of its result.** No runtime, Temporal included, removes the window between a provider accepting a request and our application recording the outcome.
- **The next step is one integrated miniature Storyteller comparison.** It pits minimal Mastra-first against minimal direct AI SDK on identical outcomes. Shared business logic isolates the execution approach. Three recovery classes are compared. Mastra is tried inside existing Temporal before any second engine is considered, and per-step Activity granularity is challenged. Code and operations are measured by category.
- **Stop at the brief.** No large implementation. The owner selects the scope.

## Decision state

**Agreed (owner):** the corrections above. The first-pass recommendation C′ ("keep everything, rename tools") is **withdrawn**.

**Open:** which direction to take. Current qualitative standing:

| Direction                                                           | Standing              |
| ------------------------------------------------------------------- | --------------------- |
| Complete native Mastra adoption                                     | Weak                  |
| Mastra execution with application-owned boundaries, inside Temporal | Important, unresolved |
| Selective reuse                                                     | Credible              |
| Simplified direct AI SDK                                            | Credible              |

**Proposed, pending owner scope selection:** [INTEGRATED-SPECIMEN-BRIEF](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--domain-capabilities/walkthroughs/prototypes/mastra-reuse/INTEGRATED-SPECIMEN-BRIEF.md).

## Actions

[FINDINGS](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--domain-capabilities/walkthroughs/prototypes/mastra-reuse/FINDINGS.md) now carries:

- A correction banner.
- Revised §3 verdicts for the loop, durability, tool outcome, delegation and context rows.
- New §4: essential outcomes versus architecture choices, with the recovery clarification.
- New §5: revised position and weights.
- New §6: our own mechanisms to re-examine, marked NOT assessed.

**Brief contents:**

- Seven essential outcomes, sourced from the Library and Workbench product document.
- One scripted continuation workflow.
- Shared `node:sqlite` application code.
- Durability legs D0 (journal only) and D1 (one Temporal Activity per mission run, Temporal 1.24.0). D2 (per-step) is optional; D3 (Mastra's durable engine) is out of scope unless D1 fails.
- Tests T1–T8 and R1–R3.
- Measurement categories.
- Cut lines and stop conditions.

No code was written or run in this episode. Nothing is committed.

## Next handoff

The owner reviews the brief and chooses:

1. D0 + D1, or D0 only.
2. The child-agent shape for A (recommended: test both).
3. `node:sqlite` now and PostgreSQL later (recommended).

Then commission one bounded implementation.

Re-examining our own mechanisms (FINDINGS §6) is a separate, unassessed item for the owner's simplification-authority process.
