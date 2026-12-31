# Domain design and the benchmark corpus

**Owns:** how a change to shared domain contracts, progression, or benchmark and fixture behavior is designed against the benchmark corpus, and how the corpus is maintained. **Does not own:** what the story domain must do, which the [product specification](../../docs/product/README.md) states (among it the [vision](../../docs/product/foundations/vision.md#design-pillars), [mechanics](../../docs/product/story/mechanics.md) and the Storyteller's [role and authority](../../docs/product/storyteller/role-and-authority.md)); the guarantees on state, transactions and recovery ([data integrity](../../docs/system/data-integrity.md), [durability and recovery](../../docs/system/durability-and-recovery.md), [financial integrity](../../docs/system/financial-integrity.md)); or general design practice ([design](../rules/design.md)).

## Design against the benchmarks

Before changing shared domain contracts or progression logic, use the [vision](../../docs/product/foundations/vision.md) and the [acceptance scenarios](../../docs/product/README.md) as design constraints.

- **Classify the assumption** as one of:
  - a universal invariant;
  - a selected ruleset or content;
  - an illustrative fixture;
  - an explicit implementation limit.
- **Trace the proposed boundary** through the immediate example and a contrasting existing benchmark. When you introduce assumptions about characters, worlds or resources, include the small or abstract benchmark.
- **Record the reasoning** briefly in the issue or design proposal. This is design reasoning, not a requirement to run tests or to implement every example.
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

Drive connected story flows against the corpus repeatedly. A checklist is a falsifiable expectation, not ceremonial release evidence. Before changing anything, classify each discrepancy as one of:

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
