# Library and workbench

## Selected Library and Workbench E1 (2026-11-30)

Historical isolated component acceptance (2026-11-30): the owner ratified the successor component at `569841a32c7db72fb5f033e7d5916f56961b9d35`. One Story Library and up to four directly mounted, independently governed world/rule reference Libraries form an exact knowledge view. A later source edition never rewrites an earlier capture; a mount is not a grant. Documents are stable identities with exact immutable revisions (historically D01) and domain metadata; folders are navigation only. A mission-private Workbench distinguishes consulted evidence, scratch (never selectable) and candidates (only explicitly selected, sealed and admitted changes). Campaign's sole coherent scene/Library admission (historically D04) advances the scene and Library root atomically; the enduring guarantee is exact immutable revision identity and that single admission, not a D-numbered package or physical schema. No automatic source upgrades, public editing, production campaign integration, provider activation, branching, rich book/series graph or semantic retrieval in this evolution. Broader product direction below remains intended where compatible; references to legacy tries/hashes and fork behavior describe retired implementation lanes or later horizons, not the new E1 representation. See [historical technical owner](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/docs/technical/storyteller/canonical-documents-and-packages.md#library-and-workbench-e1) and [historical ratification](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/designs/open/library-and-workbench/OWNER-ACCEPTANCE.md).

