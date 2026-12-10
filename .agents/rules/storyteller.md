# Storyteller tuning

Read this before tuning quality, profiles, prompts, context, output contracts or model routes. The [tuning manual](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/storyteller/README.md) (pinned to the revision where it last existed) holds the investigation method. [Spending](spending.md) controls provider calls independently.

## Find the owning layer first

A disappointing model result is evidence to classify. It does not give permission to edit the nearest shared prompt. Before tuning, identify which layer owns the desired behavior:

| Layer                       | Owns                                                                                                |
| --------------------------- | --------------------------------------------------------------------------------------------------- |
| Shared task instructions    | Authority, evidence, output shape and universal invariants only                                     |
| Storyteller profiles        | Tone, dramatic rhythm, initiative, surprise, consequence style and the normal character of choices  |
| Campaign direction          | Whether this story cultivates a grand narrative, recurring pressure or a deliberately ordinary life |
| Rules and canonical content | Fictional facts, available mechanics and time semantics                                             |
| Route and model policy      | Capability, latency and cost trade-offs                                                             |
| Presentation                | What the player sees and how generated material is framed                                           |

**One reviewer's preference is not a universal rule.** Preferences such as more action, fewer choices, more brevity, stronger comedy or less inertia stay out of the shared instructions unless the product requirements truly forbid the opposite.

**Tuning method.**

- Contrast every proposed change against at least one profile or benchmark that legitimately wants the opposite behavior.
- Change the narrowest owning layer, and preserve the original trace.
- Evaluate the change on both the target case and its contrast.
- If ownership is unclear, write down the hypothesis and inspect the exact saved requests before editing anything.

**Separate verdicts.** Structural validity, profile adherence, campaign-direction adherence, model capability and subjective enjoyment are each judged on their own.

## Structured output

Treat the schema sent to the model as a task interface, not a mirror of the persistence DTO. Before adding prompt warnings, lowering temperature or paying for another sample, compare the schema with downstream admission:

- remove fields that code can derive;
- constrain references and ranges from captured state where the provider can express them;
- compile the lean proposal into the authoritative internal shape.

Semantic validation stays as defense in depth. Verify the provider's strict-schema subset separately from local type parsing. These constraints may enforce authority and validity, never a preferred creative style.

## Creative neutrality

Creative neutrality is an engine invariant. The shared runtime has no preferred:

- pace or flavor;
- dramatic intensity;
- initiative level;
- choice density;
- kind of enjoyment.

Judge generated gameplay first against the exact captured profile, campaign direction, opening and established fiction. A reviewer's taste can reject that configured experience or motivate a profile change. It cannot become an implicit engine default. Neutrality does not weaken engine authority over declared rules, time, evidence, persistence, permissions, safety or spending.

## Continuity diagnosis

None of these steps proves the next one:

- a saved fact does not prove retrieval selected it;
- selection does not prove the fact survived request packing;
- generation is not publication.

Trace the full path when diagnosing continuity: authoritative state, then selection, packing, generation, validation and publication. Preserve the original evidence.
