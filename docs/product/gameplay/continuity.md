# Continuity and consequences

Each **committed scene** is a boundary in the story’s history: the Library material admitted at that moment, together with the fictional state the player experienced, should remain auditable as a unit. Later narration, newly established facts, or branch choices must not rewrite what that scene already meant. When play forks, it continues from that boundary rather than mixing old prose with today’s mutable state.

**Owns:** record classification, the distinction among chronology, current situation, and prepared continuation, and committed history with independent forks. Detailed meanings for worlds, space, possessions, and knowledge live in their concept owners; Storyteller retrieval craft lives in [memory and continuity](../storyteller/memory-and-continuity.md).

**Explore by question:** [when to materialize a person or place](worlds-and-characters.md#sparse-world-three-layers) · [what happened versus what is true](#what-happened-what-is-true-what-might-happen) · [places and cinematic presentation](space-and-movement.md#places-scenes-and-cinematic-presentation) · [maps and movement](space-and-movement.md#space-movement-and-maps) · [identities and capabilities](worlds-and-characters.md#people-objects-and-capabilities) · [possessions and exchanges](possessions-and-exchanges.md#possessions-and-exchanges) · [knowledge, perspective, and recall cost](knowledge-and-perspective.md#knowledge-and-perspective).

A richly implied setting does not require simulating everyone who could exist. Record enough that choices feel consequential; avoid census-taking or background life simulation merely to justify what narration can introduce when it matters. *Illustrative:* a crowded market need not promote every face until trade or return depends on one of them—see [Sparse world, three layers](worlds-and-characters.md#sparse-world-three-layers).

```mermaid
flowchart LR
  subgraph records [Six kinds of record]
    DP[Described person]
    CA[Canonical actor]
    RO[Recorded object]
    PP[Private future possibility]
    DE[Durable public event]
    DS[Derived summary]
  end
  DP -. promotion when correctness requires .-> CA
  DS -->|aids retrieval only| records
```

## Six kinds of record

These categories stay distinct. Promoting along one axis does not create another.

A **described person** appears in prose or scene detail; description alone does not make a **canonical actor**. A canonical actor is any being whose later correctness needs a stable identity—a patron, a microbe the player studies, a mind they address—without automatically gaining a humanoid inventory merely for being recorded.

A **recorded object** keeps identity through trade and movement; selling a spear must not let a recap silently restore it. A **private future possibility** is a prepared continuation or direction, not history. A **durable public event** is a completed development in chronology; an abandoned arrival or overheard rumor is not one. A **derived summary** aids retrieval; it does not transfer goods, mint actors, or replace the current canonical record.

Giving a coat to one patron promotes that patron and that coat; a recap cannot undo the gift, and a private plan that someone will arrive does not count as their arrival. This vocabulary does not invent a new canon-admission policy; identity promotion rules are in [Sparse world, three layers](worlds-and-characters.md#sparse-world-three-layers).

## What happened, what is true, what might happen

**Chronology** records finished developments and committed choices. **Current situation** states facts that matter now. **Prepared continuation** holds possible futures—not past facts. These are meanings, not a mandate for three particular database tables.

If a wizard was expected at a tower but ends trapped in an apple, the scheduled arrival did not occur—a private possibility or rumor must not be promoted into a durable public event. If a friend carries the apple away, location and the wizard’s circumstance change together through admitted transitions. Summaries must not promote abandoned plans into remembered facts.

*Normal:* after the friend leaves with the apple, current situation reflects the new whereabouts; chronology records the trapping and departure as committed developments. *Adverse:* a recap treats “the wizard will arrive at noon” as if the arrival happened because it was once planned—that conflates prepared continuation with chronology.

## Committed history and independent forks

A committed scene is reviewable **as it was published**: the scene’s game-state checkpoint and canon root at that boundary, including fictional state, clock position, effective creative and rule pins, choices, and active fictional commitments at publication. That tuple is the selected basis for faithful reading and, as a **selected future experience**, for starting an independent fork—not a mandate that every build already reconstructs arbitrary checkpoints. [Scene history and alternate continuities](../foundations/vision.md#scene-history-and-alternate-continuities) states the player-facing aspiration; [concepts](../foundations/concepts.md) defines **committed scene** and **story fork**; exact custody is in [Scene-rooted canon and fork-safe publication](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/canonical-documents-and-packages.md#scene-rooted-canon-and-fork-safe-publication--selected-target-2026-11-19) and [forked continuities](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/lifecycle-and-compatibility.md#forked-continuities). [STATUS](../../../STATUS.md), not this page, records which fork and historical-read cases have evidence.

A **story fork** copies one exact committed position into a new story identity. The child initializes from **that scene’s checkpoint and that scene’s canon root together**—capabilities, relationships, meaningful possessions or resources where the world tracks them, fictional time, and admitted commitments applicable at that boundary. It may reuse immutable ancestor material and pins frozen in that tuple. It **must not** inherit later parent timeline facts, sibling timeline facts, or the parent’s current mutable ledger. Mixing an old passage with a newer character or item ledger is not a fork; a branch is a separate continuation.

Parent workflows still in flight, unsettled rolls, running parent timers, provider attempts, worker leases, billing reservations, and other external operation identities stay on the parent. They are not completed facts on the fork and are not copied into the child.

**Reading or inspecting history is not live play.** A historical read does not replay dice, call a provider, spend resources, or advance live game time. Review shows what was true **as of** that publication; it does not reroll, import later parent state, or reopen settled receipts. *Adverse:* opening an old scene must not silently apply today’s coin balance, today’s injuries, or today’s rule overlay as if they were already true then.

Scene-specific creative settings and the rendered or source assets of a publication stay associated with that publication so review can remain faithful. Storage shape, checkpoint schema versions, and migration compatibility remain technical design—this article selects no new checkpoint schema or fork implementation.