Wiki: Needs tracing. See the [current Library vision](https://github.com/DenisSkulovic/offscreen-rpg/blob/19ffdc5b582d09126b9a091a15eb48aa176fd39d/work/designs/open/library-and-workbench/VISION.md): historical hash, trie and SQL descriptions do not select a replacement architecture. The original accepted guarantees remain binding unless explicitly superseded.

The Storyteller is a writer with durable knowledge, not Game Authority and not an immortal chat. Players meet the result as admitted scenes and choices; This article describes the selected product architecture, not a claim of full realization. Behind that boundary the product provides a **Library** of versioned story knowledge and a **Workbench**—product vocabulary for the private technical **Workdesk**, not a player-facing workspace—where one mission stages research and revision before anything becomes canon. Shared vocabulary for missions, admission, scenes, and pins lives in [concepts](../foundations/concepts.md). Promoted creative-workspace outcomes from the archived [Writer dossier](https://github.com/DenisSkulovic/offscreen-rpg/blob/5b8cb88596efae72c43ced9e51a59b76f2d08214/work/designs/archive/story-creation-and-writers-workbench/README.md) inform this page; unratified research protocols are evidence only. What is actually built is recorded in [STATUS](../../../STATUS.md).

## Creative workspace

Creative work is not one giant prompt. A **Storyteller mission** captures purpose, pinned roots, and an output contract: opening, continuation, report, or memory maintenance. The mission orients from a small mandatory pack and may discover more of the Library on demand; the whole inventory is never injected merely because it exists.

Three surfaces cooperate inside one bounded turn:

| Surface | What it is | What it is not |
| --- | --- | --- |
| Library | Versioned, navigable story knowledge with exact roots and revisions | One prompt, an open filesystem, or a marketplace |
| Workbench | Product name for the private technical Workdesk: mission-local staged notes, drafts, and research artifacts | Player-visible editor, canon, or world authority |
| Skills and assistants | Versioned craft guidance and optional bounded research | Permission grants, spend authority, or publishers |

The Storyteller proposes; **admission** is Game Authority's gate. A saved sentence in the Workbench is provisional. A readable Markdown paragraph is not mechanical state. That split is developed in [from proposal to published continuity](#from-proposal-to-published-continuity) and in technical [generation and publication](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/generation-and-publication.md).

## The story collection is the story's world

**Owner decision (2026-12-05), confirmed product intent; technical realization is not ratified.**

**The principle.** *The manuscript tells the story. The collection contains the world from which the story emerges.* The Story Library is a story's evolving **creative corpus**, not an implementation memory. Lore of a place may never be fully explained in the manuscript, but its existence shapes every later passage set there.

**What the corpus holds.** Beside the published manuscript it holds independently authored and revised supporting documents: mythology, history, geography, characters, relationships, culture, retained creative possibilities and whatever else the story benefits from. The writer chooses their content and organization; there is no required ontology or folder template.

**The writer's obligations:**

- Distinguish established fictional facts, attributed accounts and retained creative possibilities.
- Never treat a plan as an event that already happened.
- Publish the passage and the selected supporting-document changes **atomically** in one coherent story edition. Both are available to later missions.
- Keep provisional exploration private and scratch disposable, as before.

| Content | Persistent | Versioned | Current authorized story members |
| --- | --- | --- | --- |
| Published passages | Yes | Yes | Accessible (the primary experience) |
| Committed supporting documents | Yes | Yes | Accessible through the story archive |
| Spoiler-sensitive committed documents | Yes | Yes | Accessible after a deliberate reveal |
| History of committed documents | Yes | Yes | Accessible; each version keeps its own disclosure class |
| Provisional working changes, unresolved or rejected proposals | While needed | Provisional | Hidden |
| Disposable scratch | Temporary | No | Hidden |
| Model internals, execution logs, financial receipts | Separate custody | As required | Hidden |
| Independently protected reference collections | Their owner | Their owner | Their existing authorization only |

**Story archive (selected visibility, V1).**

- **Who and what:** current story members with story read access may explore the committed corpus at exact publications, including eligible historical versions. It is a secondary feature; reading and playing the manuscript stays primary.
- **What it grants:** nothing on adopted reference sources, and no access to drafts.
- **Later audiences:** people who later receive shared published fiction do **not** automatically get the archive. That is a separate future decision.

**Spoiler protection** is a reader-experience feature inside the already authorized archive, not another access-control system:

- Each committed document version is either ordinary or spoiler-sensitive.
- Revealing is a deliberate **story-level viewing preference**. Individual documents may show spoiler indicators and collapsed previews, but there is no per-document reveal ledger.
- **The classification** is trusted publication metadata, never inferred from paths or front matter. The writer may propose it through the bounded publication contract.
  - A new document defaults to spoiler-sensitive.
  - A revised document inherits its previous classification unless deliberately changed.
  - Historical versions keep their own classification. A reveal never reclassifies history or exposes unpublished drafts.

## Library, sources, and authored experiences

The **Library** is persistent, branch-aware, versioned knowledge. Paths help authors navigate; immutable object identity, content hash, role, provenance, visibility, and historical root membership are authority. A story has a **Story Library** whose head advances only through admitted publication. **Reference libraries**—reusable world packages, rule packages, and similar authored roots—are the selected shape for read-only shelves with pinned hashes. Pinned reference shelves are a [historical selected target, never implemented](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/docs/technical/storyteller/canonical-documents-and-packages.md#pinned-reference-shelves--selected-target-not-implemented-lib04). Reading from a shelf is evidence, not an automatic commit into campaign canon.

Conventional entry documents are orientation, not magic filenames:

- `STORY_PROMPT.md` holds the player's verbatim intent. It is authoritative **as intent**, not as an automatic fictional fact.
- `STORYTELLER_PROFILE.md` records effective creative direction and may point at versioned writing skills. It does not grant clock, security, tool, or spend permissions.
- `START.md` orients a prepared experience or campaign root. It is not a required character sheet and does not imply one setup model call.

The Library also holds world lore, published passages, private possibilities, attributed reports, rules references, skills, and campaign overlay documents. Each document's declared **role** and **visibility** determine what inference is allowed. Private records can be role-specific truth—for example a rumor is evidence that someone asserted something, not proof of the assertion, and a **private possibility** is an authoritative record of what the writer is considering, not objective world fact.

**Authored shelves, start pins, and campaign overlay** are deliberately separate identities. **Source canon** is the exact pinned world-library material at start. **Campaign canon** adds published developments and admitted overlay documents permitted under the campaign's [canon invention policy](profiles-and-settings.md#canon-invention-policy). A campaign overlay reuses unchanged objects from its pinned roots; later edits to the reusable package do not rewrite an existing story's historical roots. **Selected** configuration (which roots and revisions a player chose) and **actual** admitted state (what Game Authority committed) can diverge until publication; neither branch of a fork may read a parent or sibling's later private or public documents merely because ids or search infrastructure are shared.

There is no arbitrary import marketplace, no execution of user-authored code from package bytes, and no permission for pretrained model recollection to substitute for supplied world material. Bounded user-authorized import, validation, and immutable root publication remain intended; no current implementation provides them, and their design belongs to the renewed Library. The historical design is [canonical documents and packages](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/canonical-documents-and-packages.md).

A **prepared experience** is a reusable complete composition: applicable world and rule library roots, creative profile and constraints, starting circumstances, optional presentation, and visibility choices exposed at entry—not a text seed welded to a generic wizard. Two lives may pin the same prepared world and diverge only through admitted play and overlay. Custom play still records a **Story Prompt** as verbatim intent even when no prepared package is selected. How players reach that composition is [entry and onboarding](../experience/entry-and-onboarding.md).

**Illustrative positive.** A prepared world root is pinned by two separate lives. Each develops its own overlay and Workdesk drafts; one life's private draft is rejected at admission while the other's admitted publication advances the Story Library. Neither life's historical roots change when the reusable package publishes a newer revision elsewhere.

## Workbench and private preparation

The **Workbench** (Workdesk) belongs to exactly one Storyteller mission. It is durable across retries of that mission and reconstructable after process restarts without preserving an immortal model session. Notes, diff views, and draft prose staged here are **provisional** until Game Authority admits them into the Story Library or rejects the proposal.

Staging is not commit. Staged private objects are not canon and are not permission to republish blindly; only the publication transaction admits coherent outcomes. If authoritative publication is confirmed rejected or failed, no new scene or Library state has been admitted by that attempt and the private staging remains unpublished. If the outcome is uncertain, resolve it from authoritative evidence before any further publication; do not assume rejection or success, expose provisional content, or republish blindly. Only a confirmed admitted outcome establishes the new authoritative scene and Library state. Unselected private staging remains private even when a selected proposal commits. A lost acknowledgement after a successful commit is not failure; resolve the admitted outcome without a duplicate effect or charge. Players do not browse the Workbench as a file manager; it is a writer custody surface, not a second game UI.

Mission custody—provider rounds, tool ledgers, replay without a second send, and the writer loop versus the game loop—is owned by [operation and controller](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/operation-and-controller.md). Context assembly from pinned roots is [context selection and recall](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/context-selection-and-recall.md).

**Illustrative positive.** During a hard continuity turn the Storyteller stages three draft paragraphs and a proposed document patch on the Workdesk, rereads an older pinned passage from the Library, then submits one proposal. Admission accepts the scene and two document changes; the third staged paragraph never becomes canon.

**Negative (refusal).** Exposing the Workbench to the player as an editable drive, or treating staged Workdesk bytes as already published passages, would collapse proposal and admission.

## Writing skills and bounded assistants

**Writing skills** are versioned craft guidance—rhythm, tone examples, task recipes—that the Storyteller may load when useful. A skill document cannot grant runtime permissions, money, clock authority, dice outcomes, or tools. Prompt text, Library content, and skills are orthogonal to the captured tool surface; see [what the prompt must not grant](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/prompts-and-tools.md#what-the-prompt-must-not-grant).

A **research assistant** is an independent bounded context for a separable question: reconcile an old promise, compare two source revisions, or critique a draft for continuity. It returns evidence handles, uncertainty, or an isolated draft proposal. It does not publish world state, admit passages, or escalate visibility. The parent Storyteller decides what to keep. Delegation is optional capacity, not a standing cast of NPC agents and not authority to start paid work without server admission.

Creative temperament and initiative stay with [profiles and settings](profiles-and-settings.md). Craft limits and investigative expectations stay with [behavior and quality](behavior-and-quality.md).

## From proposal to published continuity

A Storyteller generation mission submits a **proposal**: scene prose, visible choices with stored intentions, and any source changes that should accompany them. Quiet admitted progress can still finish without a generation mission. **Publication** is Game Authority's coherent commit under captured roots, actor, generation, operation, and narrative revision fences. The writer never mutates canon or mechanics directly.

A **committed scene** is a historical boundary, not only prose. It binds the immutable passage and choices to the exact Library root, semantic world-state frontier, effective creative and rule pins, and active fictional commitments at that point. Internal chain-of-thought is not player history. Summaries and search hits are derived aids; exact source objects and receipts remain authoritative for what was admitted.

Distinguish three epistemic layers throughout:

1. **Proposal** — model and Workdesk output awaiting validation.
2. **Admitted fact** — records Game Authority committed at a scene boundary.
3. **Private possibility** — writer-side record that something could happen; authoritative as a possibility, not as present world truth until admission.

Markdown and descriptive documents do not by themselves move counted resources, settle rolls, or advance clocks. In the retired implementation, live mechanical state and receipts had transactional SQL owners; the historical [one owner per kind of truth](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/docs/technical/storyteller/canonical-documents-and-packages.md#one-owner-per-kind-of-truth) records the then-selected direction, not a new physical architecture decision.

Memory maintenance, summaries, and what players may recall are routed to [memory and continuity](memory-and-continuity.md). How proposals become playable situations is also [generation and publication](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/storyteller/generation-and-publication.md).

**Illustrative positive.** A turn proposes a private possibility document and a visible choice set. Publication admits the choices and the possibility as a private record; it does not treat the possibility as an event that already happened.

**Negative (refusal).** Prose in a package edit cannot rewrite facts on an old branch, reroll a committed check, or present a Workdesk draft as if the engine had already settled it.

## Source and authority boundaries

Exact **pinned roots** bound every mission: Story Library head at capture, admitted world-state frontier, effective profile and rule pins, and the small orientation pack. **Pinned roots** are not a license to read the whole Library or treat an unpinned path as canon. Historical scenes retain the roots they referenced; retrieval answers what is asserted, whose belief it is, when it became valid on this branch, and which branch may see it—see the historical [scene-rooted canon](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/docs/technical/storyteller/canonical-documents-and-packages.md#scene-rooted-canon-and-fork-safe-publication--selected-target-2026-11-19).

| Kind of material | Becomes authoritative when |
| --- | --- |
| Verbatim Story Prompt | Recorded as player intent at start or redirect |
| Descriptive lore or identity in a admitted document role | Game Authority admits the document revision with publication |
| Published passage | Publication creates immutable narration with provenance |
| Private possibility | Admitted only as a declared private record; never as mechanical effect |
| Workdesk draft | Never, until transformed into an admitted proposal and accepted |
| Search snippet or summary | Never alone; cites committed sources |

No prompt grant, no prose grant of money or tools, and no player-facing file browser over private writer custody. The read-only [story archive](#the-story-collection-is-the-storys-world) shows only the committed corpus; it is not a view of private custody. Provider rounds and budget fences remain server-owned; documentation does not authorize paid calls.

Retired physical package, trie-root and overlay descriptions are preserved in the historical [canonical documents and packages](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/docs/technical/storyteller/canonical-documents-and-packages.md); they do not select a replacement. Player journey surfaces that consume admitted material link from [entry](../experience/entry-and-onboarding.md), [memory and continuity](memory-and-continuity.md), and [behavior and quality](behavior-and-quality.md).

**Illustrative positive.** One life develops a rich Workdesk draft contradicting an earlier admitted receipt. Admission rejects the conflicting mechanical claim; the committed scene and receipt stay readable; the draft remains private staging.

**Negative (refusal).** A package maintainer's edit to a shared world root cannot retroactively change Library roots already committed on finished branches; a player cannot grant spend or permissions by typing them into `STORY_PROMPT.md`; marketplace import or executable package code would bypass admission and visibility fences.