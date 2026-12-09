# Storyteller profiles and settings

Creative profiles and authored guidance shape how the Storyteller writes; they do not own game authority. A **profile** is an editable preset over shared DM capabilities. The owner may change it during a continuing solo story—spend a real week earning and trading, invite more adventure, then return to quiet life. A melancholic fishing evening can acquire comic possibilities without replacing its fisherman, undoing debts, or forcing an immediate joke.

Prepared experiences may expose optional customization; custom [Story Prompts](library-and-workbench.md) record verbatim player intent. When two sources genuinely conflict, the effective experience resolves that conflict explicitly. Prompt ordering is not hidden policy.

Shared application behavior is creatively neutral. Radically different profiles receive the same bounded narrative and mechanical capabilities. The application supplies no fallback taste for excitement, restraint, humor, option density, or pace. **Effective creative direction** is the resolved combination of the selected profile, campaign direction, opening, and established fiction. Evaluation first asks whether a result fulfilled those captured commitments; reviewer enjoyment is a separate observation and cannot silently redefine engine defaults.

Profiles express fictional tone and initiative. They are separate from **model route, effort, entitlement, and spend** ([Storyteller constitution](../storyteller/behavior-and-quality.md)). Landed SA packets are archived Changes (end-state companion note, 2026-11-14), not a second contract. Gameplay quality remains unproved in [STATUS](../../../STATUS.md).

