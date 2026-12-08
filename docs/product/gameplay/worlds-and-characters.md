# Worlds and characters | flexible forms, sparse identity

Offscreen RPG treats **what the story follows**, **how the player participates** and **what the world is made of** as independent design problems, not as a fixed humanoid-and-farm template. A story may center a person, an evolving ensemble, a swarm, a settlement, a landscape, an observer or something stranger still. The product must admit unusual story subjects and settings while keeping **identity sparse**: most of what narration mentions never becomes a durable actor, and form never forces a humanoid sheet onto every entity.

**Owns:** flexible subjects, protagonists and settings; when a person, object, or capability becomes durably identifiable; how authored starts pin reusable material.
**Routes elsewhere:** where someone is in the fiction and how they move → [Space and movement](space-and-movement.md). Holdings, counts, and settled transfers → [Possessions and exchanges](possessions-and-exchanges.md). Scene history, forks, and record kinds → [Continuity](continuity.md). Applicable mechanics and libraries → [Rules](rules.md). Clock, travel duration, and absence plans → [Time and autonomy](time-and-autonomy.md).
**Companions:** [Concepts](../foundations/concepts.md).

**Selected** claims below are ratified product intent for this refoundation. **Illustrative** examples show how the rules behave in fiction without mandating content. **Deferred** items name backlog or unsettled design without selecting mechanics here. **Observed** notes describe current implementation scope where it differs from the long-term target.

## Flexible settings and protagonists

