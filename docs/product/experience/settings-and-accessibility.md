# Settings and accessibility

**Owns:** player-facing controls that are not Storyteller creative presets, plus the accessibility obligations for reading and choosing in Play and across the ordinary app surfaces.  
**Does not own:** Storyteller creative presets, invention ceilings, or campaign canon policy ([Storyteller profiles and settings](../storyteller/profiles-and-settings.md#storyteller-profiles-and-settings)).  
**Companions:** engineering acceptance for operable controls, motion, and client cost lives in [client accessibility and performance](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/client/accessibility-and-performance.md); visual hierarchy and user-safety override live in [Visual hierarchy and ownership](design-system-and-expression.md#visual-hierarchy-and-ownership).

Players need a clear line between **what they may change for themselves** and **what a campaign may constrain for consistency**. Settings are preference and access controls: they adjust how supported play feels and sounds, not what the published world has already recorded. Accessibility is not a skin on top of fiction—it is a baseline requirement for every life, scene, and choice surface.

## Player settings (product)

Supported settings change legitimate play preferences. Before the player confirms a change, the interface shows the **captured impact** of that change so nothing important is hidden behind a toggle. Settings **never rewrite past facts**, **secretly enlarge spending authority**, or **silently reinterpret creative fields** as invent/risk authorities unrelated to their product meaning.

**Personal settings stay independent of campaign policy.** Accessibility, sound, and private notifications remain personal: they follow the signed-in player, not a locked campaign profile. A campaign that locks creative tone, speed, or other storyteller-facing presets **must not remove or block an accessibility control**. No Storyteller or scene suggestion overrides a user safety preference ([Visual hierarchy and ownership](design-system-and-expression.md#visual-hierarchy-and-ownership), item 5). Campaign lock behavior for creative settings is owned with [Free and locked campaigns](../storyteller/profiles-and-settings.md#free-and-locked-campaigns); this page only states that locks never apply to accessible participation.

When a setting touches notifications, sound, or other private channels, the product treats it as **personal configuration**, not as permission to leak story content or bypass consent rules elsewhere in the platform.

## Accessibility obligations

The selected design target—not a certified conformance result—is **WCAG 2.2 Level AA** for player-facing web experiences **where applicable**, with **motion-sensitivity guidance aligned to SC 2.3.3**. Game fiction, atmosphere, and presentation styling are **not** an exception to accessible controls; there is no “artistic exception” that hides choices, removes focus, or replaces readable text.

Responsive and reading obligations align with [Reader jobs and non-negotiable outcomes](play-and-decisions.md#reader-jobs-and-non-negotiable-outcomes): at **320px and 375px** widths, with **enlarged text**, **keyboard** use, and **reduced motion**, the player must still reach every meaningful paragraph, see every current offer once as a coherent reachable group, and navigate without clipping or omitting prose or controls. **Native text selection, browser scrolling, and accessible semantics** outrank decorative book physics or scene chrome.

Concrete obligations for implementation and review:

- **Semantic narrative text** with sensible heading hierarchy—not canvas-only bitmaps or irrecoverable images of prose.
- **Meaningful reading and control order** on screen and in the accessibility tree; status and choices stay discoverable in a stable sequence.
- **Keyboard operation** for all offered intentions and controls, with **visible focus** that survives theme, scene palette, and illustration.
- **Text equivalents** for every color, icon, spatial layout, or motion cue that carries “what is happening,” “what is committed,” or “what is actionable.”
- **Reduced motion**, **forced-colors**, and **no-art** modes remain fully usable where the player selects them; quiet or connection-limited stories stay readable without obligatory decoration.
- **New passages** arrive through a **discreet** notice (for example “New passage available”); they **must not steal focus** or **force auto-scroll** while someone is reading the current passage.
- **Live updates** use **modest polite announcements**; avoid announcing every timer tick or other high-frequency churn.
- **Acknowledged versus settled** stay distinct in assistive messaging: HTTP acknowledgment is not described as a completed world consequence.

Evidence tier: existing **technical acceptance and engineering evidence** govern whether controls, motion, and client behavior meet these obligations. This article does **not** claim human UX certification, expert audit sign-off, or artistic approval. Product honesty for what has and has not been walked through by people stays in [Human validation honesty](play-and-decisions.md#human-validation-honesty).

**Illustrative positive:** A keyboard-only player and a player using enlarged text can read every paragraph of the current passage, see all legitimate offers, and return to their reading position after acting on a discreet new-passage notice.

**Illustrative negative:** A locked story profile, scene lock, or decorative animation removes focus, hides readable text, or disables an accessible control the player is entitled to keep.