**Owns:** creative controls a player may set, their meanings, and the consent semantics of changing or locking them; the player-facing lifecycle of [reusable profiles](#reusable-profiles): creating, editing, history, sharing, copying, availability and selection.

**Companions:** [behavior and quality](behavior-and-quality.md), [Library and workbench](library-and-workbench.md), [usage policy](../../technical/platform/spending-and-entitlements.md).

The sections through [Free and locked campaigns](#free-and-locked-campaigns) are the selected product contract, realized so far only for profiled solo stories. [Current implementation boundary](#current-implementation-boundary) records dated realization and offline rehearsal limits.

**Illustrative positive.** A quieter profile is saved while accepted travel continues under captured commitments.

**Negative (refusal).** New tone rerolls old checks, widens the invention ceiling, or removes accessibility controls.

## Reusable profiles

A profile is a reusable creative resource that exists independently of any story; it needs no story, running agent or document collection. A profile has a name, a description, Markdown creative instructions, optional presentation metadata, selected writing skills, optional typed [creative profile defaults](#settings-with-distinct-meanings) and an optional portrait (intended, not yet built). **Built-in** profiles are published by the platform and are read-only to players. **Custom** profiles belong to their owners.

| Journey | Expected result |
| --- | --- |
| Browse | Built-ins, my profiles, profiles shared with me and public profiles. Private profiles, and counts of them, are never revealed to someone who cannot read them. |
| Create | A new private profile. Its creator is the first owner and the content is its first revision. |
| Edit | A save submits the complete intended profile, made against the revision the editor is looking at. If someone else saved in between, the save is refused and the editor reloads and retries; there is no last-writer-wins. Every accepted save is a new revision; saving unchanged content creates none. |
| History and restore | Named collaborators can read every retained revision. Restoring an old revision appends it as a new revision; history is never rewritten. |
| Collaborate | Owners name other accounts as owner, editor or reader, change their roles or remove them. There may be several equal owners, but the last owner cannot leave or be demoted. Role changes are not revisions. |
| Make public | An owner turns on live read-only public access while looking at the current revision. If an unseen newer revision was saved meanwhile, the change is refused, so a concurrent edit is never published by accident. Public readers see only the current revision, never history, and can never edit. Later saves become visible immediately. Turning public access off stops new public reads and copies and changes no revision. |
| Copy | Anyone who can read an active profile can copy a revision they can see (a public-only reader: the current revision) into a new private profile they own. The copy has no link to its original: later edits, unsharing, archive or removal of the original never affect it. Retrying the same copy request returns the same copy, even if the original became unavailable meanwhile, as long as the player still has access to the copy. |
| Select for a story | A player directly selects an active built-in, or an active custom profile they own or co-own. To use anyone else's profile, they copy it first. The story pins the exact revision. |
| Archive | An owner (a maintainer, for a built-in) archives a profile reversibly. An archived profile leaves lists, public reads, copying, editing and new selection. Owners can still find and restore it, with its revisions, collaborators and public setting intact. |
| Built-in update | Maintainers publish a reviewed release. Changed content becomes a new revision of the same built-in, never a copy per story; a release with unchanged content adds no revision. |

**Sharing discloses history.** Naming any collaborator gives that account every retained revision; naming an owner also gives full administration. The interface says so before sharing. To share only the current content, copy the profile and share the copy. Removing a collaborator ends their current access; it does not recall copies they made or a story's pinned revision.

**Stories keep what they selected.** A selection pins one exact revision. Later edits, archive, visibility or collaborator changes never alter it, and the story keeps playing on it: it may make new decisions and retry the same choice, not merely finish work already running. Adopting a newer revision or another profile is an explicit new selection, checked against current eligibility. There is no silent substitution or automatic update. Access to the story itself is governed by the story, not by the profile.

**Default.** A new story without an explicit choice uses the current revision of the built-in `novelist`. If that is unavailable, the default is unavailable; no other profile is substituted.

**No authority.** Profile text, presentation, creative defaults and writing skills shape creative direction only. They never grant game authority, permissions, model access, tools or spending. Writing skills are versioned craft guidance with no executable content. [Precedence](#tags-and-custom-content) keeps application invariants and campaign permissions above profile defaults.

**Not part of this product:** ratings or a marketplace, notifications, realtime co-editing and remote image links.

> **Needs clarification.** Editing, archive, sharing and copying never rewrite or delete history. Account closure, abuse reports and takedown, legal erasure and retention of profiles, copies, collaborators and portraits are unresolved platform obligations with no selected owner. Until they are decided nothing deletes profiles; this neither rules such obligations out nor authorizes deletion.

## Settings with distinct meanings

Eight independent controls shape creative direction. None should be collapsed into a single hidden “vibe” or “eagerness” knob.

| Setting | Representation and meaning |
| --- | --- |
| Tone and themes | Tags and bounded player-written guidance: melancholy, absurd comedy, domestic life, exploration. |
| Activity emphasis | Weighted preferences or ordered categories—economy, growth, social life, adventure. These guide opportunities, not compulsory character actions. |
| Dramatic rhythm | Named policy and guidance for quiet stretches, scene density, and transitions. |
| Narrative initiative | Named policy and bounded guidance for whether the Storyteller should merely respond, cultivate occasional larger developments, or actively maintain a directed narrative. It may explicitly select no grand narrative. |
| Surprise frequency | Supported policy for how often eligible incidents are checked or triggered; independent of their severity. |
| Surprise character | Descriptive guidance for how conventional or strange developments may be. Not a replacement for the random-number generator. |
| Risk permissions | Typed limits on allowed consequences and unattended decisions. Creative text cannot override them. |
| Pace | Explicit game-time and real-time mapping, separate from dramatic rhythm and response allowances. |

Not every control is a number. Expose a small understandable editor first, with advanced bounded text and tags, rather than dozens of unexplained sliders. Saving a preset stores data, not another agent implementation. Applying a different preset replaces its **creative profile defaults**; show the effective result before saving. Preserve separate **campaign direction** choices—campaign clock, risk, and pinned mechanical boundaries—unless the user explicitly changes them.

Distinguish these layers:

- **Creative profile defaults** — what a named preset contributes to tone, rhythm, initiative, and similar writer-facing guidance.
- **Campaign direction** — opening intent, explicit “no grand narrative,” and other story-level choices that can override a preset.
- **Explicit overrides** — typed player edits that replace defaults for specific fields.
- **World truth** — admitted facts, pinned packages, and campaign canon; not adjustable by tone alone.
- **Model route, effort, and entitlement** — which models, budgets, and tool surfaces the server allows; never widened by creative prose.

Creative temperament, limited initiative, private possibilities, canon invention, and funding or tool permissions are different controls. A profile's voice does not grant canon invention. Initiative does not make a private possibility true or choose the player's response; it only permits the Storyteller to cultivate pressure. Funding and tools stay with [Provider and budget boundary](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/operation-and-controller.md#provider-and-budget-boundary).

Narrative initiative is not surprise frequency: a rare meteor can be part of deliberate long-range direction rather than a random incident, while a high-surprise slice-of-life campaign may contain many small disruptions and no central arc. Explicit campaign choice, including “no grand narrative,” overrides a preset default.

**Resource controls** are separate from creative presets. [Account usage policy](../../technical/platform/spending-and-entitlements.md) defines allowed models, context and output sizes, exploration effort, optional narration and maintenance allocations, spending windows, and recovery settings. Players may lower their limits; creative guidance or a dramatic-rhythm setting cannot enlarge account authority. Keep a few understandable presets backed by independently bounded controls—not one “eagerness” slider that secretly increases every kind of spending. This resource-policy layer is prepared, not yet implemented in the editor.

## Canon invention policy

How freely the Storyteller may fill gaps in supplied world material is a separate **campaign permission**, not a temperature setting, model tier, narrative-initiative level, or personality trait. A strict historical reconstruction and an improvisational sandbox may use the same Storyteller profile while granting very different authority to establish new people, places, and lore.

Use a small matrix rather than one creativity slider. Five **domains**:

| Domain | Includes |
| --- | --- |
| Characters and agents | People, creatures, intelligences, and other acting subjects. |
| Places and routes | Rooms, camps, caves, stations, regions, and connections between them. |
| Groups and institutions | Families, factions, cultures, governments, companies, and organized collectives. |
| World elements | Species, ecology, artifacts, technology, and magic as descriptive setting material; executable capabilities still require supported rules. |
| History and cosmology | Past events, origins, metaphysics, and laws of the fictional world. |

Each domain selects one of three **permissions**:

- **Reference only:** use supplied or already admitted campaign facts. Connective prose and immediate sensory texture may be inferred when they establish no new reusable subject or world fact. If a missing fact matters, retrieve it, avoid relying on it, or hold honestly.
- **Compatible local additions:** create minor or local campaign additions that fit supplied material—an incidental traveler, roadside camp, or unnamed service corridor. Do not answer an unresolved major-lore question or redefine the world's structures.
- **Broad campaign-local invention:** establish substantial campaign-local additions compatible with current canon and campaign direction. This still cannot contradict established facts, fabricate a citation, retcon history, choose for the player, or create executable mechanics through prose.

A fact crossing multiple domains must satisfy every applicable permission—the **cross-domain intersection** of ceilings. These permissions govern what may become true, not how dramatic, strange, or frequent developments should be.

**World maxima:** the world package declares a maximum permission for each domain. A new foundation with no reusable package records an **explicit ceiling for custom world** during creation rather than inheriting a hidden engine default. A prepared start may **narrow or lock** that ceiling; the story owner selects an equal or **stricter owner choice**. Storyteller guidance cannot widen the effective intersection. A carefully maintained setting can forbid new cosmology while permitting minor local characters; an original sandbox can grant much broader invention without making that the engine default.

Creation should present three understandable **presets** before advanced overrides:

- **Canon-bound:** reference only in every domain.
- **Grounded expansion:** compatible additions for characters, places, and local world elements; reference only for groups and deep lore unless the world grants more.
- **Open world:** broad invention in every domain up to the world's declared ceilings.

Anything invented and worth remembering becomes campaign canon only through ordinary publication and provenance. Passing texture need not become a file. Changing this setting affects **future uncommitted** Storyteller tasks only; it never rewrites established campaign facts or an already captured result.

## Tags and custom content

Provide reusable tags with an **identity, scope, and revision**. **Narrative tags** express meaning to the DM. **Mechanical tags** reference supported rule definitions (such as difficult terrain) and cannot gain numeric effects from their names alone. A user-created `wealthy` or `invincible` tag is creative guidance, not authority to mint money or grant immunity. Unsupported mechanical behavior needs a real rule definition.

Allow **bounded private tags and snippets** with clear scope (storyteller, character, location, or activity) and bounded length and count. Initial editor scope is storyteller-facing; the same distinction guides later world and entity content without requiring a universal tag database now. Catalogue tags are suggestions, not the limit of creative expression. Do not expose hidden system instructions, credentials, executable tools, or funding controls through this editor.

Compile guidance in this **precedence** order:

1. Application invariants
2. Campaign permissions
3. Applicable mechanical facts
4. Explicit player overrides
5. Preset defaults

Explicit typed overrides replace defaults; tags supplement rather than secretly overwrite fields. **Typed conflicts** among mutually exclusive settings are rejected. **Semantic tensions** in descriptive guidance are disclosed without claiming arbitrary prose can be validated perfectly. Existing world facts outrank a new tonal preference. Editing `the cat has already paid me 100 coins` must never apply that claim as an effect.

## Changes during play

A settings save creates a new **immutable revision** with an understandable effective boundary. By default a creative change governs the next uncommitted action. Everything already committed keeps the settings it captured.

- Admitted actions and their retry artifacts retain captured settings. An existing menu remains an honest offer: selecting it uses its captured mechanical commitments, while the next resolution may use newly active creative settings.
- **Pending generation** and **prepared arrival** are not discarded, regenerated, rerolled, or re-paid merely to adopt a new tone. Explain when an existing activity finishes under earlier settings.
- Settings can be saved while an activity runs but cannot undo its outcomes or reroll its checks. Later hourly segments keep that activity's captured rule and encounter plan; a new style applies after completion or a supported interruption. This predictable first implementation avoids continuously invalidating paid preparation. Immediate interruption and replanning may be a later explicit action; a settings save never implies one.

Initial [campaign configuration](../gameplay/rules.md#campaign-configuration) pins enabled mechanical packages and precise-clock participation (E2). A separately selected migration—not an ordinary settings save or fork—is required to change that boundary. Allowed creative and explicit **pace** changes retain their existing captured policy.

## Free and locked campaigns

At creation, distinguish editable play from a campaign whose declared settings are **locked**. The lock identifies exactly which fields are fixed: rule version, risk, storyteller customization, and allowed speed controls. **Personal** accessibility, sound, and private notification preferences stay personal and are not locked by campaign policy.

A future fork into an editable campaign must be visibly a new continuation, not a rewritten locked record. No package or clock conversion through fork alone.

A settings lock is only that. It is not anti-cheat, not permadeath, and not Ironman. Ironman may eventually bundle permadeath and other commitments without equating a lock to the whole mode. In the recorded POC realization the lock is enforced server-side and cannot be silently disabled; that is a narrow realization claim, not anti-cheat certification or an implemented permadeath system. For the initial feature, label it **Locked settings**, with a visible summary before Start.

See [game rules](../gameplay/rules.md).

## Current implementation boundary

This section is a dated realization note, not product contract. Editor boundary, revision history, lock and pause behavior, offline-narrator limits, and tag handling are recorded in [versioned settings: Current adapters](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/versioned-settings.md#current-adapters).

Product-facing gaps as of this writing:

- The editor does not yet expose **narrative initiative**, a campaign **narrative-direction** revision, or **canon-invention** permissions per domain.
- Existing emphasis, encounter-frequency, and guidance fields are **not** silently reinterpreted as those authorities.
- The **resource-policy** editor is not implemented.
- **Reusable profiles** (2026-12-09): built-in publication, operator archive and restore of built-ins, the selectable list, the default and exact story pins are built. Custom profile creation, editing, paged history, collaborators, public visibility, copying, archive and the archived-profile list exist only as server operations: no player route or screen reaches them. Portraits are not built. See the [Storyteller package](../../../packages/domain/storyteller/README.md#status-and-remaining-obligations).

Current tasks therefore receive canonical material without a captured per-domain answer for how freely gaps may be filled. That missing capture is a known blocker before meaningful long-run evaluation in a private or sparsely documented world.