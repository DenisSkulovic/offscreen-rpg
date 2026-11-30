# Home | the threshold into a life

**Standing:** owner-directed exploration, 2026-11-30; working direction, not architecture ratification, final visual acceptance or implementation commission. [Product map](PRODUCT.md) · [Scope](SCOPE.md). The owner's rough sketch and ensuing discussion establish the purpose and candidate layering, not literal colors, oval geometry, artwork, copy or pixel positions.

## 1. Role

Home is the authenticated game's main menu, not a dashboard, collection browser or workspace. Its job is to take the player back into their last played fictional life with minimal friction, or give someone without a playable life a compelling beginning. A person with 150 stories should see essentially the same amount of Home furniture as someone with one. **Home optimizes returning; My Stories optimizes choosing.** They are separate environments, not two names for the same screen.

Owner direction: slow down and design one space at a time; work from the actual product experience rather than cosmetically renewing the POC. Think in layers and depth rather than stuffing everything into one flat page. The earlier product top bar (Your stories / Create / Creative concept) and POC-like specimen are rejected. Do not treat its editorial reader, warm palette or component layout as the next design baseline.

## 2. Composition candidate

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

This is semantic composition, not a fixed visual template. A background can occupy most of the viewport, with typography and a prominent Continue action positioned where the artwork and reading contrast allow. Do not require a separate card or central oval, giant header, visible collection grid, greeting, recommendations, usage graphs, or permanent right-hand sidebar. Prefer visual restraint and intentional empty space. Artwork should suggest a particular fictional life, not a universal fantasy skin; no generated media may substitute for accessible text or communicate an unsupported fictional fact. The final treatment of the background, typography, focal position and motion is open.

| Layer | Job | Candidate behavior |
| --- | --- | --- |
| Atmosphere | Express the current environment | Optional already-available story-specific visual; quiet no-art baseline |
| Main environment | Fulfill the current primary job | One resume/beginning invitation on Home; other environments may be radically different |
| Navigation | Change environment | Slim left rail, quiet at rest; expand labels over the view rather than routinely reflowing content |
| Focused interaction | Complete a short task | Temporary disclosure/menu/panel when necessary; no compulsory persistent screen subdivision |

“Think in 3D” is a spatial/layering principle, not a commission for WebGL, parallax, complex transitions or animation. Navigation, atmosphere and focal content must remain independent of model-generated layout instructions.

## 3. Global navigation working candidate

| Affordance | Job | E1 posture |
| --- | --- | --- |
| Home / product mark | Return to this threshold | Actual destination, icon identity/copy open |
| New story | Initiate a different existence | Reach existing supported prompt creation |
| My Stories | Explore all saved lives and distinct drafts | Reach actual collection; design next |
| Storytellers | Explore creative personalities | Owner-named future space; exact jobs, data and live support open; not a private activity console |
| Account bubble at bottom | Personal preferences, usage, configuration, sign-out | Existing supported controls only, no invented account or billing interface |

The rail is not a feature dump. No global peer buttons for World, You, Journal, scene history, inventory, internal Library/Workbench or campaign administration. Do not automatically add Creative Library as another global icon; its relationship to creation, Storytellers and authoring awaits a separate discussion. No navigable placeholder or inert production control for an unsupported destination. The full candidate rail can be demonstrated in isolated fixtures; live navigation is limited to meaningful supported destinations.

Desktop candidate: a slim recognizable icon strip expands on hover, with accessible names at rest. Explicit click/tap and keyboard focus affordances must work independently of hover; visible focus, stable hit targets, no keyboard trap or accidental activation on pointer transit. Expanded navigation must be dismissible and must not hide an active focused interaction without a predictable return. On narrow/touch viewports, use an equivalent discoverable disclosure instead of requiring a permanent desktop-width rail or hover. Exact mechanics (including whether and how the rail remains visible during story reading) remain open until the Now workshop. The existing canon rejects a permanent navigation sidebar as primary reading chrome; the Home rail proposal does not silently repeal that rule.

## 4. Focal content, entry states and flows

| State | Home's primary content and action |
| --- | --- |
| Known last played, authorized, playable life | Story identity and short premise/current published situation when available; optional existing art; Continue to its authorized current scene |
| Multiple playable lives but no reliable last-played information | Honest invitation to choose a story in My Stories; never label arbitrary first/last-modified item as latest played |
| Exactly one verified playable life, no last-played information | Continue that named life without claiming a tracked resume order |
| No playable life, supported unfinished draft | Resume the draft or begin a different story; do not present draft as an existing published life |
| Known pending launch without a playable life | Existing supported launch recovery entry, if the identity is available; not a second launch or fake first scene |
| Verified empty | Atmospheric Begin a story invitation; no empty dashboard; existing demo accessible through appropriate supported route, not a competing obligation |
| Story continuation working / uncertain | Keep valid resume destination and show only a quiet truthful status when authoritative information exists; open current scene or its existing recovery surface, never generate from Home |
| Loading, error, revoked or offline | Honest state and supported recovery/selection affordance; not an empty account or an opportunity to expose stale foreign story material |

