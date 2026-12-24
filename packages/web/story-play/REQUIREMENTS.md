# Story Play screens requirements

Component requirements of `@offscreen/story-play-web`, ID prefix `SPW`. **Owns:** the screens inside a story: the current passage and its options, choosing and every state of continuing, what is shown while the Storyteller works, the journal and a single past passage, and the browser record that keeps a paid choice from being sent twice. **Does not own:** what holds when a story continues, admission, quotes and outcomes ([Story Play](../../domain/story-play/REQUIREMENTS.md)); charging ([Usage](../../commerce/usage/REQUIREMENTS.md)); the session fence ([AW-15 to AW-26](../authn/REQUIREMENTS.md)); the transport ([web-http](../http/REQUIREMENTS.md)); the story archive ([library-web](../library/REQUIREMENTS.md)); the visual language ([design system](../design-system/REQUIREMENTS.md)). The [file list](#files) names every file; development notes are in the [README](README.md).

## Purpose

Let a participant read their story and steer it, with every state of continuing shown honestly and no choice ever sent or charged twice ([reading and choosing](../../../docs/product/experience/reading-and-choosing.md#purpose), [journal and return](../../../docs/product/experience/journal-and-return.md#purpose)). Consumers: the story, journal and past-passage pages of `apps/web`, and its development story host.

## Required behavior

**The current passage.** Constrained by [the current passage](../../../docs/product/experience/reading-and-choosing.md#the-current-passage).

- **SPW-1** The screen shows the current published passage in full, as text, in order, with its title when it has one.
- **SPW-2** Every current option appears exactly once, in one group, never clipped or inside a nested scroll; a long passage or enlarged text makes the page grow.
- **SPW-4** The journal and the story archive are reachable from the screen without competing with the current passage; the archive link appears only where the archive answers.

**Choosing.** Constrained by [choosing](../../../docs/product/experience/reading-and-choosing.md#choosing) and [charges and spending](../../../docs/product/policies/charges-and-spending.md#invariants).

- **SPW-5** Choosing sends, with the choice, the maximum the story view reports for the next step ([SP-91](../../domain/story-play/REQUIREMENTS.md#reading-a-story), [SP-32](../../domain/story-play/REQUIREMENTS.md#admitting-a-step)). No amount is shown anywhere on the screen ([participant screens show no amounts](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much)); a `maximum_changed` refusal reads the story again and says the choice could not be taken because something changed, so the participant can choose again.
- **SPW-6** Choosing shows at once that the choice was received, and every option stops looking choosable while the next passage is written.
- **SPW-7** If the server refuses a choice with `maximum_changed`, the screen says that nothing was started, without an amount (SPW-5), and asks the participant to choose again; the next choice sends the maximum the story view then reports.
- **SPW-8** A choice is sent once, identified by the story, the passage and the option it names; it is never paused for a reconnect, queued, retried or replayed ([durability and recovery](../../../docs/system/durability-and-recovery.md#required-behavior)).
- **SPW-9** Before a choice is sent, a record of it is written to the tab's storage; if the record cannot be written, nothing is sent and the participant is told.
- **SPW-10** The record is parsed with a schema when read. If it cannot be read, it is kept, no paid control can be used and the participant is told ([stack web](../../../.agents/rules/stack-web.md#state-and-data)).
- **SPW-11** The record holds only the command's kind, story, passage and option (for a retry, the failed attempt) and the maximum sent, and belongs to the session incarnation that wrote it. (not built: the record holds a quote reference)
- **SPW-12** After a lost response or an unacknowledged result, the screen reads the story view and never shows the choice as success or failure until it does; the record is cleared only when the view shows a continuation of that passage (the choice was admitted, [SP-22](../../domain/story-play/REQUIREMENTS.md#continuing-a-story)), when it proves the choice was never admitted, or when the story has moved past the passage it was made from ([reading and choosing, states](../../../docs/product/experience/reading-and-choosing.md#states)).
- **SPW-13** A refusal that the API's published refusal codes mark as made before admission clears the record and shows its reason; any other failure keeps the record and reads the story view once.
- **SPW-14** The screen never states a limit that the server did not send.

**States.** Constrained by the states table of [reading and choosing](../../../docs/product/experience/reading-and-choosing.md#states), [access and entitlements](../../../docs/product/policies/access-and-entitlements.md) and [responsiveness](../../../docs/product/policies/responsiveness.md#required-behavior). Each state has its own wording.

- **SPW-15** Received: the choice was received and the next passage is being written; it is not presented as a consequence.
- **SPW-16** Not accepted: the refusal's reason, and that nothing changed in the story.
- **SPW-17** Failed: writing failed, the story is unchanged, and the same choice can be tried again where the server offers a retry, naming the attempt it expects. The screen also says that anything the attempt used counts against the allowance, without an amount ([failed attempts count](../../../docs/product/policies/charges-and-spending.md#invariants)); the wording holds whether or not it used anything, which the story view does not tell.
- **SPW-18** Taking longer than expected: writing is still under way past the usual time, presented as neither failure nor success. (not built: the threshold is not settled, see below)
- **SPW-20** Allowance used up: the allowance shared across the participant's stories cannot pay; the choice is not shown as accepted, and a one-time allowance is never presented as renewing.
- **SPW-22** Offline: a lost connection is shown as such, not as a story outcome.
- **SPW-23** Out of date: options of a passage the story has moved past are inert, choosing one does nothing, and the current passage is shown.
- **SPW-40** A response to an older read never replaces what a newer read showed.
- **SPW-24** A refused or missing story removes its passages and history from the screen and from the cache, and reads "not available"; an outage reads as unavailable with a retry, never as empty.

**While the Storyteller works.** Constrained by [while the Storyteller works](../../../docs/product/experience/reading-and-choosing.md#while-the-storyteller-works) and [a new passage](../../../docs/product/experience/reading-and-choosing.md#a-new-passage).

- **SPW-25** The last published passage stays readable, and the screen shows only the phase the server reports, never invented progress and never a bare spinner.
- **SPW-26** Progress hints only prompt an authorized read of the story; while hints are lost the screen says progress may be out of date and reads the story at bounded, backing-off intervals until it settles.
- **SPW-27** A new passage and its options replace the old ones together. When the participant is reading elsewhere on the page, a discreet **Read new passage** notice appears instead of moving the page; it never takes focus or scrolls by itself. (unverified: where the reader is is measured against a stubbed layout, not in a browser)

**The journal.** Constrained by [the journal](../../../docs/product/experience/journal-and-return.md#the-journal).

- **SPW-28** The journal lists published passages newest first, loads older ones only when asked, and shows their options as inert text.
- **SPW-29** Each listed passage opens on its own page in its exact original text.
- **SPW-39** A past passage is shown with what it was published with, never with the story's current styling or state ([continuity and history](../../../docs/product/story/continuity-and-history.md#history)). (not built: the publication carries no publication-time presentation)
- **SPW-30** From the journal the participant returns to the current passage in one step, and their place in the journal is kept when they come back. (unverified: the return to the journal entry is proven against a stand-in for Next navigation, not in a browser)
- **SPW-31** An empty journal says there are no passages yet; a failed or refused journal is never shown as empty.

**Before the first passage.** Constrained by [starting](../../../docs/product/experience/story-creation.md#starting) and Story Play's [story view before passage 1](../../domain/story-play/REQUIREMENTS.md#reading-a-story).

- **SPW-44** Before passage 1 exists, the screen shows the opening step's state from the story view: being written with the Storyteller's activity, or failed with its retry (under SPW-5 to SPW-13). (not built: the screen knows a blocked opening instead)

**Illustrations.** Constrained by [reading and choosing: illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations) and [SP-213](../../domain/story-play/REQUIREMENTS.md).

- **SPW-45** An illustration, or its state, appears below the passage text and never replaces, moves or covers the text or the options; where the passage carries none, nothing appears, and an image that cannot be loaded is hidden without a message.
- **SPW-46** A shown illustration is the stored image at its reported size, loaded lazily, with the alternative text "Illustration of passage N".
- **SPW-47** Where the view offers an illustration (none or failed), any published passage, the current one or a past one on its page, shows a control to ask, which sends the maximum the view reports once and then reads the story and that passage again; a refusal is shown in the words of a choice's refusal (SPW-7, SPW-20, SPW-21). Pending reads "Illustration pending" and failed reads "Illustration unavailable" with the control to ask again; neither is announced as a story event. The `writing_paused` refusal is shown likewise (SPW-49). Only a refusal made before admission (SPW-13) says nothing was started: any other failed answer to a sent request, a lost connection, a timeout and a server failure included, says it is not yet known whether the request was received; the story and the passage are read again, the request is never sent again by itself, and the participant may ask again, which cannot illustrate the passage twice ([SP-209](../../domain/story-play/REQUIREMENTS.md)).
- **SPW-48** While an illustration is pending, an unchanged story is read again at its own backing-off intervals when no stream is accepted (SPW-26), and a past passage's page reads that passage again at the same intervals; both stop once it is shown or failed. (unverified: the current story's interval is not driven by a test)
- **SPW-49** The refusal `writing_paused` reads "Writing is paused for now. Nothing was started." A step failed as `paused` reads "Writing did not finish, and the story is unchanged. Writing was paused." and then what every failed step says of the allowance (SPW-17).

**Accessibility.** Constrained by [reading and choosing, accessibility](../../../docs/product/experience/reading-and-choosing.md#accessibility) and [accessibility](../../../docs/product/policies/accessibility.md#required-behavior).

- **SPW-33** At 320 CSS pixels wide, with enlarged text, by keyboard and with reduced motion, every paragraph and every current option is reachable and none is clipped.
- **SPW-34** Received, pending and settled are announced distinctly and politely, an acknowledged choice is never announced as a completed outcome, and refusals, failures and a failed refresh are announced as alerts. (unverified: not checked with a screen reader)

**First render.** Constrained by the [stack's route files](../../../.agents/rules/stack-web.md#route-files-appswebapp).

- **SPW-35** The server entry reads the story view for the first render, or answers nothing for any failure, so the screen reads it again in the browser.

**Public surface.** The package exports TypeScript source through its export map; consumers import only these entries.

- **SPW-42** `@offscreen/story-play-web` exports at runtime exactly `JournalScreen`, `NowScreen` and `PublicationScreen`, and nothing else.
- **SPW-43** `@offscreen/story-play-web/server` exports at runtime exactly `loadStoryView`, and nothing else.

## Files

Story Play Web is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder        | Holds                                                             | May import from              |
| ------------- | ----------------------------------------------------------------- | ---------------------------- |
| `screens/`    | What a story page mounts                                          | `components/`, `live/`, `./` |
| `components/` | The parts of those screens                                        | `live/`, `./`                |
| `live/`       | Keeping a viewed story current: the change stream and the rereads | `./`                         |
| `server/`     | The server-only read for a story page's first render              | `./`                         |
| `./`          | The public entry, the command, the requests and the plain modules | `screens/`                   |

| File                                | Its job                                                                                                                                                                                      | Must not hold                                                                                                                         |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                          | The root entry: exports exactly the three screens and their props types (SPW-42).                                                                                                            | Anything but exports                                                                                                                  |
| `use-command.ts`                    | The participant's command as a screen uses it: composes the record, the send and the check, holds the guard against a double click, and says what blocks paid controls (SPW-6, SPW-8).       | The send (`use-send-command.ts`), the check (`use-check-command.ts`) or following the record (`use-command-record.ts`)                |
| `use-command-record.ts`             | Follows the tab's record of this story's command, and clears it when the view shows it resolved (SPW-9 to SPW-12).                                                                           | How the record is kept (`command-record.ts`) or what resolves it (`command-resolution.ts`)                                            |
| `use-send-command.ts`               | Sends one command: the guards, the record, the request, and the one read after an unknown outcome (SPW-6, SPW-8, SPW-9, SPW-12, SPW-13, SPW-24).                                             | How the record is kept (`command-record.ts`) or what a refusal means (`refusals.ts`)                                                  |
| `use-check-command.ts`              | The participant's check of an unconfirmed command: one new story read, never a resend (SPW-12).                                                                                              | Sending a command (`use-send-command.ts`)                                                                                             |
| `command-record.ts`                 | The record of a sent command in the tab's storage: its schema and key, reading, saving, clearing, telling every screen of the tab, and forgetting other sessions' records (SPW-9 to SPW-11). | When a record is saved or cleared (`use-send-command.ts`, `use-check-command.ts`, `use-command-record.ts`)                            |
| `command-resolution.ts`             | Whether a story view shows what the recorded command asked for (SPW-12).                                                                                                                     | Reading the story or clearing the record (`use-send-command.ts`, `use-check-command.ts`, `use-command-record.ts`)                     |
| `refusals.ts`                       | What a refusal or failure means: which refusals were made before admission, which notice each gives, and which refuses the story (SPW-7, SPW-13, SPW-16, SPW-20, SPW-24, SPW-49).            | The wording of a notice (`story-text.ts`)                                                                                             |
| `story-text.ts`                     | The wording of a step, of a command's notice and of what the screen announces politely, loading and refused included (SPW-5, SPW-15, SPW-17, SPW-25, SPW-34, SPW-49).                        | Which notice a refusal gives (`refusals.ts`)                                                                                          |
| `queries.ts`                        | The query options and cache keys, the reads, the command request, and what a refused read does to the cache (SPW-24, SPW-28, SPW-29, SPW-40).                                                | What a failure means (`refusals.ts`), whether a failed read is retried (`read-retry.ts`) or when to read again (`live/poll-delay.ts`) |
| `read-retry.ts`                     | Whether a failed ordinary read is tried once more (SPW-24).                                                                                                                                  | Repeating a read of unsettled work (`live/poll-delay.ts`)                                                                             |
| `illustration-request.ts`           | One passage's illustration: the address of its image and the request for it (SPW-45, SPW-47).                                                                                                | The words of its refusal (`story-text.ts`)                                                                                            |
| `wire.ts`                           | The schemas Story Play's response schemas do not own: the acknowledgement and the change notice (SPW-12, SPW-26).                                                                            | A story or passage shape, which the owning package exports                                                                            |
| `abort-signal-of.ts`                | Reads the session scope's abort signal out of a mutation's metadata (SPW-8).                                                                                                                 | What an ended scope means for a command (`use-send-command.ts`)                                                                       |
| `use-new-passage.ts`                | Which passage the screen opened on, and whether a newer one is offered to a reader elsewhere on the page (SPW-27).                                                                           | The notice's button or the focus it moves (`screens/now-screen.tsx`)                                                                  |
| `live/use-story-events.ts`          | The one change stream of a viewed story and whether it is live, or the browser is offline (SPW-22, SPW-26).                                                                                  | Reading the story itself (`queries.ts`) or polling (`live/use-progress-fallback.ts`)                                                  |
| `live/use-progress-fallback.ts`     | Reads the story again while no stream is accepted and its work is unsettled (SPW-26).                                                                                                        | How long to wait (`live/poll-delay.ts`)                                                                                               |
| `live/poll-delay.ts`                | How long until unsettled work is read again, for a story and for a past passage, and when not at all (SPW-26, SPW-48).                                                                       | Starting a read (`live/use-progress-fallback.ts`, `screens/publication-screen.tsx`)                                                   |
| `screens/now-screen.tsx`            | The current passage's page: reads the story, decides which state to show, puts the announcement in its live region, and arranges the parts (SPW-4, SPW-24, SPW-27, SPW-34, SPW-35, SPW-44).  | Sending a command (`use-command.ts`) or the parts' markup (`components/`)                                                             |
| `screens/journal-screen.tsx`        | The journal page: published passages newest first, older ones on request, with its states (SPW-28, SPW-30, SPW-31).                                                                          | The request for a page of passages (`queries.ts`)                                                                                     |
| `screens/publication-screen.tsx`    | One past passage's page: reads the passage its address names, its way back to the journal entry, and rereading while its illustration is pending (SPW-29, SPW-30, SPW-48).                   | The passage's states and markup (`components/passage-content.tsx`)                                                                    |
| `components/archive-link.tsx`       | The link to the story's archive, shown only where the archive answers (SPW-4).                                                                                                               | Any other navigation of the screen (`screens/now-screen.tsx`)                                                                         |
| `components/current-story.tsx`      | The story as it stands: the passage with its illustration, the request's progress, the step, the options and the offer of a newer passage (SPW-4, SPW-27).                                   | Reading the story (`screens/now-screen.tsx`) or sending a command (`use-command.ts`)                                                  |
| `components/story-header.tsx`       | The story's title and its links to the journal and the archive (SPW-4).                                                                                                                      | The story's content (`components/current-story.tsx`)                                                                                  |
| `components/story-refused.tsx`      | What the page shows of a story that is not available, with the way back (SPW-24).                                                                                                            | When a story counts as refused (`queries.ts`)                                                                                         |
| `components/choice-list.tsx`        | The current passage's options, choosable only where the view offers a step (SPW-2, SPW-5, SPW-23, SPW-37).                                                                                   | Whether a command is already out (`use-command.ts`)                                                                                   |
| `components/continuation-panel.tsx` | The step from the current passage, or the opening, and its retry (SPW-17, SPW-25, SPW-44).                                                                                                   | The step's words (`story-text.ts`)                                                                                                    |
| `components/illustration.tsx`       | A passage's illustration or its state, and asking for it (SPW-45 to SPW-47).                                                                                                                 | The request's address and body (`illustration-request.ts`)                                                                            |
| `components/paid-button.tsx`        | The one paid control of a choice or retry: the click is the agreement, and no amount is shown (SPW-5).                                                                                       | What the click sends (`components/choice-list.tsx`, `components/continuation-panel.tsx`)                                              |
| `components/passage.tsx`            | A passage's heading and exact text, or that it is erased or unreadable, with room below for its illustration (SPW-1, SPW-45).                                                                | Options of any kind (`components/choice-list.tsx`, `components/past-passage.tsx`)                                                     |
| `components/passage-content.tsx`    | The states of the past passage's page: loading, refused, unavailable with its retry, or the passage (SPW-24, SPW-29).                                                                        | The read itself (`screens/publication-screen.tsx`)                                                                                    |
| `components/past-passage.tsx`       | A published passage with the options offered then as text, and its illustration (SPW-29, SPW-39, SPW-47).                                                                                    | Anything that can be chosen (`components/choice-list.tsx`)                                                                            |
| `components/story-alerts.tsx`       | What the screen's alert region says: the last command's notice, an unreadable record, an outage and a failed refresh (SPW-10, SPW-16, SPW-24, SPW-34).                                       | The alert region itself (`screens/now-screen.tsx`)                                                                                    |
| `components/story-progress.tsx`     | The connection's state and the participant's own request: sending, or unconfirmed with its check (SPW-12, SPW-18, SPW-22, SPW-26).                                                           | The step being written (`components/continuation-panel.tsx`)                                                                          |
| `server/load-story-view.ts`         | `loadStoryView`: the server-only read of the story view for the first render, or nothing (SPW-35).                                                                                           | Telling a refusal from an outage (`queries.ts`)                                                                                       |
| `server/index.ts`                   | The `server` entry: exports exactly `loadStoryView` and its input type (SPW-43).                                                                                                             | Anything but exports                                                                                                                  |

## Invariants

- **SPW-36** Reading, opening the journal or a past passage, and moving around never send a command or spend anything ([reading is not steering](../../../docs/product/experience/reading-and-choosing.md#invariants)).
- **SPW-37** Only an option of the current passage can be chosen, and the screen never shows an outcome the story has not published.
- **SPW-38** Controls are the design system's primitives in their own variants, without local restyling. (inspection) (not built: option buttons are restyled locally, because the design system has no button variant that wraps a long label)

## Bounds

- **Policy:** progress reads without a stream back off 2, 5 and 10 s on failures, and unchanged reads while an illustration is pending back off 2, 5, 10 and 30 s: constants in [`src/live/poll-delay.ts`](src/live/poll-delay.ts). Ordinary reads use a 30 s stale time and one retry of a transient failure ([stack web](../../../.agents/rules/stack-web.md#state-and-data)).

> **Needs clarification:** how long writing may take before it is shown as taking longer than expected (SPW-18): owned by [responsiveness](../../../docs/product/policies/responsiveness.md#required-behavior).

## Not required

- Recaps after a break, contextual details, rule checks, forks and searching history: not built in Story Play's current scope ([Story Play, not required](../../domain/story-play/REQUIREMENTS.md#not-required)); each needs its provider first.
- Reading on when a passage offers no options, and an ended story: held by the first increment's scope, which offers 2 to 5 options per passage and no ending ([SP-192](../../domain/story-play/REQUIREMENTS.md#bounds)). The former SPW-3 and SPW-41 return with them.
- Free-text input to the story: [choosing](../../../docs/product/experience/reading-and-choosing.md#choosing).
- Ambience and scene styling: no story carries them yet; the [design system](../design-system/REQUIREMENTS.md) owns how they are applied.
