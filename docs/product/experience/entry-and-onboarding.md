# Entry and onboarding

**Owns:** arriving, signing in, and beginning a story.

**Does not own:** a platform-ecosystem umbrella—that remains **proposed**; do not treat it as silently accepted.

This article is the product contract for first contact, the Stories home, creation paths, launch honesty, and what separates drafts from playable lives. It describes the **selected target** for shallow creation and one durable launch, and records **what the current proof-of-concept does today** where those differ.

## First contact

A new visitor should grasp the promise quickly from a **representative living scene**, not from a feature catalogue or a humanoid character-sheet funnel. Two clear entrances sit side by side:

1. **Prepared Play** — enter an already-authored experience.
2. **Custom story** — describe any story in one freeform **Story Prompt**.

**OAuth** offers a fast path to durable stories and paid generation when the product requires an account. The UI may let someone type a Story Prompt before sign-in; when authentication becomes necessary, **that text must be preserved**—not discarded, not silently replaced.

## Stories home

Returning players land in the **Home** mode of Stories. PX-D01 E1 selects one dominant honest next action: Continue when the complete authorized collection has exactly one story; My Stories when multiple or more pages exist; resume the sole known draft or create when there are no playable stories; Begin when both collections are verified empty. Pending/error/partial reads do not prove emptiness. No automatic story entry, tracked-last-played claim or new resume persistence. My Stories uses a compact list of actual titles, optional named Storyteller identities, explicit Open and distinct drafts. Rich recognition by premise/current situation, attention and real recency remains the PX-D02 horizon and requires an authorized projection.

## Creation information architecture

Creation intentionally stays shallower than the legacy staged wizard. Two primary paths share one launch model:

| Path | Primary action | Optional layer |
| --- | --- | --- |
| Prepared experience | **Play** | **Customize** — only dimensions the product actually supports |
| Custom story | One verbatim **Story Prompt** | Same optional **Customize** where exposed |

Neither path requires a **mandatory generated preview**, a title step, a profession picker, a rules package, a profile wizard, or a review gate before the first scene. Optional customization never forces the player to reconstruct an authored package through world picker → character → profile → review.

The sections below take the paths in order, then the launch they share.

### Prepared experience: Play first

A prepared experience is already a **coherent authored package**: [Library](../storyteller/library-and-workbench.md) sources, starting situation, perspective or role constraints where any exist, creative guidance, rules or capabilities where relevant, and presentation metadata. Its primary action is **Play**.

**Customize** is optional. When offered, it exposes **only supported changes**—not a full disassembly of the package. The player does not rebuild the experience through a multi-step reconstruction UI.

### Custom experience: one Story Prompt

