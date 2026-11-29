**Receipt (PWR-E3-04 T01):** draft `docs-next/product/experience/README.md` (canonical target `docs/product/experience/README.md`).
**Required headings:** `player-experience`, `core-promise`, `who-owns-each-reader-promise`, `find-your-way-through-a-life`, `evidence-and-limits` (each once).
**Transferred anchors:** `principles.md#core-promise`, `principles.md#who-owns-each-reader-promise`; demo vs live and human-validation honesty routed to [Play and decisions](play-and-decisions.md#demo-vs-live).
**Specimens:** positive — find what to do after absence and who owns current vs historical source; negative — this hub is not permanent prototype canon nor human UX proof.
**Source SHA:** main `e312d64f2e1cd7d1ebdb8986296e7cd8d406c959`; principles blob per shared source map.
**Exclusions:** single-file write only; no commit; normative reader rights stay in sibling owners, not here.

# Player experience

**Routes questions; does not own them.** This hub orients a reader through arrival, living a scene, return, and saved history. Permanent guarantees, screen behavior, and proof boundaries live in the articles linked below—not in this router. Shared campaigns remain a [deferred design](../../../work/designs/backlog/shared-play/README.md), not a promise here. Browser/runtime boundaries sit in [client state and server boundary](../../technical/client/state-and-server-boundary.md); game rules sit under [Gameplay](../gameplay/README.md); staff Admin UX under [Admin](../admin/README.md).

## Core promise

The player follows a character’s life through scenes, choices and periods of waiting. Opening the website should feel like **returning to a situation**, not administering a simulation. The reader is owed a situation to read, intentions to choose from, time that moves only when something was accepted, and honest states while the world works.

Those rights are not repeated in full on this page. The table in [Who owns each reader promise](#who-owns-each-reader-promise) is the routing index; each linked owner holds conditions, exceptions and current proof limits.

## Who owns each reader promise

This section states the promise at hub level only. Follow the link for the detailed claim.

| Promise | Canonical claim |
| --- | --- |
| Current published passage and honest choosing | [Reader jobs and non-negotiable outcomes](play-and-decisions.md#reader-jobs-and-non-negotiable-outcomes) |
| Saved original history | [Reading a long life](return-and-journal.md#reading-a-long-life). First POC journal limits: [POC Journal — intentionally modest](return-and-journal.md#poc-journal-intentionally-modest). |
| Command identity | [Choice honesty](play-and-decisions.md#choice-honesty) |
| Waiting, denial, error, and an uncertain submit | [Denied, waiting, error, lost connection, and a stale offer](play-and-decisions.md#denied-waiting-error-lost-connection-and-a-stale-offer) |
| Scene expression | [Product promises](presentation.md#product-promises), bounded by [Visual hierarchy and ownership](design-system-and-expression.md#visual-hierarchy-and-ownership) |
| Arrival, stories list, and creation paths | [Entry and onboarding](entry-and-onboarding.md) |
| Spaces, Now/Journal map, World and You | [Navigation and stories](navigation-and-stories.md) |
| Personal display, motion, and accessibility | [Settings and accessibility](settings-and-accessibility.md) |
| Prepared packages and Story Prompt intent | [Library and workbench](../storyteller/library-and-workbench.md), [Profiles and settings](../storyteller/profiles-and-settings.md) |

Three limits hold across every row until an owner explicitly qualifies them: scene styling does not recolor system danger or focus; a generated synopsis does not replace the original published passage; an uncertain submit is not shown as success. A final palette, art direction, and any accessibility exception for fiction stay unaccepted.

## Find your way through a life

Use questions—not a prescribed screen tree—to reach the owning article.

| Question | Where it is answered |
| --- | --- |
| How do I arrive, sign in, or start a prepared or custom life? | [Entry and onboarding](entry-and-onboarding.md) |
| Which space am I in—stories list, Now, Journal, World, You, or a focused task layer? | [Navigation and stories](navigation-and-stories.md) — [Three navigation contexts](navigation-and-stories.md#three-navigation-contexts), [Surfaces and primary jobs](navigation-and-stories.md#surfaces-and-primary-jobs) |
| What must I read, choose, and wait for honestly right now? | [Play and decisions](play-and-decisions.md) |
| What do I do after absence, and how do I read saved originals? | [Return and journal](return-and-journal.md) — [After absence](return-and-journal.md#after-absence) |
| What may atmosphere, art, and scene media claim? | [Presentation](presentation.md) |
| How may worlds look different without changing reader rights? | [Design system and expressive worlds](design-system-and-expression.md) |
| What settings are mine vs campaign-locked, and what accessibility is owed? | [Settings and accessibility](settings-and-accessibility.md) |
| Where do prepared experiences and creative profiles live? | [Library and workbench](../storyteller/library-and-workbench.md), [Profiles and settings](../storyteller/profiles-and-settings.md) |
| What can a character know, and what does recall cost? | [Knowledge and perspective](../gameplay/knowledge-and-perspective.md) — especially [Context and cost](../gameplay/knowledge-and-perspective.md#context-and-cost) |

**Entry** covers first contact and creation. **Live** is reading and choosing in Now, with **World** and **You** as contextual detail when there is meaningful content—not mandatory dashboards. **Return** after real absence is owned by [Return and journal](return-and-journal.md). **History** is saved published originals in Journal, distinct from the current passage in Now. **Personal settings** (contrast, motion, no-art, notifications) outrank decorative scene suggestions per [Settings and accessibility](settings-and-accessibility.md). **Expressive worlds** may change composition and atmosphere; they do not change command semantics—see [Visual hierarchy and ownership](design-system-and-expression.md#visual-hierarchy-and-ownership).

**Demonstration vs durable play:** the public `/demo` route is an authored prototype; manual time and reset behavior, and the fact that demo time is not real game time, are spelled out in [Demo vs live](play-and-decisions.md#demo-vs-live). Authenticated live stories owe truthful waits and reload behavior there—not the demo’s exploration controls.

The diagram below is a map of **reader jobs**, not a mandatory UI state machine or routing implementation.

```mermaid
flowchart TB
  subgraph chooseLife["Choosing a life (outside a story)"]
    arrive["Arrive / try demo / sign in"]
    stories["Pick or create a story"]
  end
  subgraph liveLife["Living a life (inside a story)"]
    now["Now: read passage and intentions"]
    wait["Wait honestly while work is admitted"]
    detail["World / You when content exists"]
    prefs["Personal settings (out of fiction)"]
  end
  subgraph remember["Continuity over time"]
    returnGap["Return after absence"]
    journal["Journal: inert saved originals"]
  end
  arrive --> stories --> now
  now --> wait --> now
  now --> detail
  now --> prefs
  now --> returnGap --> now
  now --> journal
  journal -. "source for reading, not re-offering old commands" .-> now
```

**Illustrative positive:** After a week away, you open Stories, see which life needs attention, land in Now for the current passage, and use Journal when you need the exact saved wording—not a paraphrase.

**Illustrative negative:** Treating this hub—or a historical book-shaped prototype—as the permanent product shape, or citing portfolio UX work as proof that human comprehension is validated.

## Evidence and limits

| Kind of statement | Where to look |
| --- | --- |
| What the product **selects** as reader-facing meaning | Sibling articles linked above |
| What is **demonstrated** in the running system | [STATUS](../../../STATUS.md) |
| First Living Book **historical** selection, geometry, and deferred items | [Living Book POC record](../../../research/player-experience/README.md#living-book-poc-record) and [technical POC route](../../technical/client/living-book-poc.md) — evidence, not current universal architecture |
| Demo scripting and baseline inspection notes | [Presentation runtime](../../technical/client/presentation-runtime.md) (technical); product boundary at [Demo vs live](play-and-decisions.md#demo-vs-live) |
| Honesty about human UX validation | [Human validation honesty](play-and-decisions.md#human-validation-honesty) |

Landed UX, presentation, and portfolio work is **not** a claim that human UX comprehension is validated. Historical Living Book geometry stays evidence on the research record and the technical POC route above. This hub does not keep a second copy of those rules.