# Player visual system and expressive worlds

**State:** SELECTED **architectural product requirements** for the next design-system implementation program, 2026-11-17. They describe intended vocabulary, hierarchy and proof expectations—not evidence that any component has shipped. No final palette, art direction, typography, cover treatment, illustration style or button design is accepted. Owner-ratified E3 **X1** keeps stable interaction, source, status, reading and accessibility semantics with adaptable bounded fictional expression; it does **not** require a permanent literal-book silhouette in product canon. Gameplay authority and the bounded first POC scope stay in the [Living Book POC record](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/player-experience/README.md#living-book-poc-record) and [technical POC route](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/client/living-book-poc.md). [Presentation](presentation.md) owns atmospheric media rules. Exploratory studies remain in [Phase 3](https://github.com/DenisSkulovic/offscreen-rpg/blob/7694d4124e6227e7b6b5092ada4067a63df4b4fb/work/designs/open/player-experience-refoundation/phase-3/README.md).

## The product experience we are building

Offscreen RPG is a **stable semantic reading and interaction surface** whose composition may change with fiction. Whether the player is in Greywater, a cave, a ship or a nonhuman abstract frame, they should recognize reader roles, source identity, reliable controls and accessible navigation. Expression may evoke genre without inventing genre-specific commands or model-authored layout. A recognizably book-like composition was the **first POC candidate**; it is not a permanent product mandate. Final skin remains unselected; PX-D01 E1 selects the authenticated integrated narrative field, compact atmospheric collection and separate neutral Journal as the first coherent composition. Story remains published source text, not a disguised chat transcript.

**Design the foundation once:** typography, spacing, focus, disabled and pending controls, panels, menus, notifications, motion and no-art fallbacks share deliberate identity across Welcome, Stories, Create, Now and Journal. A clever one-off that contradicts the rest of the platform is a design failure.

**Keep expression bounded and subordinate to truth:** a validated Storyteller *suggestion* may influence scene palette, backdrop, lighting, ambience, approved illustration slots, sparse typography accents and a choice's expressive treatment. It cannot change commands, order, availability, story facts, permissions, focus, system status or original text.

PX-D01 E1 adopts stable platform-owned reading/interaction semantics with existing authorized scene appearance, no-art defaults, natural scroll and a simple event-aware arrival fade. Fiction cannot dictate layout or system controls. Use the same exact prose and choice targets across fixture variants; rich producer and collection-preview capabilities remain PX-D03/PX-D02. Final art direction and human visual/keyboard acceptance are not implied by ratification.

## Visual hierarchy and ownership

This section is the **governing claim** for what platform, story, scene and user layers may own. It is not a router to other articles.

1. **Reader / platform:** consistent semantic reader roles, familiar controls, legible text, navigation, system statuses and stable interaction semantics—the player must recognize the layer across worlds.
2. **Story identity:** optional persistent art signature tied to a particular published life, not a genre label; it must not drift randomly every turn.
3. **Scene field:** optional environment light, background, image or motion tied to *this exact* published situation; a quiet scene may carry no effects.
4. **Passage / choice accents:** optional, sparse semantic emphasis on exact source spans or offers only when a future supported format exists.
5. **User safety preference:** font enlargement, contrast, reduced motion, no-art or slow-connection modes, keyboard use and screen readers override any creative suggestion.

Platform behavior and system status do not inherit arbitrary Storyteller accent colors. Scene styling does not recolor system danger, focus or command identity. Mood may tint ambience; prose and controls must stay readable. Image failure must not block reading or leave an obligatory empty picture pane. How the client enforces separation is [Ownership and CSS architecture](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/client/semantic-design-foundation.md#ownership-and-css-architecture).

## Product component vocabulary to design and then implement incrementally

Each row names a **semantic job** to design—not a shipped widget. Build a component when it has a real consumer and a clear responsibility, not to fill a Storybook gallery. Preserve currently correct behavior, especially validated command ownership.

| Need | User-facing job | Explicit constraint |
| --- | --- | --- |
| **Reader surface** | Read a continuing life in one stable visual place | Fluid height; no forced spread, clipping or physical page-number authority |
| **Narrative flow** | Read exact published title and prose, later safe optional semantic marks | No generated HTML; source order and screen-reader order agree |
| **Decision group / intention** | Understand all current choices and choose safely | Every current option reachable; explore vs commit and blocked/status semantics stay distinct |
| **Contents / return navigation** | Reach Now, Journal and Stories without permanent toolbars | On-demand, discoverable, keyboard reachable with clear focus return |
| **Saved-passage reader** | Read inert original history | Source-accurate; no historical choice reactivation |
| **System feedback** | Distinguish waiting, accepted, blocked, uncertain, error and recovery | Never communicated only by color, glow or animation |
| **Scene field and approved media** | Feel a place while reading | Decorative by default; no unsafe URLs, blocked content or invented events |
| **Ordinary app controls** | Sign in, configure or start a story, manage the library | Same vocabulary as Play; forms are not obliged to mimic book paper |

## Actual design quality bar

A design-system effort is not complete when CSS variables exist. Demonstrate **the same legitimate source content** through fixtures that vary composition, not reader rights: Greywater or ordinary life, dark cave, spacecraft, nonhuman abstract, quiet no-art, and malformed or stale direction samples. Across them, source identity, choices, semantic roles and responsive behavior must match. Book-specific geometry, spread rules and historical POC acceptance tests remain scoped to the [Living Book POC record](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/research/player-experience/README.md#living-book-poc-record) and [technical POC route](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/client/living-book-poc.md)—they do not define the permanent product silhouette.

For each component, document usage; states (idle, hover, focus, selected, disabled, pending, error as applicable); spacing and typography; surface and ink; reduced-motion and forced-colors fallback; mobile and zoom behavior; ownership; and a Storybook specimen when implementation begins. No automatic "AI style": a dramatic scene must not force huge headers, glowing borders or a HUD. A few intentional expressive details beat every element competing for attention.

**Selected POC visual baseline is provisional** and may look plain; **final artistic acceptance is separately required.** Do not implement speculative animated covers, 3D curling, open-ended theme presets, unbounded component galleries, arbitrary image generation, whole-page layout driven by model prose or extensive replatforming.

**Illustrative positive:** The same legitimate options and honest status appear on ordinary, cave, ship and abstract compositions.

**Illustrative negative:** A different palette changes what an action *means*; or the product mandates a literal book—or unrestricted scene-generated UI—regardless of fiction.

## Experience acceptance

- Current Now passage, exact options, wait/recovery paths and historical Journal stay readable at 320, 375, 768 and 1440 CSS pixels and with enlarged text; keyboard controls stay visible with correct semantic labels.
- The same intention control means the same action in Play regardless of palette; state cannot be confused with background mood.
- A no-direction or no-art story remains coherent and attractive enough to read—not visually broken.
- Storyteller style effects, when source is published and validated, apply only to the authorized source identity; missing, stale or invalid appearance falls back to neutral platform defaults.
- Product identity is consistently observable on Welcome, Stories and Play without reusing literal book mechanics where they do not fit.
- No style-only user action triggers game mutation, provider charge, false wait or synthetic plot event.

**Non-claims:** these requirements do not certify existing BOOK01/02 visuals, select a component or animation package, or authorize automatic UI generation. Implementation targets live in [semantic design foundation](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/client/semantic-design-foundation.md) and recorded UI/DIR Change receipts; remaining creative design stays deferred.