A custom story begins with a single freeform **Story Prompt**. It may be a paragraph, a sentence, or one word such as `BAH`. The prompt is retained **verbatim** as player intent. It may specify the initial situation, narrative viewpoint, cast, scope, desired participation and discretion for the Storyteller, or leave those creative decisions open. The Storyteller interprets within effective invention policy and supported authority, not as automatic canon or a grant of new permissions. See [storytelling form and participation](../foundations/vision.md#storytelling-form-and-participation).

The player is **not** required to supply a title, humanoid character sheet, profession, D&D rules, profile, structured lore or mandatory storytelling-mode selection before the first scene. The wider range of participation and viewpoint changes is a product horizon, not a promise that the current launch supports every requested form.

### Launch and first arrival

Submitting **Play** or a **Story Prompt** creates **one durable launch operation**.

The UI must show **truthful** queued, running, uncertain, and failed states and must **reconnect** after reload or a lost response by reading status for that same operation—not by assuming failure. A successful opening **admits publication** and exposes an explicit **Open first scene** link (or Create another). Opening is navigation, not a second launch or approval; no automatic navigation or extra Start ceremony. There is no mandatory generated preview followed by a separate **Start** approval in the target flow.

A saved prompt draft may exist for convenience, but opening generation is not a five-step ceremony.

**Provider and model latency does not advance fictional time.** If the client loses acknowledgement after submit, recovery **reuses the existing launch identity**: one status read, no second submit, no duplicate story, and no duplicate spend. A lost acknowledgement is never healed by submitting another launch.

The selected freeform/customized prompt accepts the verbatim 24,000-character contract. A temporary scripted backend may explicitly reject a known unsupported opening before durable admission; do not lower the form limit or claim full-range scripted generation. Preserve the prompt locally and unresolved pointer; show explicit Check status without automatic resend. The renewed backend owns full-range successful publication. An expired or cleared local pointer is not proof of no earlier admission. Existing 24-hour recovery retention and cross-tab limitations remain.

### Current POC honesty

*Evidence note—dated realization, not the target contract above.*

What the tree does **today**, separate from the selected shallow-creation target:

| Behavior | Current realization |
| --- | --- |
| Create story | Opens one Story Prompt form at `/stories/new` |
| Prepared catalogue | Appears **only** when the server supplies presets; never client-faked |
| Ambiguous or lost submit | **One** operation identity per launch → **one** status read, **never** a second submit |
| Saved drafts | Remain on the **legacy staged creator** path |
| Published opening | May carry one server-scripted `observe` choice that is **not** live model evaluation |

Routes, symbols, and form limits for drafts and launch are recorded in [client interaction contracts: Drafts and forms](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/client/interaction-contracts.md#drafts-and-forms). That technical page is **evidence** for the current client; it does not extend the target product promises above.

## Drafts vs playable stories

Three states must stay explicit:

| State | Meaning |
| --- | --- |
| **Private draft** | Unfinished Story Prompt or optional customization **without** generating a scene—convenience only, **not** a required gate |
| **Pending launch** | Queued, running, or uncertain operation—**neither** a disposable draft **nor** a playable story |
| **Playable story** | First scene **admitted and published** |

The Stories home must not fabricate a pending-launch row when the collection does not project it. Creation entry checks the existing exact recovery pointer and permits recovery **without duplicate generation**. A missing status (including guarded 404) for an unexpired pointer does not prove non-admission.

## Premise, stale previews, and captured openings

There is **no target requirement** for a human-reviewed generated preview before play.

Launch **captures** the exact Story Prompt or prepared-experience revision, effective customization, pins, config, and authorization used for the opening mission. **Later catalogue or Library edits cannot rewrite** an already-published beginning.

- A prepared experience is grounded in its **pinned Library** revision.
- A custom Story Prompt is preserved **verbatim** and may authorize original-world invention according to the effective creative policy.
- Recognizable names do **not** magically grant access to proprietary or absent canon.

**World setup is broader than terrain generation.** An apartment, underwater town, star system, microorganism colony, or abstract realm needs meaningful relationships and possibilities appropriate to that fiction. They do not need shared geography, humanoid anatomy, or the same rule package.

The **first scene establishes only what it needs.** Consequential identities and facts become durable as the story uses them; incidental background need not become a simulated census.

## Initiative, invention ceilings, and progressive entities

**Narrative initiative and canon invention ceilings** are authoritative in [Profiles and settings](../storyteller/profiles-and-settings.md)—this page does not restate every preset or domain table.

At creation, the player still chooses **how much narrative initiative** the Storyteller has, independently of incident frequency or danger: cultivated direction, occasional proactive developments, or an emergent ordinary life with no grand narrative. “No grand narrative” can still contain consequences; “directed” does not promise a railroad or a fixed ending.

A prepared world declares ceilings for characters, places, groups, world elements, and deep lore. The story may choose **stricter** values and cannot **exceed** them. That setting governs **factual authorship**, not prose quality.

When a start holds a hoped-for arc, antagonist move, or reveal, preserve it as **Storyteller-private noncanonical direction**. Only scheduled facts that truly must become due are admitted as **executable obligations** under Storyteller and Time rules. The opening must not present a future possibility as already true.

**Progressive materialization at start:**

- Seed stable records for the player and for **immediate places and people** whose participation is part of the selected start.
- Incidental mentions may remain prose until the player interacts meaningfully, a later turn depends on them, or a supported mechanic needs current state.
- A spoken name alone does **not** invent combat statistics.
- A nonhuman story may register organisms, signals, collectives, or nothing analogous.

**Legacy candidate path (compatibility only).** Where the legacy staged creator still produces a playable **candidate**, that candidate requires a selected profile, and an admitted candidate captures the exact profile and execution policy. In that path only, **Start** freezes the captured configuration onto the story; later catalogue edits do not alter it. This describes the **legacy path only**. It does **not** add a mandatory Start step or approval to Prepared Play or a one-prompt custom life.

Shared-story **invitations**, readiness, and who may start remain an **explicit open design**. There is no requirement for public matchmaking, and those rules are not accepted by this page.

### Illustrative positive (not demonstrated)

*Illustrative specimen only—not live acceptance or a guaranteed code path.*

A player submits the single word `BAH` as the entire Story Prompt—no humanoid sheet, no profession, no rules package. After provider latency, the client briefly loses the HTTP response. On reload, the UI **recovers by reading the existing launch operation** and eventually admits the opening into a playable scene. Fiction time did not advance while the model was still working.

### Negative

**Do not** require a mandatory generated preview or a second **Start** gate before the first playable scene in the target flow.

**Do not** treat a lost acknowledgement as permission to submit again: a silent second launch must **not** create duplicate spend or duplicate stories.
