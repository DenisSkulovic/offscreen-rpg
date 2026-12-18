# Story Play screens requirements

Component requirements of `@offscreen/story-play-web`, ID prefix `SPW`. **Owns:** the screens inside a story: the current passage and its options, choosing and every state of continuing, what is shown while the Storyteller works, the journal and a single past passage, and the browser record that keeps a paid choice from being sent twice. **Does not own:** what holds when a story continues, admission, quotes and outcomes ([Story Play](../../domain/story-play/REQUIREMENTS.md)); charging ([Usage](../../commerce/usage/REQUIREMENTS.md)); the session fence ([AW-15 to AW-26](../authn/REQUIREMENTS.md)); the transport ([web-http](../http/REQUIREMENTS.md)); the story archive ([library-web](../library/REQUIREMENTS.md)); the visual language ([design system](../design-system/REQUIREMENTS.md)). The source map and development notes are in the [README](README.md).

## Purpose

Let a participant read their story and steer it, with every state of continuing shown honestly and no choice ever sent or charged twice ([reading and choosing](../../../docs/product/experience/reading-and-choosing.md#purpose), [journal and return](../../../docs/product/experience/journal-and-return.md#purpose)). Consumers: the story, journal and past-passage pages of `apps/web`, and its development story host.

## Required behavior

**The current passage.** Constrained by [the current passage](../../../docs/product/experience/reading-and-choosing.md#the-current-passage).

- **SPW-1** The screen shows the current published passage in full, as text, in order, with its title when it has one. (not built: the publication carries no title)
- **SPW-2** Every current option appears exactly once, in one group, never clipped or inside a nested scroll; a long passage or enlarged text makes the page grow.
- **SPW-3** When the current passage offers no options and does not end the story, the screen offers to read on: one action that asks the Storyteller for the next passage, with its maximum shown, under the same rules as a choice (SPW-5 to SPW-13) ([continuing a story](../../../docs/product/story/options-and-choices.md#continuing-a-story)). (not built: a Story Play publication always carries one to four options and there is no read-on command)
- **SPW-4** The journal and the story archive are reachable from the screen without competing with the current passage; the archive link appears only where the archive answers.

**Choosing.** Constrained by [choosing](../../../docs/product/experience/reading-and-choosing.md#choosing) and [charges and spending](../../../docs/product/policies/charges-and-spending.md#invariants).

- **SPW-5** Each option shows the maximum it may draw from the participant's allowance, as quoted by the server, and choosing it is the participant's consent to that maximum.
- **SPW-6** Choosing shows at once that the choice was received, and every option stops looking choosable while the next passage is written.
- **SPW-7** If the fresh quote obtained on the click is above the maximum shown, nothing is sent and the participant is asked to choose again.
- **SPW-8** A choice is sent once, under an identity frozen with its intent; it is never paused for a reconnect, queued, retried or replayed ([durability and recovery](../../../docs/system/durability-and-recovery.md#required-behavior)).
- **SPW-9** Before a choice is sent, a record of it is written to the tab's storage; if the record cannot be written, nothing is sent and the participant is told.
- **SPW-10** The record is parsed with a schema when read. If it cannot be read, it is kept, no paid control can be used and the participant is told ([stack web](../../../.agents/rules/stack-web.md#state-and-data)).
- **SPW-11** The record holds only the command's identity, kind, story, and its quote reference with the request that quote was bound to, and belongs to the session incarnation that wrote it.
- **SPW-12** After a lost response or an unacknowledged result, the screen reads that same operation and never shows it as success or failure; the record is cleared only on proof that the story admitted it, proof that it never did, or when the story has moved past the passage it was made from ([reading and choosing, states](../../../docs/product/experience/reading-and-choosing.md#states)).
- **SPW-13** A refusal that the API's published refusal codes mark as made before admission clears the record and shows its reason; any other failure keeps the record and reads the operation once.
- **SPW-14** The screen never states a quote lifetime or other limit that the server did not send.

**States.** Constrained by the states table of [reading and choosing](../../../docs/product/experience/reading-and-choosing.md#states), [access and entitlements](../../../docs/product/policies/access-and-entitlements.md) and [responsiveness](../../../docs/product/policies/responsiveness.md#required-behavior). Each state has its own wording.

- **SPW-15** Received: the choice was received and the next passage is being written; it is not presented as a consequence.
- **SPW-16** Not accepted: the refusal's reason, and that nothing changed in the story.
- **SPW-17** Failed: writing failed, the story is unchanged, and the same choice can be tried again where the server offers a retry, naming the attempt it expects.
- **SPW-18** Taking longer than expected: writing is still under way past the usual time, presented as neither failure nor success. (not built: the threshold is not settled, see below)
- **SPW-19** Charge uncertain: whether the step was charged is not yet known. (not built: the story read does not say when a charge is uncertain)
- **SPW-20** Allowance used up: the allowance shared across the participant's stories cannot pay; the choice is not shown as accepted, and a one-time allowance is never presented as renewing.
- **SPW-21** Live writing not available, and daily steps used up with when the participant can continue: each named as such, never as failure or as an exhausted allowance. (not built: the API does not return these refusals)
- **SPW-22** Offline: a lost connection is shown as such, not as a story outcome.
- **SPW-23** Out of date: options of a passage the story has moved past are inert, choosing one does nothing, and the current passage is shown.
- **SPW-40** A response to an older read never replaces what a newer read showed.
- **SPW-41** Ended: the story's last passage is shown as its ending, with no option and no way to read on, and the journal and archive stay reachable. (not built: Story Play does not model an ending)
- **SPW-24** A refused or missing story removes its passages and history from the screen and from the cache, and reads "not available"; an outage reads as unavailable with a retry, never as empty.

**While the Storyteller works.** Constrained by [while the Storyteller works](../../../docs/product/experience/reading-and-choosing.md#while-the-storyteller-works) and [a new passage](../../../docs/product/experience/reading-and-choosing.md#a-new-passage).

- **SPW-25** The last published passage stays readable, and the screen shows only the phase the server reports, never invented progress and never a bare spinner.
- **SPW-26** Progress hints only prompt an authorized read of the story; while hints are lost the screen says progress may be out of date and reads the story at bounded, backing-off intervals until it settles, including while it is held.
- **SPW-27** A new passage and its options replace the old ones together. When the participant is reading elsewhere on the page, a discreet **Read new passage** notice appears instead of moving the page; it never takes focus or scrolls by itself. (unverified: where the reader is is measured against a stubbed layout, not in a browser)

**The journal.** Constrained by [the journal](../../../docs/product/experience/journal-and-return.md#the-journal).

- **SPW-28** The journal lists published passages newest first, loads older ones only when asked, and shows their options as inert text.
- **SPW-29** Each listed passage opens on its own page in its exact original text.
- **SPW-39** A past passage is shown with what it was published with, never with the story's current styling or state ([continuity and history](../../../docs/product/story/continuity-and-history.md#history)). (not built: the publication carries no publication-time presentation)
- **SPW-30** From the journal the participant returns to the current passage in one step, and their place in the journal is kept when they come back. (unverified: the return to the journal entry is proven against a stand-in for Next navigation, not in a browser)
- **SPW-31** An empty journal says there are no passages yet; a failed or refused journal is never shown as empty.

**Starting a blocked opening.** Constrained by Story Play's [opening recovery](../../domain/story-play/REQUIREMENTS.md#starting-a-story).

- **SPW-32** Where the story's opening is blocked, the screen shows why, and the maximum the opening may draw beside the control that starts it; starting it is an explicit consent, under the same send-once and unknown-outcome rules as a choice (SPW-8 to SPW-13). (not built: the story read does not say why the opening is blocked)

**Accessibility.** Constrained by [reading and choosing, accessibility](../../../docs/product/experience/reading-and-choosing.md#accessibility) and [accessibility](../../../docs/product/policies/accessibility.md#required-behavior).

- **SPW-33** At 320 CSS pixels wide, with enlarged text, by keyboard and with reduced motion, every paragraph and every current option is reachable and none is clipped.
- **SPW-34** Received, pending and settled are announced distinctly and politely, an acknowledged choice is never announced as a completed outcome, and refusals, failures and a failed refresh are announced as alerts. (unverified: not checked with a screen reader)

**First render.** Constrained by the [stack's route files](../../../.agents/rules/stack-web.md#route-files-appswebapp).

- **SPW-35** The server entry reads the story view for the first render, or answers nothing for any failure, so the screen reads it again in the browser.

**Public surface.** The package exports TypeScript source through its export map; consumers import only these entries.

- **SPW-42** `@offscreen/story-play-web` exports at runtime exactly `JournalScreen`, `NowScreen` and `PublicationScreen`, and nothing else.
- **SPW-43** `@offscreen/story-play-web/server` exports at runtime exactly `loadStoryView`, and nothing else.

## Invariants

- **SPW-36** Reading, opening the journal or a past passage, and moving around never send a command or spend anything ([reading is not steering](../../../docs/product/experience/reading-and-choosing.md#invariants)).
- **SPW-37** Only an option of the current passage can be chosen, and the screen never shows an outcome the story has not published.
- **SPW-38** Controls are the design system's primitives in their own variants, without local restyling. (inspection) (not built: option buttons are restyled locally, because the design system has no button variant that wraps a long label)

## Bounds

- **Policy:** progress reads without a stream back off 2, 5 and 10 s on failures, and unchanged reads of a held story back off 2, 5, 10 and 30 s: constants in [`src/live/use-progress-fallback.ts`](src/live/use-progress-fallback.ts). Ordinary reads use a 30 s stale time and one retry of a transient failure ([stack web](../../../.agents/rules/stack-web.md#state-and-data)).

> **Needs clarification:** how long writing may take before it is shown as taking longer than expected (SPW-18): owned by [responsiveness](../../../docs/product/policies/responsiveness.md#required-behavior).

## Not required

- Recaps after a break, contextual details, rule checks, forks and searching history: not built in Story Play's current scope ([Story Play, not required](../../domain/story-play/REQUIREMENTS.md#not-required)); each needs its provider first.
- Free-text input to the story: [choosing](../../../docs/product/experience/reading-and-choosing.md#choosing).
- Illustration, ambience and scene styling: no story carries them yet; the [design system](../design-system/REQUIREMENTS.md) owns how they are applied.