Target flow: authenticated arrival → Home → explicit Continue → current scene of selected existing life. Alternative flow: Home → My Stories → choose a life; or Home → New story → supported creation flow → current scene when ready. An explicit deep link or interrupted authorized recovery must not be discarded merely to force a Home visit. Navigation, opening Home, re-entry and artwork display do not initiate generation, spend, advance fiction, mark a choice accepted or rewrite history. If a last-played story becomes inaccessible, follow the existing owner fence and resource authorization rules; no cached private image/title remains visible after retirement.

“Last played” describes deliberate player engagement, not server modification time or background Storyteller activity. The exact qualifying event, per-account/device policy, durable owner and source contract are unresolved. Do not select storage or add a new backend projection in this workshop. Reinspect actual list/return/auth interfaces before defense; if the capability is absent, deliver the honest fallback rather than smuggling in new backend scope. Keep source identity, actual current committed title/excerpt and any safe status distinct. No fabricated scene number, synopsis or progress. Home does not need to fetch all stories, eagerly hydrate detailed scene history, or own the story command lifecycle.

## 5. Atmospheric media and bounded delivery

The owner wants AI-generated imagery from the last played story, with a description below. Designer proposal: reuse already-existing authorized story or admitted scene imagery where supported; display a stable no-art fallback otherwise. No generation on login, automatic paid image calls, externally visible private artwork, or claim that a real image pipeline is implemented. Distinguish story-level identity from a specific published scene; do not depict a private, proposed or future scene as canon. Existing media custody and user no-art, contrast, reduced-motion and slow-connection preferences take precedence. Actual eligible asset source, fallback design and lifecycle are later design/evidence questions. Consult [expression](../../../../docs/product/experience/design-system-and-expression.md), [presentation](../../../../docs/product/experience/presentation.md) and [accessibility](../../../../docs/product/experience/settings-and-accessibility.md).

| E1 candidate outcome | Later depth / not E1 |
| --- | --- |
| Distinct Home and My Stories environments; small supported navigation; useful resume/beginning states | Comprehensive personalized hub, universal search, recommendations and notification inbox |
| Real Continue when supported by authorized data; honest fallback when not | New cross-device activity tracking / backend projection unless separately scoped and accepted |
| Story atmosphere slot, viable no-art baseline and isolated art fixtures | New paid art production, rich scene animation, asset lifecycle or model-driven whole-screen layouts |
| Account entry and supported controls; future Storytellers concept recorded | Storyteller marketplace, profile editing, unsupported preferences or usage API |
| Keyboard, touch, narrow and enlarged-text navigation; truthful status and error handling | Final visual identity and broad design-system catalogue |

Before defense, demonstrate actual candidate browser composition for one/many/zero stories, absent art and last-played data, long title, recovery/error, narrow screen, keyboard and touch, no-art and high contrast; verify the rail is quiet, readable and discoverable without a top bar, and account/owner transitions never leak content. No current render acceptance or runtime result is claimed by this document. Do not count the rejected lab's historical browser results as evidence of this new Home.

## 6. Canon and unresolved neighbors

The current [entry contract](../../../../docs/product/experience/entry-and-onboarding.md#stories-home) says returning players land in Stories, and [navigation](../../../../docs/product/experience/navigation-and-stories.md#surfaces-and-primary-jobs) describes featured Stories and rejects permanent navigation sidebar as reading chrome. At eventual ratification, explicitly reconcile Home vs My Stories, the outside-story navigation map, authenticated landing and scoped collapsible navigation. Keep current canon binding until promotion. No changes to public entry, story choice/publication rights, spend, D02/D04/D05/D07/D08/D09 boundaries or Next E1 guards follow from this workshop.

Open: exact Home URL/login continuation; true last-played evidence; availability of real atmosphere assets; global rail behavior inside a life; story-specific context and history navigation; future Storytellers/creative organization; final visual direction. These are designer/planner decisions, not implementation-agent investigation tasks. The next workshop is **My Stories**: why it exists, what a saved life contains, how a player recognizes and chooses one, and how its environment differs from Home. Do not prematurely settle its layout, filters, cards or modules here.
