# Space and movement

Play needs a disciplined account of **where things are** and **how they get there** without pretending every description is simulated geometry. Location matters when consequence depends on it: rescue range, who can overhear, whether an encounter is plausible, what remains in a place when you return. This article owns the situated present—places, scenes, staging, and movement rules—while **who** earns durable identity lives in [Worlds and characters](worlds-and-characters.md), and **when** travel consumes fictional time lives in [Time and autonomy](time-and-autonomy.md).

**Owns:** world truth versus scene staging versus cinematic portrayal; place and scene boundaries; meaningful location and relative position; admitted transitions; interrupted journeys; separate actor whereabouts when several could matter.  
**Routes elsewhere:** sparse promotion and canonical actors → [Worlds and characters](worlds-and-characters.md). Travel duration, pace, and progress accounting → [Time and autonomy](time-and-autonomy.md#travel-duration-and-progress). Record kinds, chronology, and forks → [Continuity](continuity.md). Holdings moved by admitted exchange → [Possessions and exchanges](possessions-and-exchanges.md). Scoped opportunity-boundary research → [Mechanics and capabilities](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/mechanics-and-capabilities.md#opportunity-boundary).

**Selected** claims below are ratified product intent for this refoundation. **Illustrative** examples show how the rules behave in fiction without mandating content. **Deferred** items name backlog or unsettled design without selecting map mechanics here. **Observed** notes describe current implementation scope where it differs from the long-term target.

```mermaid
flowchart TB
  subgraph enforce["What later play must honor"]
    WT[World truth]
  end
  subgraph organize["What organizes attention now"]
    SS[Scene staging]
  end
  subgraph portray["How generation presents the moment"]
    CP[Cinematic presentation]
  end
  WT --> SS
  SS --> CP
  CP -.->|"does not by itself"| WT
```

## Places, scenes and cinematic presentation

Hold three layers apart so narration never smuggles state changes through framing alone.

**World truth** holds what later decisions must honor: which place anchors the moment, which durable participants are present, where consequential objects sit, and spatial relations that enable or block action.

**Scene staging** captures salience now: weather mood, crowd density, who holds the floor, whether someone blocks an exit, inside versus outside, near versus far. Staging organizes attention; it is not a second copy of durable geography.

**Cinematic presentation** is how generation portrays truth: framing, emphasis, sensory color, lighting. Presentation guides prose or future illustration. **Cinematic presentation cannot move possessions or relocate a character.** It does not by itself move possessions, injure bodies, or teleport anyone—a cut to a different angle does not rewrite where someone stands or what they hold.

| Layer | Governs | Typical mistake |
| --- | --- | --- |
| World truth | Admitted place, actors, objects, blocking relations | Treating every mentioned noun as a tracked entity |
| Scene staging | Salience and constraints of the current situation | Confusing tonight’s rain with a rewrite of the gate tower |
| Cinematic presentation | Framing and sensory emphasis | Letting camera language prove an effect occurred |

A **place** gains durable identity when return visits matter, something consequential remains there, links to other places constrain travel, or a stable visual anchor should persist across scenes. Gate towers might outlive tonight’s rain; tonight’s rain normally belongs to the scene, not a rewrite of the place.

A **scene** is one continuous situation at a primary place and time with relatively stable participants and constraints. Several resolutions can yield several **beats** inside the same scene—a tone shift mid-conversation is often a new beat; walking across town is usually a scene transition. Coming back tomorrow starts a fresh scene at the same place, rebuilt from durable place identity, lasting changes, and new conditions.

Dressing stays dressing until stakes attach. A cup on a table need not be tracked until possession, recognition, or enforcement depends on that cup. A bead of sweat is ordinarily portrayal; it becomes state when it marks a consequential condition or an observed clue.

The product target is a **bounded situated-present account**, not a universal entity system or mandatory map. A DM turn may carry a structured proposal for “what is salient here”; admission checks references against durable identities and authoritative relations while prose may still add disposable texture. A separate visual pipeline may later derive composition from the same truth; camera language is never proof that an effect occurred, never a prerequisite for rules, and never a substitute for admitted state.

No single JSON schema is **selected** as normative product shape for that account. Illustrative bundles might name a place or temporary description, fictional time and passing conditions, present durable actors and salient objects, a handful of meaningful relations, and generation focus—examples only, not a mandated record format.

Transitions should distinguish continuing one situation, relocating, departing into a timed activity, and arriving after travel.

**Selected — privacy limit:** **Remote cutaways**—showing events the player character cannot know—are outside the current solo milestone’s privacy model; that limit is not a promise about future multiple perspectives.

**Illustrative — normal:** The narrator lingers on lantern light on wet cobbles while the player negotiates at the stall. The prose emphasizes mood; world truth still records the stall, the negotiators, and who blocks the alley—without promoting every passer-by. See [Sparse world, three layers](worlds-and-characters.md#sparse-world-three-layers).

**Illustrative — adverse:** A scene cut “meanwhile at the palace” places the king in council and updates his inventory because the cinematic frame shifted, even though no admitted transition or supported activity moved him. Presentation must not substitute for movement or possession state.

Identity of **who** is present as a durable actor is governed in [Worlds and characters](worlds-and-characters.md#people-objects-and-capabilities); this section governs **where** the situated present is anchored and how portrayal relates to that anchor.

## Space, movement and maps

When location affects consequence, a **known character’s whereabouts are authoritative**. **A known character’s location cannot change without an admitted transition.** Narration cannot silently teleport them. Relative position matters when proximity, rescue, or encounter feasibility depend on it.

Someone interrupted between destinations remains **on a journey**—neither departure stamp nor planned arrival alone fixes their place in the world. A traveler halted by weather, injury, or player choice stays between origin and destination until an admitted arrival or return transition resolves the leg.

When several actors could act at once, co-location and timing must stay consistent at the same fictional instant; that multi-actor burden belongs to distant shared-play aspirations, not the current solo proof acceptance. **Separate actor whereabouts** must not drift: if a companion is established in Balmora, a harbor scene in Seyda Neen does not silently place them beside the player unless an admitted transition says they traveled.

**Portal hops**, **non-metric realms**, abstract graphs with meaningful edges but no ruler, and **multiple in-fiction eras or realms** are legitimate presentation modes. They describe how places connect in fiction; they are not publication branch history and do not by themselves define cross-timeline causality. Changing view to another realm may swap map or maplessness while retaining departure facts, companions, relevant possessions, and any meaningful return path—**without relocating another character still in the prior region.**

Storytelling must not drift established distances, routes, or travel conditions passage to passage without an admitted transition. Route flavor can inform choices—a safe long road versus a short cursed cut—without terrain simulation. When a label changes calculated duration or difficulty, that effect needs an explicit supported rule; descriptive atmosphere alone must not silently alter math.

**Selected — timing boundary:** Fictional **time estimates and progress narration** belong under [Travel duration and progress](time-and-autonomy.md#travel-duration-and-progress). A quoted duration, a “you should arrive by dusk” line, or a progress recap is not proof of arrival. Only admitted mechanical settlement—or an explicit supported rule path—may place someone at a destination. A time estimate must not prove arrival.

**Illustrative — normal:** The player leaves Seyda Neen for Balmora. Mid-leg, play pauses with the character still on the road; after resume, chronology still shows an unfinished journey until an admitted arrival beat. Calendar and pace questions route to [Time and autonomy](time-and-autonomy.md).

**Illustrative — adverse:** Recap prose says “three days later you reach Balmora” and the engine treats the character as arrived, even though no admitted travel completion or supported duration rule ran. That uses narration as teleportation-by-summary.

**Illustrative — adverse (teleport negative):** A vivid description moves the town guard captain into the dungeon cell because the next scene is dramatic there, although the captain was last established patrolling the plaza with no transition. Narration must not teleport an unrelated character—or any **known** character—without an admitted transition.

Maps may appear or vanish as presentation scope when that helps the moment; that choice does not erase established geography. Flexible imagination still distinguishes facts the system enforces from judgments the storyteller makes—a locked door may use an implemented key check; a door that opens when someone forgets their name needs a defined way to assess that condition, not prose alone.

**Deferred — geometry and formulas:** Interactive map products, chosen coordinate systems, graph schemas, and travel-duration formulas remain **unselected** here. Deferred spatial experimentation is owned by [spatial play](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/designs/backlog/spatial-play/README.md); that backlog selects no route, coordinate system, or movement rule and adds no new map mechanic in this refoundation. **Observed:** no authoritative world-neutral spatial representation is selected in product canon today.

**Negative (failure gate):** a known character’s location changes with no admitted transition. Narration must not teleport an unrelated character. A time estimate must not prove arrival.