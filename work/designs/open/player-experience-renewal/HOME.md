# Arrival | the threshold into a story

**Convergence checkpoint (2026-11-30):** [TARGET](TARGET.md#2-selected-experience-composition) selects the designer candidate for Home/collection: one `/stories` route, explicit collection mode and selection/entry, direct switch from story. Earlier alternatives/sketches below are retained exploration, not competing current selections. The actual E1 collection uses truthful list identity and platform atmosphere; richer current-scene preview is fixture-only and transferred to PX-D02/D03. Owner critique and formal review remain outstanding.

**Standing:** owner-directed exploration, 2026-11-30; working direction, not architecture ratification, final visual acceptance or implementation commission. [Product map](PRODUCT.md) · [Scope](SCOPE.md). The owner's rough sketch and ensuing discussion establish the purpose and candidate layering, not literal colors, oval geometry, artwork, copy or pixel positions.

## 1. Role

The Home hypothesis is an atmospheric authenticated main menu, not a dashboard or administrative workspace. Its job is to take the player back into a known story with minimal friction, or give someone without a playable story a compelling beginning. A person with 150 stories need not see 150 items before resuming. **Returning and choosing are distinct jobs, not necessarily distinct destinations.** The threshold is the owner-preferred starting hypothesis, not a selected landing policy. Compare it with direct return and collection-led arrival before freezing the product map.

Owner direction: slow down and design one space at a time; work from the actual product experience rather than cosmetically renewing the POC. Think in layers and depth rather than stuffing everything into one flat page. The earlier product top bar (Your stories / Create / Creative concept) and POC-like specimen are rejected. Do not treat its editorial reader, warm palette or component layout as the next design baseline.

## 2. Arrival, switching and re-entry comparison

These are paper-level journey concepts, not observed usability results. The owner favors the atmospheric main-menu sketch; the independent consultation challenges its mandatory use. Keep the distinction between **returning to a known story** and **choosing a different story** without assuming the jobs need separate pages. The three alternatives use the same authorized story identity, premise, current published situation and actual operation status; compare without art first.

| Candidate | Authenticated arrival | Switching from play | Strength / risk |
| --- | --- | --- | --- |
| A. Threshold + direct switch | Quiet invitation to Continue, or Begin/choose when no reliable target | Summon a discoverable story switcher/collection directly, no Home detour | Distinct ritual and low clutter; an extra click on habitual return |
| B. Open story | Directly restore a verified current story; clear story identity and switch affordance | Same switcher/collection; optional orientation after absence | Fast repeat visits; may reveal private fiction abruptly, disorient, or bury discovery |
| C. Cabinet | Curated collection with a selected story as focal exhibit, not a dashboard | Return to collection or switch directly | Good when choosing among many stories; risks crowding single-story return and making entry administrative |

All three must support explicit deep links and existing authorized recovery without forcing an unrelated default landing. A new account gets an imaginative creation invitation; unknown/error is not empty. A pending launch goes to its actual recovery path only when known. A historical bookmark reads its historical source, not a live decision or arbitrary resume target. Selection does not trigger generation, change fictional time or automatically accept a choice.

**Matched journey fixtures:** (1) daily return to a strict RPG with one ready decision; (2) choosing between a colony saga, serial drama and abstract story, then switching from one to another; (3) returning after months to a story whose current cast differs from the opening; (4) empty account and unfinished draft; (5) lost acknowledgement/pending operation; (6) missing resume identity, no art, revoked owner; (7) 150 stories and a narrow/touch viewport. Use 0/1/many cases and source-faithful excerpt identity; no invented resume persistence, new queries or private context. Measure first intentional action, number of navigation steps, correct story/current-versus-history recognition and whether users can choose another story. An art-free interaction must stand on its own.

**Designer recommendation, provisional:** develop A as the owner-preferred threshold and B as the strongest frequency-of-use challenger; C is the meaningful selection-first contrast. Reuse a direct, labeled way to switch stories across the supported environments, rather than forcing people through a Home route. Do not auto-select the first/last-modified story as last played. If no reliable target is available, choose honest selection instead. Do not add automatic personalization or a preference API to settle E1. Choose one ordinary entry policy at synthesis; preserve explicit links and recovery independently. The final global rail, drawer, menu or other disclosure follows the actual journey and in-story workshops, not the sketch alone.

## 3. Threshold composition candidate

```text
┌──┬──────────────────────────────────────────────────────────┐
│○ │                                                          │
│+ │            Story-specific atmospheric field              │
│▤ │                                                          │
│◇ │                 Continue my story                        │
│  │                     Story title                          │
│  │                  Short recognizable premise              │
│  │            Latest committed scene / situation            │
│  │                                                          │
│  │                                                          │
│● │                                                          │
└──┴──────────────────────────────────────────────────────────┘
```

This is semantic composition, not a fixed visual template. A background can occupy most of the viewport, with typography and a prominent Continue action positioned where the artwork and reading contrast allow. Do not require a separate card or central oval, giant header, visible collection grid, greeting, recommendations, usage graphs, or permanent right-hand sidebar. Prefer visual restraint and intentional empty space. Artwork should suggest a particular story, not a universal fantasy skin; no generated media may substitute for accessible text or communicate an unsupported fictional fact. The final treatment of the background, typography, focal position and motion is open.

| Layer | Job | Candidate behavior |
| --- | --- | --- |
| Atmosphere | Express the current environment | Optional already-available story-specific visual; quiet no-art baseline |
| Main environment | Fulfill the current primary job | One resume/beginning invitation on Home; other environments may be radically different |
| Navigation | Change environment | Slim left rail, quiet at rest; expand labels over the view rather than routinely reflowing content |
| Focused interaction | Complete a short task | Temporary disclosure/menu/panel when necessary; no compulsory persistent screen subdivision |

“Think in 3D” is a spatial/layering principle, not a commission for WebGL, parallax, complex transitions or animation. Navigation, atmosphere and focal content must remain independent of model-generated layout instructions.

## 4. Global navigation working candidate

| Affordance | Job | E1 posture |
| --- | --- | --- |
| Home / product mark | Return to this threshold | Actual destination, icon identity/copy open |
| New story | Initiate a different story | Reach existing supported prompt creation |
| My Stories | Explore all saved stories and distinct drafts | Reach actual collection; design next |
| Storytellers | Explore creative personalities | Owner-named future space; exact jobs, data and live support open; not a private activity console |
| Account bubble at bottom | Personal preferences, usage, configuration, sign-out | Existing supported controls only, no invented account or billing interface |

The rail is not a feature dump. No global peer buttons for World, You, Journal, scene history, inventory, internal Library/Workbench or campaign administration. Do not automatically add Creative Library as another global icon; its relationship to creation, Storytellers and authoring awaits a separate discussion. No navigable placeholder or inert production control for an unsupported destination. The full candidate rail can be demonstrated in isolated fixtures; live navigation is limited to meaningful supported destinations.

Desktop candidate: a slim recognizable icon strip expands on hover, with accessible names at rest. Explicit click/tap and keyboard focus affordances must work independently of hover; visible focus, stable hit targets, no keyboard trap or accidental activation on pointer transit. Expanded navigation must be dismissible and must not hide an active focused interaction without a predictable return. On narrow/touch viewports, use an equivalent discoverable disclosure instead of requiring a permanent desktop-width rail or hover. Exact mechanics (including whether and how the rail remains visible during story reading) remain open until the Now workshop. The existing canon rejects a permanent navigation sidebar as primary reading chrome; the Home rail proposal does not silently repeal that rule.

## 5. Focal content, entry states and flows

| State | Home's primary content and action |
| --- | --- |
| Known last played, authorized, playable story | Story identity and short premise/current published situation when available; optional existing art; Continue to its authorized current scene |
| Multiple playable stories but no reliable last-played information | Honest invitation to choose a story in My Stories; never label arbitrary first/last-modified item as latest played |
| Exactly one verified playable story, no last-played information | Continue that named story without claiming a tracked resume order |
| No playable story, supported unfinished draft | Resume the draft or begin a different story; do not present draft as an existing published story |
| Known pending launch without a playable story | Existing supported launch recovery entry, if the identity is available; not a second launch or fake first scene |
| Verified empty | Atmospheric Begin a story invitation; no empty dashboard; existing demo accessible through appropriate supported route, not a competing obligation |
| Story continuation working / uncertain | Keep valid resume destination and show only a quiet truthful status when authoritative information exists; open current scene or its existing recovery surface, never generate from Home |
| Loading, error, revoked or offline | Honest state and supported recovery/selection affordance; not an empty account or an opportunity to expose stale foreign story material |

Threshold candidate flow: authenticated arrival → Home → explicit Continue → current scene of selected existing story. Alternative flow: Home → My Stories → choose a story; or Home → New story → supported creation flow → current scene when ready. An explicit deep link or interrupted authorized recovery must not be discarded merely to force a Home visit. Navigation, opening Home, re-entry and artwork display do not initiate generation, spend, advance fiction, mark a choice accepted or rewrite history. If a last-played story becomes inaccessible, follow the existing owner fence and resource authorization rules; no cached private image/title remains visible after retirement.

“Last played” describes deliberate player engagement, not server modification time or background Storyteller activity. The exact qualifying event, per-account/device policy, durable owner and source contract are unresolved. Do not select storage or add a new backend projection in this workshop. Reinspect actual list/return/auth interfaces before defense; if the capability is absent, deliver the honest fallback rather than smuggling in new backend scope. Keep source identity, actual current committed title/excerpt and any safe status distinct. No fabricated scene number, synopsis or progress. Home does not need to fetch all stories, eagerly hydrate detailed scene history, or own the story command lifecycle.

## 6. Atmospheric media and bounded delivery

The owner wants AI-generated imagery from the last played story, with a description below. Designer proposal: reuse already-existing authorized story or admitted scene imagery where supported; display a stable no-art fallback otherwise. No generation on login, automatic paid image calls, externally visible private artwork, or claim that a real image pipeline is implemented. Distinguish story-level identity from a specific published scene; do not depict a private, proposed or future scene as canon. Existing media custody and user no-art, contrast, reduced-motion and slow-connection preferences take precedence. Actual eligible asset source, fallback design and lifecycle are later design/evidence questions. Consult [expression](../../../../docs/product/experience/design-system-and-expression.md), [presentation](../../../../docs/product/experience/presentation.md) and [accessibility](../../../../docs/product/experience/settings-and-accessibility.md).

| E1 candidate outcome | Later depth / not E1 |
| --- | --- |
| Selected arrival and collection journey; distinct Home only if justified; useful resume/beginning states | Comprehensive personalized hub, universal search, recommendations and notification inbox |
| Real Continue when supported by authorized data; honest fallback when not | New cross-device activity tracking / backend projection unless separately scoped and accepted |
| Story atmosphere slot, viable no-art baseline and isolated art fixtures | New paid art production, rich scene animation, asset lifecycle or model-driven whole-screen layouts |
| Account entry and supported controls; future Storytellers concept recorded | Storyteller marketplace, profile editing, unsupported preferences or usage API |
| Keyboard, touch, narrow and enlarged-text navigation; truthful status and error handling | Final visual identity and broad design-system catalogue |

Before defense, demonstrate actual candidate browser composition for one/many/zero stories, absent art and last-played data, long title, recovery/error, narrow screen, keyboard and touch, no-art and high contrast; verify the rail is quiet, readable and discoverable without a top bar, and account/owner transitions never leak content. No current render acceptance or runtime result is claimed by this document. Do not count the rejected lab's historical browser results as evidence of this new Home.

### Collection as a reactive story environment (owner direction, 2026-11-30)

The owner prefers immersive browsing between stories: the focused story should temporarily influence the whole collection environment, as in a cinematic television entertainment selector. Background, palette, lighting, surface and control accents may transition together; a grid, strip or other selection arrangement remains open. Offscreen retains its recognizable in-house default design for platform spaces, and its interaction language remains stable. Story-specific art is optional; the first evolution is primarily LLM-focused and must offer a deliberately expressive no-art experience without image-generation spend. CSS gradients, layered opacity, subtle texture, lighting and restrained transitions are legitimate primary design instruments, not a broken-image fallback.

Designer proposal: distinguish stable story identity from a changing scene field; use bounded presentational directions and platform-owned semantic colors/controls, with accessibility and user preferences overriding expression. Selection/inspection is not entry, publication, a command or a spend event; browsing must not require per-focus generation or a new backend projection. Compare a focal-story cabinet with a gallery that changes the surrounding environment as focus changes. Keep the actual current-list identity and honest missing-data fallbacks. Exact layout, navigation, palette vocabulary, animation technique, source of appearance direction and dependency choice remain open; initial specimens use explicitly isolated fixtures. A small CSS-only transition is a candidate, not rich scene animation, an unrestricted theme engine or a new art pipeline. See [canonical expressive worlds](../../../../docs/product/experience/design-system-and-expression.md). No canonical promotion or construction authority follows.

### Scene-driven expression and collection preview (owner direction, 2026-11-30)

The owner clarifies that a persistent story visual identity is a default, not a fixed skin: successive published scenes should be able to substantially change the background, palette, lighting, surfaces and expressive choice treatments. The Storyteller is also an art director; bounded structured suggestions should accompany narration and choices where the production contract supports them. Examples: a dim cave, a cave with visible glowing eyes, radiant snow and sunlight, then an open green field beneath blue sky. A trade intention may have a warm gold accent and an attack a red accent. No universal color taxonomy, actual blinding flash, arbitrary generated CSS, mandatory artwork or mandatory effects. Prefer economical same-generation direction; richer decorative primitives are a future candidate, not required V1 vocabulary.

Designer recommendation: collection and Home preview the selected story's **latest authorized published scene** atmosphere when an appropriate projection exists, otherwise its verified story identity, otherwise Offscreen defaults. Retain stable recognizable title/identity; never treat an in-flight proposal, historical reading position or list modification time as the current head. Preview and actual entry remain distinct. No per-focus generation, new collection projection or paid media in E1. Preserve exact passage and offer identity, source-safe fallbacks, contrast, focus, pending/disabled/system status semantics, and do not let an expressive accent imply a mechanical consequence or secret knowledge. Use fixture-only representative consecutive scene transitions and different choice accents in the E1 visual workshop.

Existing selected [presentation runtime](../../../../docs/technical/client/presentation-runtime.md#selected-presentation-language-v1) already specifies story defaults, scene overrides, gradients, lighting and exact-target choice treatments; [product expression](../../../../docs/product/experience/design-system-and-expression.md) and [presentation](../../../../docs/product/experience/presentation.md) govern their semantics. At inspected main `215784b84215131212cc7d43f5de4573ac626bba`, actual frontend `presentation/{types,parse,resolve}.ts` and `model/live-presentation.ts` provide the broader resolver and source identity gate. The actual `packages/story-interface/src/scene-publication.ts` admits only a solid hex backdrop and lighting; [production direction](../../../../docs/technical/client/scene-direction-production.md) records that the provider-facing schema omits the optional suggestion and several publication paths omit appearance. D05's selected narrative-only local output has no rich art-direction field. Record a counterpart integration/evolution obligation for D05 writer output, D04 publication/read, D06 exact result custody, and the authorized web projection; do not modify their frozen E1 schemas or block independent component construction. Before any real enablement, agree bounded model-facing fields, trusted source/choice binding, optional validation/omission, canonical persistence and replay, budget and quality proof. No provider calls, schema widening, source change or production integration authorized by this workshop.

## 7. Canon and unresolved neighbors

The current [entry contract](../../../../docs/product/experience/entry-and-onboarding.md#stories-home) says returning players land in Stories, and [navigation](../../../../docs/product/experience/navigation-and-stories.md#surfaces-and-primary-jobs) describes featured Stories and rejects permanent navigation sidebar as reading chrome. At eventual ratification, explicitly reconcile Home vs My Stories, the outside-story navigation map, authenticated landing and scoped collapsible navigation. Keep current canon binding until promotion. No changes to public entry, story choice/publication rights, spend, D02/D04/D05/D07/D08/D09 boundaries or Next E1 guards follow from this workshop.

Open: exact Home URL/login continuation; true last-played evidence; availability of real atmosphere assets; global rail behavior inside a story; story-specific context and history navigation; future Storytellers/creative organization; final visual direction. These are designer/planner decisions, not implementation-agent investigation tasks. Next: investigate My Stories as the choosing/switching job within this combined arrival workshop, including recognition and changing cast. Then compare the complete journeys in a small interactive specimen. Do not prematurely settle layout, filters, cards or modules.
