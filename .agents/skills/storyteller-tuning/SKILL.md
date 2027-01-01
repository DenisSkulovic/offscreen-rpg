---
name: storyteller-tuning
description: "Use when tuning the product's Storyteller (quality, profiles, prompts, context, structured output or model routes) or diagnosing a disappointing generation or a continuity failure, by finding the layer that owns the behavior first. Not for the coding-agent harness."
metadata:
  part: project
---

# Storyteller tuning

Use this skill before changing what the product's Storyteller does: its quality, profiles, prompts, context, output contracts or model routes, and when diagnosing a disappointing generation or a continuity failure. What the Storyteller must do is owned by the [Storyteller specification](../../../docs/product/storyteller/role-and-authority.md) and the [vision](../../../docs/product/foundations/vision.md); this skill is the method, not a requirement. How an input is written and changed, and what a measurement must contain, are binding in [model inputs](../../stacks/llm/model-inputs.md) and [evaluation](../../stacks/llm/evaluation.md). Live provider calls follow [spending](../../project/spending.md).

## Read the run first

Start from the attempt's trail and its recorded model calls ([runtime evidence](../../rules/runtime-evidence.md)): how many steps, which tools, which refusals, how it ended, and the exact request the model received. Then decide whether the fault is ours or the model's: a rule the request never stated, or stated unclearly, is ours; a clear rule ignored in repeated runs is a capability limit of the model.

## Find the owning layer first

A disappointing model result is evidence to classify. It does not give permission to edit the nearest shared prompt. Before tuning, identify which layer owns the desired behavior:

| Layer                       | Owns                                                                                                |
| --------------------------- | --------------------------------------------------------------------------------------------------- |
| Shared task instructions    | Authority, evidence, output shape and universal invariants only                                     |
| Storyteller profiles        | Tone, dramatic rhythm, initiative, surprise, consequence style and the normal character of choices  |
| Story direction             | Whether this story cultivates a grand narrative, recurring pressure or a deliberately ordinary life |
| Rules and canonical content | Fictional facts, available mechanics and time semantics                                             |
| Route and model policy      | Capability, latency and cost trade-offs                                                             |
| Presentation                | What the participant sees and how generated material is framed                                      |

**One reviewer's preference is not a universal rule.** Preferences such as more action, fewer choices, more brevity, stronger comedy or less inertia stay out of the shared instructions unless the product requirements truly forbid the opposite.

**Tuning method.**

- Contrast every proposed change against at least one profile or benchmark that legitimately wants the opposite behavior.
- Change the narrowest owning layer, and preserve the original trace.
- Measure the change on both the target case and its contrast, as [what a change needs](../../stacks/llm/evaluation.md#what-a-change-needs) says. One run that looked right shows nothing; a run that may not be made is reported as not measured.
- If ownership is unclear, write down the hypothesis and inspect the exact saved requests before editing anything.

**Separate verdicts.** Structural validity, profile adherence, story-direction adherence, model capability and subjective enjoyment are each judged on their own.

## Structured output

Treat the schema sent to the model as a task interface, not a mirror of the persistence DTO. Before adding prompt warnings, lowering temperature or paying for another sample, compare the schema with downstream admission:

- remove fields that code can derive;
- constrain references and ranges from captured state where the provider can express them;
- compile the lean proposal into the authoritative internal shape.

Semantic validation stays as defense in depth. Verify the provider's strict-schema subset separately from local type parsing. These constraints may enforce authority and validity, never a preferred creative style.

## Judge against the configured experience

The engine is creatively unopinionated ([vision](../../../docs/product/foundations/vision.md#the-engine-is-creatively-unopinionated), [creative behavior](../../../docs/product/storyteller/creative-behavior.md)). Judge generated story first against the exact captured profile, story direction, opening and established fiction. A reviewer's taste can reject that configured experience or motivate a profile change; it cannot become an implicit engine default.

## Continuity diagnosis

None of these steps proves the next one:

- a saved fact does not prove retrieval selected it;
- selection does not prove the fact survived request packing;
- generation is not publication.

Trace the full path when diagnosing continuity: authoritative state, then selection, packing, generation, validation and publication. Preserve the original evidence.
