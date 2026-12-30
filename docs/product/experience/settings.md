# Settings

**Type:** experience specification. **Owns:** a participant's personal settings and where they reach a story's adjustments. **Does not own:** what a story may adjust ([profiles and settings](../storyteller/profiles-and-settings.md)), the accessibility conformance the product owes ([accessibility](../policies/accessibility.md)), or account and data controls ([privacy and data](../policies/privacy-and-data.md)).

## Purpose

Some preferences belong to the person, not to any story: how text looks, motion, sound, images. A participant sets them once and they hold everywhere.

## Required behavior

### Personal settings

- A participant can set, for themselves: color scheme (system, light or dark; system by default, following their device), text size, contrast, reduced motion, sound, and a no-art mode that shows stories without images or decorative scenery.
- No-art also leaves out the look of a scene, and shows every option plain, without the color, glow or sign that the Storyteller gave it ([presentation](reading-and-choosing.md#presentation)). (not built)
- With no-art, illustrations and the offers to make one are left out too. An illustration that is already being made is finished, and is there when no-art is turned off. (not built)
- A setting takes effect from the first paint of every page; a page never shows the wrong scheme or size first and then corrects itself.
- Personal settings follow the participant's account, not a story. No story can lock, override or hide them.
- Before a change takes effect, the participant can see what it changes.

### A story's adjustments

- Inside a story, the adjustments that story allows, such as switching the Storyteller profile or giving a guidance note ([profiles and settings](../storyteller/profiles-and-settings.md#adjusting-a-story)), are reached from a menu outside the fiction.
- The menu shows which adjustments the story allows, and says when an adjustment takes effect: for passages written after it, never for what is already published.

### Accessibility

- Every setting is reachable and operable by keyboard and screen reader, with visible focus.

## Invariants

- **Settings never rewrite the story.** No setting changes a published passage or anything the story has established.
- **Settings never enlarge spending.** No setting widens what a participant may be charged without their explicit agreement ([charges and spending](../policies/charges-and-spending.md)).
- **Accessibility is never locked.** No story or styling removes or blocks an accessibility setting.

## Not required

- Notification settings: notifications belonged to real-time life, an idea for later ([issue 168](https://github.com/DenisSkulovic/offscreen-rpg/issues/168)).
- Per-story copies of personal settings.
