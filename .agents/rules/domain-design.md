# Domain design and the benchmark corpus

Read this before changing shared domain contracts, progression, or benchmark and fixture behavior.

## Design against the benchmarks

Before changing shared domain contracts or progression logic, use the [vision](../../docs/product/foundations/vision.md) and the [benchmark playthroughs](../../docs/product/gameplay/acceptance-scenarios.md) as design constraints.

- **Classify the assumption** as one of:
  - a universal invariant;
  - a selected ruleset or content;
  - an illustrative fixture;
  - an explicit implementation limit.
- **Trace the proposed boundary** through the immediate example and a contrasting existing benchmark. When you introduce assumptions about characters, worlds or resources, include the small or abstract benchmark.
- **Record the reasoning** briefly in the issue record or design proposal. This is design reasoning, not a requirement to run tests or to implement every example.
- **Exercise the same contract as generated play.** A fixture must use the same application contract as generated play. Moving constants into a fixture file is not enough if shared handlers still interpret scenario names.
- **Do not lower the bar to finish.** Never weaken acceptance, or relabel an unfinished integration as future work, in order to declare completion.

## The benchmark corpus

The benchmark stories, examples and worked playthroughs form a living design corpus. Keep them as long-term reference points, even where the current implementation does not support their full behavior.

- **Maintaining the corpus.**
  - Keep the existing traces current when contracts change.
  - Add to the corpus when a new story or world exposes a materially different assumption.
  - Link each discovered gap to its owning product or technical requirement.
- **Changing a benchmark.**
  - Never delete a difficult benchmark to simplify implementation.
  - Never rewrite a benchmark to match current limitations.
  - Never turn every example detail into a universal subsystem.

The corpus exists to keep the engine honest across radically different stories.

Drive connected game flows against the corpus repeatedly. A checklist is a falsifiable expectation, not ceremonial release evidence. Before changing anything, classify each discrepancy as one of:

- an implementation defect;
- a missing mechanic;
- an incomplete or incorrect expectation;
- a fixture or harness limitation;
- an unresolved qualitative judgment.

Then:

- fix the owning code or specification;
- update the nearest durable example or checklist when understanding changes;
- preserve the original run evidence;
- never weaken an expectation to make a run pass.

When prompt composition or authority is under investigation, inspect the exact provider requests without dispatching them before any live inference. Do this only after the application flow has produced representative authoritative state.

## Shared domain invariants

- **The engine is world-independent and creatively neutral.**
  - Its core is D&D checks, Storyteller judgment and time.
  - Scenario content supplies currency, employment, wages, species and example activities. None of these is ever a mandatory character or outcome field.
  - Favor generic story progression over a simulation per activity or population.
  - The selected profile and world determine tone, pace and fiction.
- **Game and application authority** owns mechanics, fictional time, rights, persistence, the model budget and publication. Fixtures use ordinary application authority, never hidden scenario-specific behavior.
- **Narrative units.** [Concepts](../../docs/product/foundations/concepts.md) distinguishes the Storyteller turn, scene, passage, model round and memory segment. Do not use chapters as a substitute for these.
- **Generated content is a proposal.** Narration, offers and generated changes stay proposals until validated and published against authoritative state. Never convert fictional prose into mechanical effects without admission.
- **Preserve these guarantees:**
  - idempotency;
  - clock advancement;
  - transaction ordering;
  - durable outbox and Temporal execution;
  - document-root commits;
  - budget reservations;
  - ambiguous provider failure boundaries.