**Target invariant:** a story does not need a permanent protagonist or even a conventional “character.” The narrative subject can be personal, ensemble, collective, microscopic, geographic, observational, distributed or abstract. A prepared experience may constrain that form; a custom Story Prompt may express it within supported admission. See [storytelling form and participation](../foundations/vision.md#storytelling-form-and-participation).

A durable actor's identity is not defined by whether they are a current focal subject, ally, opponent or player-controlled participant. A former participant can return as an antagonist without becoming a different historical entity. The disappearance of every original cast member is not a universal campaign termination condition. These product-horizon distinctions do not select actor-control transfers, a new entity lifecycle or a simulation of every absent actor; those need their own designs.

**Selected — canonical minimum:** the core must not require one profession, one human body, one economy, or one geography. The authored setting and the narrow rules subset are the **first proof target** for these requirements, not a playable release and not a statement that every arbitrary world is already enjoyable.

**Unsupported today:** treating six ability scores as mandatory for every creature, imposing a universal profession system, or claiming that any world the player names is fully supported without admission.

**Illustrative — normal:** In a fungus-network campaign, the protagonist has no Strength score in play until an admitted embodiment grants one; narration can describe spore drift without minting a named NPC for every hyphal tip.

**Illustrative — adverse:** A bodiless mind or a microbe is given a humanoid inventory, profession block, and six abilities **only because** human characters in another setting use that sheet. That flattening violates the invariant; form and applicability must follow the entity and situation, not a default human template.

Settings and characters should remain flexible: fantasy, space, everyday life, unusual creatures, or mixtures. Creative freedom still needs continuity: established facts and player choices have weight, as [Continuity](continuity.md) describes.

The **selected** D&D rules package can be richer than a particular character’s current form. Applicability belongs to the character and situation: a bodiless consciousness may have no current use for Strength; a later embodied form can gain abilities through an admitted transformation. The D&D subset is one scoped package, not the model of every character; this page does not generalize D&D rules to other worlds. Preserve conventional D&D behavior when the world supports it; do not flatten rules to the smallest common denominator or pretend every rule applies to every form. That limit is [World-independent foundation](rules.md#world-independent-foundation). [World-neutral capability kernel](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/selected-architecture.md#world-neutral-capability-kernel) is a **selected** conceptual target, not a schema and not a source-fixture policy.

**Deferred:** unratified alternatives and broad world-neutral counterexamples live in [domain coverage research](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/product-reality/DOMAIN-COVERAGE-2026-11-18.md).

**Negative (failure gate):** do not invent Farmer Bob because farms exist beyond the hill. Do not build one LLM agent per NPC, place, or faction. Do not give a microorganism or a disembodied mind a humanoid inventory because a human character has one. A described person is not a canonical actor until later correctness depends on that identity. See [Six kinds of record](continuity.md#six-kinds-of-record).

## Sparse world, three layers

A richly implied setting does not require simulating everyone who could exist. Record enough that choices feel consequential; avoid census-taking or background life simulation merely to justify what narration can introduce when it matters.

The fiction can suggest vastly more people, objects, and places than any store explicitly names. Three layers stay distinct:

1. **Implied / background** — atmosphere and population that make the setting feel real but have never become individually relevant. A crowded market, distant farms, or unnamed travelers in passing need no schedules, inventories, or breakfast habits until someone’s play actually depends on a specific one. No durable rows merely because such things logically exist.

2. **Materialized scene detail** — people, objects, and environment actually presented in a passage: patrons at a bar, a glint on a blade, wind in the reeds. Such details become part of what was said and can gain **scene-local targetability** when the player must pick among them (“the woman by the hearth”). **Prose appearance alone does not require a durable identity.** Incidental faces in a crowd do not automatically become persistent actors.

3. **Durable continuity entities** — identity earned when later correctness depends on that exact thing: engagement, changed ownership or relationship, deliberate revisit, or rules that must refer to the same entity again. Once promoted, later storytelling must respect that state. Absence from the current scene is not deletion.

**Illustrative — normal:** A single regular earns persistence because the player traded with them; the other market faces can stay atmospheric in layer one or two.

**Illustrative — adverse:** Every passer-by mentioned in one paragraph is promoted to a canonical actor with stable IDs because they appeared in prose. That treats layer-two dressing as layer-three commitment without a correctness need.

Representation of durable people, places, and objects is chosen when a concrete gameplay slice needs it—not as a census of unused entities. Storage shape (one table, several typed tables, or another scheme) is **deferred** until a slice requires it; this page does not choose it. There is no **selected** one-LLM-agent-per-NPC, place, or faction design. A bounded storyteller proposal can introduce coherent scene content and promote only what earns persistence.

How **where** things are represented in space—including scene staging versus world truth—is owned by [Space and movement](space-and-movement.md). How promoted facts persist across scenes and forks is owned by [Continuity](continuity.md).

## People, objects and capabilities

Consequential people and objects keep **stable identity** when promotion rules apply: a spear sold remains that spear if it resurfaces; a patron you paid remains distinguishable from interchangeable crowd texture. Crowds need not be enumerated. Scene detail can appear without promoting every mentioned noun; promotion tracks when later correctness depends on that identity, as in [Sparse world, three layers](#sparse-world-three-layers).

Characters carry traits, capabilities, relationships, and conditions in forms that accommodate unusual bodies and settings. Miniature scale changes plausibility without mandating a physics engine. **Unavailable abilities** and **lasting injuries** constrain what choices are honest until something in the story changes them. Convenience of the next generated scene does not restore a lost item or revoked power. **An unavailable ability cannot be invoked by a generated plan.**

**Illustrative — normal:** A companion with a broken arm cannot be narrated as drawing a longbow at full draw until healing or another admitted change removes the injury constraint.

**Illustrative — adverse:** Narration or an auto-generated plan treats a explicitly revoked spell or confiscated item as still available because the next scene would be more exciting that way. That bypasses honest capability state.

**Selected:** ordinary atmospheric description need not become tracked attributes. There is no forced equipment grid, mandatory body template, growth ladder, or aging system in the selected target.

**Deferred:** boundaries among growth, fatal loss, form change, return, and story ending stay unratified in [character lifecourse](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/designs/backlog/character-lifecourse/README.md); that backlog selects no hit-point track, disease model, aging rule, or level progression.

Property continuity—counts, holders, and settled exchanges—is **not** defined here; see [Possessions and exchanges](possessions-and-exchanges.md). Mechanical checks and admission of what rules apply belong under [Rules](rules.md); timing of activities that change condition belongs under [Time and autonomy](time-and-autonomy.md).

## Starts and pinned copies

An authored start may assemble world, rules, characters, relationships, known threads, private possibilities, and executable obligations into one reusable starting position. **Selected:** only content actually present in that start exists at launch. Expected future plots remain possibilities unless play establishes them; scheduled requirements use validated obligations.

Starting a campaign makes an **independent pinned copy** of campaign-owned material; later edits to the reusable start do not rewrite a story already in progress.

**Illustrative — normal:** A harbor-and-return prepared start pins known NPCs and threads named in the bundle; a fork mid-journey keeps those pins even if the reusable template on the shelf is updated later.

## Shared play (product target, unsettled mechanics)

The long-term experience still names inviting friends into a shared story, each controlling their own character. The **selected** [First playable target](../foundations/vision.md#first-playable-target) is solo first. The small group is a distant later aspiration. It is not cancelled and not implemented.

**Deferred / unsettled:** no multiplayer rule is selected. Shared decision, pause, and consent mechanics are unsettled, and their exact live acceptance is Proposed/Blocked. Do not treat a UI prototype as acceptance of those rules.

When shared play arrives, co-location and timing burdens described in spatial and continuity owners will apply; this page does not resolve them here.
