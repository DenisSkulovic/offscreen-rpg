# Rules family component | deferred design proposal

**Standing:** recorded by the owner's decision on 2026-12-10, during the product specification restructure. Not selected; no queue change.

## Product intent

A story may enable a rules family. The product specification states what must hold when it does ([mechanics](../../open/product-specification/product/story/mechanics.md)). The exact rules of a family, such as the D&D-style subset (natural 1 and 20, advantage and disadvantage, how they stack), and the executable shape of its library are the requirements of the component that implements that family.

## Why it is deferred

No rules engine is built; the legacy one was retired. The owner decided that a rules family's exact rules are written as that component's requirement set when it is built, not in the product specification.

## Activation

When a rules family is selected for construction. Its requirement set is written from the text below and the product's mechanics guarantees before any implementation.

## Recorded legacy text

The sections below are copied whole from the legacy product specification. They use the legacy vocabulary (player, game, campaign). Links to legacy pages are reduced to their text.

### `gameplay/rules.md`: Rule libraries and adapters

Rules form a reusable **canonical library**, immutable at the root and pinned by exact revision when a campaign starts. Campaign-local rulings live in **versioned overlays** atop that pin, not as silent edits to shared source material.

**Markdown does not execute mechanics.** Every enabled rule package declares an exact engine **adapter identity and version**. Changing a formula, supported effect, or admitted state transition requires a supported adapter or schema change—not a wording tweak in prose. If a required rule or adapter is unavailable, the task **holds or narrows**; it does not invent mechanics.

Imported rule material must be licensed for product use or privately supplied by an authorized user, with **source and license provenance** retained. Edition expansion and new adapter design are out of scope for this refoundation pass; the product promise here is precise pinning and honest refusal, not growing the rules catalog.

### `gameplay/rules.md`: Selected D&D subset

The repository's **selected current subset** is a small D&D-style package grounded in SRD 5.2.1 semantics. It is a supported proof target and optional family member—**not full Dungeons & Dragons**, not a license to invent ad hoc mechanics at runtime, and not a requirement on every story. A microbe, distant observer, or abstract consciousness may omit STR, DEX, HP, and inventory entirely unless authored content deliberately introduces analogous typed capabilities.

Within this subset: six abilities (STR, DEX, CON, INT, WIS, CHA); modifiers `floor((score - 10) / 2)`; named skill proficiencies; proficiency bonus; hit points. An ability check is d20 plus ability modifier, plus proficiency when applicable, plus **supported situational modifiers**, against a DC. **Natural 1 and natural 20 do not automatically fail or succeed** on these ability checks. **Advantage and disadvantage** each draw two d20s and take the higher or lower; opposing sources **cancel**, and repeated sources of the same kind **do not stack**. There is no mandatory currency, wage, or profession system in the selected subset.

Long-running work earns **rule-defined progress** at meaningful tick boundaries through a captured contribution contract (target, cadence, linked ability check). A boundary that fails a check or records check-only activity may consume fictional time **without** contributing progress. **Contribution**, **check**, and **cadence** remain distinct ideas: encounter occurrence and action success are separate checks; a quiet **wait** and **travel** are different process meanings in the admitted vocabulary. Typed start, pause, resume, and completion events, idempotence, and inspection of prior phases are owned by Activity history and resumption; this page retains only what the rules require for progress, interruption, and capacity.

Unfinished commitments are durable life, not disposable timer slots. Starting different work should suspend conflicting activity rather than erase earned progress. **Interruption** may block further ticks while retaining what was already committed. Abandonment and lost progress require explicit player intent or process/world rules the package actually supports—never generic lifecycle invention.

Aspiration toward broader D&D coverage stays distinct from what the subset guarantees today. Executable detail, fixture boundaries, and known exclusions are recorded in [mechanics and capabilities](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/mechanics-and-capabilities.md#supported-mechanisms-and-the-future-kernel) and [persistence and known limits](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/mechanics-and-capabilities.md#persistence-and-known-limits); treat those sections as the technical owner for implementation claims, not this page.

**Adverse example.** Claiming the product already implements full D&D because a fixture exercises a bounded subset misstates both licensing scope and observed implementation.

### `gameplay/rules.md`: Executable library shape

The Storyteller receives only the **bounded rules** relevant to the current operation. The whole rulebook is never injected merely because it exists in storage. **Bounded retrieval** keeps working context small; **complete storage** across quality tiers preserves the full library for authoring, audit, and later admission.

Editing prose may change interpretation, examples, and campaign rulings within an overlay. Changing executable behavior requires the declared adapter path (see Rule libraries and adapters). Private or premium rule material follows the same provenance rules as shared library content.

**Current realization** of compilation, topic metadata, task recipes, section reads, and cost tiers lives in [prompts and tools](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/prompts-and-tools.md#selected-compilation-and-tool-contract). The requirement above does not depend on that realization.
