# Gameplay rules

**When a choice has mechanical consequences, what rules apply—and who may settle them?** This article owns player-facing mechanical promises: authority split, campaign configuration, package pinning, the selected D&D-style subset, roll visibility, and preview compatibility. Storyteller taste, on-screen chrome, and staff investigation live elsewhere; see [Storyteller behavior and quality](../storyteller/behavior-and-quality.md) and [play and decisions](../experience/play-and-decisions.md).

```mermaid
flowchart LR
  Player[Player intent] --> Storyteller[Storyteller proposal]
  Storyteller --> Engine[Game Authority]
  Engine -->|admitted mechanics only| Outcome[Committed outcome]
  Prose[Descriptive prose] -.->|never substitutes| Engine
```

| Concern | Owner on this page | Route elsewhere |
| --- | --- | --- |
| Activity lifecycle events and idempotence | Applicability and capacity rules | [Activity history and resumption](actions-and-commitments.md#activity-history-and-resumption) |
| Clock permission and pace settlement | Configuration boundary only | [Time and autonomy](time-and-autonomy.md) |
| Property settlement | Atomic effect rights | [Authority split](#authority-split), [Possessions and exchanges](possessions-and-exchanges.md) |

## Foundation

Offscreen RPG rests on a universal **authority model**, not on a universal Dungeons & Dragons character sheet. A prepared experience may target **full**, **partial**, or **narrative-only** mechanical participation. Narrative play does not silently require ability scores, hit points, inventory columns, or combat procedures. The engine must not install a humanoid sheet merely to make a narrative world fit an old schema, and disabling optional mechanics never waives consent, publication, historical recovery, visibility, or authoritative settlement of protected state.

Game Authority admits state transitions, enforces time and permissions, honors version fences, and executes only supported mechanics. The Storyteller may interpret situation, propose challenges, narrate outcomes, and author the menu of intentions within creative policy, but **prose alone cannot** choose die faces, grant resources, advance protected clocks, or manufacture external effects. Rule families are **optional executable packages**: when a world enables typed mechanics, the engine commits their dice and effects; when it does not, interaction may remain narratively governed without pretending every creative beat is a typed command.

Applicability is authoritative and **fail-closed**. If a capability, ability, rule, or adapter is not supported for the current form and situation, the product refuses or narrows rather than improvising a substitute. The selected product direction treats that refusal as normal operation, not as a temporary gap to paper over with model judgment.

**Normal example.** A narrative-only observer story proposes no ability checks; the engine does not manufacture a STR score to force a hidden gate roll.

**Adverse example.** A generated plan invokes a skill the character does not currently have available; the product refuses rather than treating the missing ability as zero or inventing a substitute check.

## Campaign configuration

The selected product target offers curated compatible configurations. Enabled rule families and their capability scope, participation in precise executable time, and pace within clock-enabled play are independent dimensions, not an unrestricted compatibility promise. Narrative-only play with or without a precise clock is a legitimate target. Partial mechanics without a precise clock are a future composition only for rules that do not require that clock; a missing required timing contract must cause refusal, not silent removal of the rule. Partial clock-enabled mechanics are a legitimate target and the existing bounded rehearsal is one particular realization. Full D&D remains an optional authored experience aspiration; exact edition, presets, compatibility and coverage beyond the existing subset are not selected here.

Immediate, accelerated and real-time pace are product directions where precise time participates; hybrid is a future configuration mixing pacing/interaction only where an admitted policy supports it, not arbitrary suspension of rules. **Instant settlement is not clockless:** declared durations, costs, checks and ordered consequences remain exact. No new clockless or hybrid API is selected. The first solo milestone and existing admitted configurations remain unchanged.

At creation, capture the effective admitted configuration. Initially pin enabled mechanical packages and precise-clock participation for that campaign. **Ordinary settings saves cannot change those authorities**—they cannot strip a timed rule family or disable precise-clock participation while admitted work still depends on that contract. Allowed creative changes govern future uncommitted work; authorized pace changes use the existing explicit reschedule and captured-revision contract. Locked campaign restrictions remain. Ordinary admitted changes of form or capability within the existing package remain gameplay, not configuration migration. A historical fork retains the source scene's pins, independent state and fresh external authorization; it cannot bypass this boundary. Changing packages or clock participation requires a separately selected migration contract preserving applicable possessions, conditions, pending commitments, obligations, historical pins and incompatibility/refusal. No migration API or implementation is selected.

Scope-only cross-references: creative and lock policy in [Free and locked campaigns](../storyteller/profiles-and-settings.md#free-and-locked-campaigns); pin and command semantics in [Data and commands](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/versioned-settings.md#data-and-commands).

**Adverse example.** Treating “instant” pace as permission to skip declared duration, checks, or ordered settlement is incorrect—pace may change how often the player acts, not whether admitted timing contracts exist.

## Authority split

| Actor | May | Must not |
| --- | --- | --- |
| Player | Choose among authored intentions; configure creative settings | Directly write world outcomes or demand rerolls |
| Storyteller | Interpret intent, propose checks and consequences, narrate, shape available choices | Override committed dice, invent unsupported effects, seize player decisions |
| Application / engine | Validate plans, roll once where required, commit ordered effects, enforce time and permissions | Smuggle a preferred dramatic genre into universal rules or narrate away committed results |

**Product rights.** Only committed, application-validated effects create or transfer possessions or change authoritative facts. Those effects publish **atomically** with the passage that admits them, together with applicable mechanical results and the player's selection. **Descriptive writes—including canonical-document edits that merely describe fiction—never transfer property or settle dice.** A narrative sentence that says an item changed hands does not move inventory.

The Storyteller proposes; the game validates and executes what the pinned package supports. Creative detail in prose does not oblige the engine to mint a parallel typed command for every beat. Neutral game authority remains the settlement layer regardless of how richly the model describes the scene.

**Current realization.** The live slice records item creation and transfer (`item.create.v1`, `item.transfer.v1`) and ordered effects committing with the passage in [mechanics and capabilities](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/mechanics-and-capabilities.md#supported-mechanisms-and-the-future-kernel). Those implementation facts illustrate the product rights above; they do not redefine them.

## Rule libraries and adapters

Rules form a reusable **canonical library**, immutable at the root and pinned by exact revision when a campaign starts. Campaign-local rulings live in **versioned overlays** atop that pin, not as silent edits to shared source material.

**Markdown does not execute mechanics.** Every enabled rule package declares an exact engine **adapter identity and version**. Changing a formula, supported effect, or admitted state transition requires a supported adapter or schema change—not a wording tweak in prose. If a required rule or adapter is unavailable, the task **holds or narrows**; it does not invent mechanics.

Imported rule material must be licensed for product use or privately supplied by an authorized user, with **source and license provenance** retained. Edition expansion and new adapter design are out of scope for this refoundation pass; the product promise here is precise pinning and honest refusal, not growing the rules catalog.

## World-independent foundation

World independence means the same engine can host typed mechanical packages **or** narrative-only interaction without converting every fiction into fantasy adventuring by default. Work, wages, fishing, inventory, and combat are **content capabilities** that a world may adopt; they are not universal systems every story must carry.

Where a D&D-style package is selected, ability scores and checks behave according to that pinned package. **Applicability belongs to the current form and situation:** an unavailable ability is not treated as a score of zero and cannot be invoked by a generated plan. Other packages may define entirely different capability vocabularies. The shared contract across packages is authority: mechanics are explicit, versioned, and executable when enabled; descriptive prose never substitutes for them.

## Selected D&D subset

The repository's **selected current subset** is a small D&D-style package grounded in SRD 5.2.1 semantics. It is a supported proof target and optional family member—**not full Dungeons & Dragons**, not a license to invent ad hoc mechanics at runtime, and not a requirement on every story. A microbe, distant observer, or abstract consciousness may omit STR, DEX, HP, and inventory entirely unless authored content deliberately introduces analogous typed capabilities.

Within this subset: six abilities (STR, DEX, CON, INT, WIS, CHA); modifiers `floor((score - 10) / 2)`; named skill proficiencies; proficiency bonus; hit points. An ability check is d20 plus ability modifier, plus proficiency when applicable, plus **supported situational modifiers**, against a DC. **Natural 1 and natural 20 do not automatically fail or succeed** on these ability checks. **Advantage and disadvantage** each draw two d20s and take the higher or lower; opposing sources **cancel**, and repeated sources of the same kind **do not stack**. There is no mandatory currency, wage, or profession system in the selected subset.

Long-running work earns **rule-defined progress** at meaningful tick boundaries through a captured contribution contract (target, cadence, linked ability check). A boundary that fails a check or records check-only activity may consume fictional time **without** contributing progress. **Contribution**, **check**, and **cadence** remain distinct ideas: encounter occurrence and action success are separate checks; a quiet **wait** and **travel** are different process meanings in the admitted vocabulary. Typed start, pause, resume, and completion events, idempotence, and inspection of prior phases are owned by [Activity history and resumption](actions-and-commitments.md#activity-history-and-resumption); this page retains only what the rules require for progress, interruption, and capacity.

Unfinished commitments are durable life, not disposable timer slots. Starting different work should suspend conflicting activity rather than erase earned progress. **Interruption** may block further ticks while retaining what was already committed. Abandonment and lost progress require explicit player intent or process/world rules the package actually supports—never generic lifecycle invention.

Aspiration toward broader D&D coverage stays distinct from what the subset guarantees today. Executable detail, fixture boundaries, and known exclusions are recorded in [mechanics and capabilities](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/mechanics-and-capabilities.md#supported-mechanisms-and-the-future-kernel) and [persistence and known limits](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/mechanics-and-capabilities.md#persistence-and-known-limits); treat those sections as the technical owner for implementation claims, not this page.

**Adverse example.** Claiming the product already implements full D&D because a fixture exercises a bounded subset misstates both licensing scope and observed implementation.

## Visible rolls and activity history

Players see an expandable **roll record** for completed checks the product permits to surface: purpose, dice shown, modifiers the player may know, DC when knowable, result, and applied effect. Animation illustrates an **already saved** roll—reload, narration retry, or pace change **must not roll again**. Hidden encounters must not leak future threats through the public roll log. Where a DC or modifier would disclose unknown facts, the public view **redacts** it; the **full private record** remains intact.

Repeated quiet checks may **group for display** without losing individual stored records.

**Activity history**—typed ordered lifecycle events, idempotent command handling, inspectable completion, and legible phase records—is durable game history governed alongside commitments. The binding lifecycle contract lives in [Activity history and resumption](actions-and-commitments.md#activity-history-and-resumption). Roll visibility here covers only what may appear in the public or redacted roll log after a check is saved.

**Adverse example.** Showing an enemy's hidden DC in the roll panel before the fiction justifies that knowledge violates redaction; retrying narration to obtain a fresh d20 violates the no-reroll rule.

## Choice breadth

Mechanical choice breadth follows **actual opportunity**—time, proximity, mobility, equipment, knowledge, commitments, threats—not a fixed option count. Danger often narrows what is sensible without proving that only one button exists. Options should disclose **apparent commitments**, approximate duration, and **known risks** without leaking hidden facts.

Certain ordinary actions may succeed **without** a check. **Impossible** actions cannot become possible through a lucky roll. Uncertainty with consequences warrants a check. An uneventful road is not evidence that travel failed. Broad agency does **not** require an immediate free-text action channel; player-written preferences belong in Storyteller settings, not as ad hoc action admission.

The menu must reflect real opportunity and commitment, not inflate a fake count of equivalent paths. Unsupported proof-of-concept shortcuts must not be promoted here as standing product mechanics.

## Current support and limits

**Selected target** remains world-neutral authority with optional packages as described above. **Observed implementation** today is a bounded, largely deterministic rehearsal slice—not a promise that arbitrary worlds, live model quality, or full subset coverage already work in production.

Opening mechanical rehearsal on named fixtures (pineapple, microbe, beacon) exercises the typed boundary only. Existing narrative stories are not silently assigned character sheets. Explicit abandonment, full combat, study, level progression, live-model evaluation, and several lifecycle enforcements described as product direction are **outside** the current slice or only partially realized. The exact effect vocabulary, receipt path, `clock-wait.v1` wait process, resumption gaps, and exclusions are enumerated in [mechanics and capabilities](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/mechanics-and-capabilities.md); this page states intent, not runtime certification.

Related gameplay context: [actions and commitments](actions-and-commitments.md), [time and autonomy](time-and-autonomy.md), [continuity](continuity.md).

**Deferred (M02).** Future compatibility matrices and runtime reconfiguration of which optional packages a running story may adopt stay a later product decision; this document does not define a universal settings schema for that work.

## Executable library shape

The Storyteller receives only the **bounded rules** relevant to the current operation. The whole rulebook is never injected merely because it exists in storage. **Bounded retrieval** keeps working context small; **complete storage** across quality tiers preserves the full library for authoring, audit, and later admission.

Editing prose may change interpretation, examples, and campaign rulings within an overlay. Changing executable behavior requires the declared adapter path (see [Rule libraries and adapters](#rule-libraries-and-adapters)). Private or premium rule material follows the same provenance rules as shared library content.

**Current realization** of compilation, topic metadata, task recipes, section reads, and cost tiers lives in [prompts and tools](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/prompts-and-tools.md#selected-compilation-and-tool-contract). The requirement above does not depend on that realization.

## Resumption, hidden rolls and private fact transitions

Later resumption of unfinished work must reference the **same commitment**, preserve **earned progress**, recheck **current prerequisites**, and reacquire **named capacity** where the rules require it. The generic lifecycle must not invent abandonment, decay, or lost progress. Ordered start, pause, switch, resume, block, interrupt, complete, abandon, and rule-defined failure events are specified in [Activity history and resumption](actions-and-commitments.md#activity-history-and-resumption). The current runtime retains work across interruptions but does not yet enforce every capacity and lifecycle rule named here; [mechanics and capabilities](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/mechanics-and-capabilities.md#persistence-and-known-limits) records those gaps as observed limits, not as waived product requirements.

**Preview compatibility** is supported where an opening review exists, but **no rule here makes preview mandatory**. Where review is offered, it exposes **public labels** only. Private intentions, prerequisites, checks, DCs, process rules, and outcome branches stay private. **Start** copies the exact reviewed plans into the story; the browser later submits only the offer identity and selected path—not replacement mechanics.

Newly generated finite plans that write existing typed character facts must declare those writes by outcome branch; admission requires agreement with `fact.set.v1` in both directions. That metadata enforces mechanical coherence; it is not a parser that derives rules from narrative prose.

**Negatives.** Prose that says an item changed hands does not create or transfer it. Reload, narration retry, or pace change does not roll again. An approaching interruption may offer resumption of the same saved repair; it must not restart that repair at zero progress.