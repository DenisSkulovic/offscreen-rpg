# Settings

**Type:** experience specification. **Owns:** a participant's personal settings and where they reach a story's adjustments. **Does not own:** what a story may adjust ([profiles and settings](../storyteller/profiles-and-settings.md)), the accessibility conformance the product owes ([accessibility](../policies/accessibility.md)), or what happens to an account's data after it is deleted ([privacy and data](../policies/privacy-and-data.md#when-an-account-is-deleted)).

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

### Deleting the account

- A person deletes their account from the account page. It says first what happens: the account is closed at once on every device; a membership ends at once without a refund; a passage that is being written is stopped; for 30 days the account can be had back by signing in and confirming; then the stories, their Library and images, and the account details are deleted for good, and copies in backups about 40 days later; what was shared with others stays for them, and records of payments are kept for 5 years, or longer where the law requires. (not built)
- Deleting asks for a sign-in no older than 10 minutes. (not built)
- Signing in to a deleted account leads to a page that says when it was deleted and until when it can be had back, and offers to restore it or sign out. Nothing comes back without that confirmation. After the 30 days the page says that the account can no longer be restored. (not built)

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
