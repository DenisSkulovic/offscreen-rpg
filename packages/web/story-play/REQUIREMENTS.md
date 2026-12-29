# packages/web/story-play requirements

- **ID prefix:** `SPW`
- **Kind:** web package
- **Owns:** the screens inside a story: the current passage and its options, choosing and every state of continuing, what is shown while the Storyteller works, the journal and a single past passage, illustrations, and the browser's record that keeps a choice from being sent twice.
- **Does not own:** what holds when a story continues, whether a step is accepted and what became of it ([Story Play](../../domain/story-play/REQUIREMENTS.md)), what a step costs ([Usage](../../commerce/usage/REQUIREMENTS.md)), the session a page belongs to and the policy of reads and commands ([authn-web](../authn/REQUIREMENTS.md)), the transport ([web-http](../http/REQUIREMENTS.md)), the story archive ([library-web](../library/REQUIREMENTS.md)), beginning a story ([stories-web](../stories/REQUIREMENTS.md)), the visual language ([design system](../design-system/REQUIREMENTS.md)).

## Purpose

Let a participant read their story and steer it, with every state of continuing shown honestly and no choice ever sent twice by itself ([reading and choosing](../../../docs/product/experience/reading-and-choosing.md#purpose), [journal and return](../../../docs/product/experience/journal-and-return.md#purpose)).
Consumers: `@offscreen/web` (the story, journal and past-passage pages, and its development story host).

## Promises

- **SPW-P1** **The story is there to read.** A person reads the current passage whole and as it was written, with everything that can be chosen from it now; a text that was erased is called that. When the next passage is published, it takes the place of the old one at once, together with its options. The page does not scroll by itself, and a person who was reading further down gets a notice that leads to it. The reason for a refused choice stands at the option pressed, and everything else that arrives stands below. Reading on where nothing is offered, and a look of the story's own, are not built yet.
  For: [the current passage](../../../docs/product/experience/reading-and-choosing.md#the-current-passage), [a new passage](../../../docs/product/experience/reading-and-choosing.md#a-new-passage), [presentation](../../../docs/product/experience/reading-and-choosing.md#presentation), [continuing a story](../../../docs/product/story/options-and-choices.md#continuing-a-story).
- **SPW-P2** **Nothing is sent twice by itself.** However often a person clicks, reloads or loses the connection, one choice goes out once, and so does another try. While nobody knows whether it arrived, the page of that story in that browser tab sends no other. The participant can send that same one again, which cannot start it twice.
  For: [states](../../../docs/product/experience/reading-and-choosing.md#states), [never charged twice](../../../docs/product/policies/charges-and-spending.md#invariants), [unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-22, SP-41).
- **SPW-P3** **What became of a choice is told truly.** Received, refused, failed, paused, no allowance left, out of date, offline and not yet known each have words of their own, and nothing counts as done before the story has published it. That writing takes unusually long, and that a story has ended, are not told yet.
  For: [states](../../../docs/product/experience/reading-and-choosing.md#states), [no false success](../../../docs/product/experience/reading-and-choosing.md#invariants), [unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior).
- **SPW-P4** **A wait shows what is really going on.** While the next passage is written, the last one stays readable and the screen says what the Storyteller is doing. The new passage comes without a reload, also when live changes fail. For that the screen asks the server no more often than it needs to.
  For: [while the Storyteller works](../../../docs/product/experience/reading-and-choosing.md#while-the-storyteller-works), [responsiveness](../../../docs/product/policies/responsiveness.md#required-behavior), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants).
- **SPW-P5** **No prices in a story.** Choosing is all the agreement that is needed, and no screen here shows an amount. With each choice goes the highest cost that the server had named; the server refuses a higher one, and then the person is asked to choose again. When the allowance, the budget that a person has for all their stories, cannot pay, the screen says so.
  For: [who pays and how much](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-32).
- **SPW-P6** **Reading is not steering.** Opening a story, its journal or a past passage and moving around never continues the story, writes anything or spends anything.
  For: [reading is not steering](../../../docs/product/experience/reading-and-choosing.md#invariants), [reading history changes nothing](../../../docs/product/experience/journal-and-return.md#invariants).
- **SPW-P7** **The past stays as it was.** The journal leads to every passage in its exact text, with the options it offered, and none of them can be chosen again. Finding the same place again works only from a past passage and for a few minutes, which is a defect. The look that a passage had and the name of the Storyteller who wrote it, a summary for whoever returns, an overview, a search, and beginning a story of its own from an earlier passage are not built yet.
  For: [the journal](../../../docs/product/experience/journal-and-return.md#the-journal), [returning after a break](../../../docs/product/experience/journal-and-return.md#returning-after-a-break), [history](../../../docs/product/story/continuity-and-history.md#history).
- **SPW-P8** **An illustration is an extra.** Whoever may choose in the story can ask for a picture of any published passage. It never stands in the way of reading or choosing, whether it is late, fails or never comes. Whoever has turned pictures off is meant to see none; that is not built yet.
  For: [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations), [presentation](../../../docs/product/experience/reading-and-choosing.md#presentation), [the no-art mode](../../../docs/product/experience/settings.md#personal-settings).
- **SPW-P9** **Everybody can use it.** The story works by keyboard, with a screen reader, in a narrow window and with enlarged text, and shows words in any script correctly. Two things are still missing: the keyboard loses its place when a pressed control goes away, and a text does not say which language it is in.
  For: [accessibility of reading](../../../docs/product/experience/reading-and-choosing.md#accessibility), [accessibility](../../../docs/product/policies/accessibility.md#required-behavior).
- **SPW-P10** **Only for those who may read it.** When a person may no longer read the story, it leaves the screen as soon as the browser learns of it, and does not come back until they may read it again. The journal and the past passages then stay away too long, which is a defect. A choice that is not settled under one sign-in is not taken up under another. An outage is not mistaken for a refusal.
  For: [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [authentication and story membership](../../../docs/system/identity-and-access.md#required-behavior), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-99, SP-101).
- **SPW-P11** **The page arrives filled.** Whoever opens a story gets a page that already holds the passage, where the server could read it. A page of the application can show a story only through the three finished screens, so what is promised here holds wherever a story is shown.
  For: [Web](../../../apps/web/REQUIREMENTS.md) (WEB-1, WEB-21), [waiting is never a blank screen](../../../docs/product/policies/responsiveness.md#required-behavior).
- **SPW-P12** **The rest of the story is at hand, and out of the way.** The journal and the archive, which holds the documents that the Storyteller keeps about the story, are one step from the passage. Looking up people, places and matters still open, changing how the story is told while it runs, and the record of rolled dice are not built yet.
  For: [the current passage](../../../docs/product/experience/reading-and-choosing.md#the-current-passage), [story context](../../../docs/product/experience/story-context.md#required-behavior), [a story's adjustments](../../../docs/product/experience/settings.md#a-storys-adjustments).

## Interface

The package exports TypeScript source through its export map; consumers import only these entries.

### Offers

| Name                                                                  | Kind     | Statements                                                                                                         |
| --------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------ |
| `NowScreen`, the current passage                                      | screen   | [The current passage](#the-current-passage) to [while the Storyteller works](#while-the-storyteller-works), SPW-47 |
| `JournalScreen`, the published passages                               | screen   | SPW-28, SPW-30, SPW-31, SPW-66, SPW-67, SPW-82                                                                     |
| `PublicationScreen`, one past passage                                 | screen   | SPW-29, SPW-30, SPW-39, SPW-47, SPW-48, SPW-53, SPW-64, SPW-82                                                     |
| `./server`: `loadStoryView`, the story as first read for its own page | function | SPW-35                                                                                                             |

### Errors

None: the screens show every failure themselves, and `loadStoryView` leaves a failed read to the browser (SPW-35).

### Configuration

None: the package reads no setting; the API's address arrives with the call of `loadStoryView`.

## Required behavior

### The current passage

Constrained by [the current passage](../../../docs/product/experience/reading-and-choosing.md#the-current-passage), [a new passage](../../../docs/product/experience/reading-and-choosing.md#a-new-passage) and [presentation](../../../docs/product/experience/reading-and-choosing.md#presentation).

- **SPW-1** The screen shows the current published passage in full, as text, in order and paragraph by paragraph, with its title when it has one. (for SPW-P1)
- **SPW-53** If the text of a passage was erased or cannot be read, the screen that shows the passage in full says which of the two it is.
  Without it, the passage would look empty. (for SPW-P1)
- **SPW-2** Every current option appears exactly once, with what it states of its cost and risk, in one group, never clipped or inside a nested scroll; a long passage or enlarged text makes the page grow. (for SPW-P1)
- **SPW-55** Where the current passage offers no options and the story goes on, the screen offers to read on. (not built) (for SPW-P1)
- **SPW-27** A new passage and its options replace the old ones at once and together.
  If its top is off the screen then, a discreet **Read new passage** notice appears, which leads to its heading.
  It goes once that heading comes into view; focus that it held goes to the heading.
  Otherwise nothing unpressed takes focus or scrolls. (for SPW-P1)
- **SPW-54** Whatever else arrives (progress, a notice, a lost connection, an illustration or its state) stands below the passage and its options, and never replaces, moves or covers either.
  The exceptions are the words of SPW-60 and a refusal at its option (SPW-16), which may move the options below that one: they follow the person's own press. (for SPW-P1, SPW-P8)
- **SPW-44** Before passage 1 exists, the screen shows the opening step as the [story view](../../domain/story-play/REQUIREMENTS.md#reading-a-story) reports it: being written, with the Storyteller's activity, or failed, with its retry.
  Without it, a story whose opening failed would be an empty page. (for SPW-P3, SPW-P4)
- **SPW-57** A story's look stays the same from passage to passage, and a scene's look goes with its passage.
  Reading, choosing and every message keep their place and their look in any of them ([design system](../design-system/REQUIREMENTS.md), DS-15). (not built) (for SPW-P1)

### Choosing

Constrained by [choosing](../../../docs/product/experience/reading-and-choosing.md#choosing) and [charges and spending](../../../docs/product/policies/charges-and-spending.md#invariants).

- **SPW-5** Choosing sends, at one press and without a further question, the choice and the maximum that the story view reports for the next step, and a retry the one reported for it ([SP-91](../../domain/story-play/REQUIREMENTS.md#reading-a-story), [SP-32](../../domain/story-play/REQUIREMENTS.md#admitting-a-step)). (for SPW-P5)
- **SPW-14** The screen shows no amount of money anywhere, the maximum it sends included, and never states a limit that the server did not send. (for SPW-P5)
- **SPW-6** Choosing shows at once that the request is on its way, and every option stops looking choosable while it is sent and while the next passage is written. (for SPW-P2, SPW-P3)
- **SPW-8** A choice or a retry is sent once, identified by the story and the passage and option, or the failed attempt, that it names.
  A double press, a reload or a second screen of the tab never sends it again, and it is never paused for a reconnect, queued, retried or replayed by itself (SPW-59). (for SPW-P2)
- **SPW-9** Before a choice or a retry is sent, a record of it is written to the tab's storage; if the record cannot be written, nothing is sent and the participant is told. (for SPW-P2)
- **SPW-10** The record is checked against a schema when read.
  If it cannot be read, it is kept, and no choice, retry or illustration can be started from this story's page in this tab.
  The participant is told, with the way out: to allow site storage, or to open the story in a new tab. (for SPW-P2)
- **SPW-11** The record holds only the kind of command, the story, the passage and the option (for a retry, the failed attempt) and the maximum sent.
  It belongs to the session that wrote it; the records of other sessions are removed from the tab. (for SPW-P2, SPW-P10)
- **SPW-12** After a lost or unacknowledged answer, the story is read again, and until a read settles it the screen says that the outcome is not known yet, never success or failure.
  The participant can check again, which only reads. (for SPW-P2, SPW-P3)
- **SPW-58** The record is cleared only by an acknowledgement, by a refusal that proves that nothing was started (SPW-13), or by a view, read by the browser itself, that shows the story gone on from that passage or the failed attempt tried again.
  The view that the page was rendered with may be older than the choice. (for SPW-P2)
- **SPW-13** A refusal whose code proves that nothing was started, as [Story Play](../../domain/story-play/REQUIREMENTS.md#admitting-a-step) publishes them (SP-39), clears the record and shows its reason.
  Any other failure keeps the record and reads the story once; when the session was refused, the record stays and nothing is read. (for SPW-P2, SPW-P3)
- **SPW-59** While the outcome of a choice or a retry is not known, the participant can send it again, unchanged, maximum included.
  The screen says that this cannot start it twice ([SP-22, SP-41](../../domain/story-play/REQUIREMENTS.md#continuing-a-story)); a `not_found` to it keeps the record.
  Without it, one that never arrived blocks the story's page, because no read settles it. (for SPW-P2)

### Before the story begins

Constrained by [the setup is ready](../../../docs/product/experience/story-creation.md#the-setup-is-ready). The states and commands are those of [Story Play](../../domain/story-play/REQUIREMENTS.md#the-setup).

- **SPW-87** Until the story begins, its page shows its setup: being written, with the Storyteller's activity, failed, with the reason and its retry, or ready.
  Of a ready one it says that nothing goes on by itself. (not built) (for SPW-P3, SPW-P4)
- **SPW-88** Of a ready setup the page leads to its documents in the archive, and offers **Write the first passage** as its main action.
  Reading them is offered, never demanded. (not built) (for SPW-P6, SPW-P12)
- **SPW-97** The page offers the commands that the story view offers, and no other ([SP-373](../../domain/story-play/REQUIREMENTS.md#the-setup)); whoever may read but not play sees the state and the documents. (not built)
  Without it, a person would press what the server refuses. (for SPW-P3)
- **SPW-91** Wherever another setup is possible, the page offers **Write a new setup**, and beside it stands that it uses the allowance and takes the place of a present one.
  Where a failed setup can no longer be retried because the Story Prompt has changed, the page says so. (not built) (for SPW-P3, SPW-P5)
- **SPW-92** While a decision is open, the page says that the Story Prompt has changed since the setup was written, and offers **Keep this setup**, **Write a new setup** and **Undo my change**, which saves the earlier text again. (not built) (for SPW-P3)
- **SPW-93** A command of this section that has to wait cannot be pressed, stays reachable by keyboard, and names its reason beside it and to a screen reader: an open decision, a setup being written, or a change that is not saved. (not built) (for SPW-P3, SPW-P9)
- **SPW-94** While another setup is being written, or after it failed, the page says so and that the present one stays, whose documents can still be read. (not built) (for SPW-P3, SPW-P4)
- **SPW-89** Whoever may play sees the Story Prompt in full and can change it, within the bounds of a start and with the same words for a blank or a too long one.
  It is sent only when they save it, and the page says that saving starts nothing. (not built) (for SPW-P3, SPW-P6)
- **SPW-98** While the field differs from the saved Story Prompt, every other command of this section waits, and the page offers to save the change or to discard it. (not built)
  Without it, the story could begin, for good, from a text that its participant has just replaced. (for SPW-P3, SPW-P6)
- **SPW-90** A changed text that is not saved stays in its field through every new read, refusal and failure, and leaving the page, reloading included, asks first.
  It is kept in memory only, never in the browser's storage. (not built) (for SPW-P2, SPW-P10)
- **SPW-99** Saving names the revision that the change was begun from.
  When the Story Prompt was changed elsewhere meanwhile, nothing is overwritten: the page says so and shows the saved text beside the one in the field. (not built) (for SPW-P2, SPW-P3)
- **SPW-100** After an unknown answer to a saved change or a kept setup, the page reads the story again and the control can be pressed again; no record is made of either, because a repeat changes nothing (SP-369). (not built) (for SPW-P2, SPW-P3)
- **SPW-95** Another setup and the first passage go out once, with the maximum that the view gave, and are recorded and followed up as a choice is (SPW-5 to SPW-13, SPW-59).
  The record names the setup step or the setup; a view that shows a later setup step, or that the story has begun, settles it. (not built) (for SPW-P2, SPW-P5)
- **SPW-96** A refusal of a command of this section says what is so, that nothing was started, and what helps; the story is read again.
  For a setup too large to be kept, a shorter text or a new setup helps. (not built) (for SPW-P3)
- **SPW-101** What SPW-25, SPW-26, SPW-48 and SPW-65 say of a passage being written holds for a setup being written. (not built)
  Without it, a finished setup could stay unseen. (for SPW-P4)
- **SPW-102** A screen reader is told once when a setup is ready, when it failed, and when a decision opens or closes; when a pressed control goes away, the focus goes to what took its place. (not built) (for SPW-P9)

### States

Constrained by the [states](../../../docs/product/experience/reading-and-choosing.md#states). Each state has its own wording.

- **SPW-15** Once a choice made on this screen is admitted, it is announced that the choice was received and the next passage is being written, not as a consequence in the story.
  Where the participant chose nothing on this screen (the opening, a retry, a page opened later), only the writing is stated. (for SPW-P3)
- **SPW-60** That the choice was received can also be read on the screen, in words at the chosen option, for as long as its passage is the current one, also after a reload.
  Without it, a person who sees learns only what the Storyteller is doing. (for SPW-P3)
- **SPW-16** A refused request shows the refusal's reason and that nothing was started.
  The reason for a refused choice stands at the option that was pressed, while its passage is the current one.
  Without it, on a small screen the reason may be out of sight.
  The words go when the passage or its step has changed since. (for SPW-P3)
- **SPW-7** If a choice is refused with `maximum_changed`, the story is read again, and the screen says that something changed, that nothing was started, and that the participant can choose again; the next choice sends the maximum then reported.
  Without the last, the same refusal would come back each time. (for SPW-P3, SPW-P5)
- **SPW-61** After such a refusal of a retry, the screen speaks of trying again, not of choosing.
  Without it, a person whose first passage failed is told to choose, where nothing is offered. (for SPW-P3)
- **SPW-20** Allowance used up: when the allowance that all stories of the participant share cannot pay, the screen says so, and that nothing was started.
  The words name no kind of allowance, so they are true for a member too, and a one-time allowance is never presented as renewing. (for SPW-P3, SPW-P5)
- **SPW-49** Writing paused: the screen says that writing is paused for now and that nothing was started, and says nothing about money. (for SPW-P3)
- **SPW-17** Failed: the screen says that writing failed, why the server says it did (a pause included), and that the story is unchanged.
  Where the server offers it, the same step can be tried again, which names the failed attempt.
  It also says that anything the attempt used counts against the allowance. (for SPW-P3)
- **SPW-18** Taking longer than expected: writing is still under way past the usual time, presented as neither failure nor success. (not built) (for SPW-P3)
- **SPW-22** Offline: a lost connection is shown as such, not as a story outcome. (for SPW-P3)
- **SPW-23** Out of date: a choice made from a passage that the story has moved past starts nothing; the screen says that the story moved on and shows the current passage. (for SPW-P3)
- **SPW-56** Ended: the screen says that the story has ended and offers nothing to choose or read on; the journal and the archive stay open. (not built) (for SPW-P3)

### Reading and refusal

- **SPW-40** A response to an older read never replaces what a newer read showed.
  What a page was rendered with is shown only where the browser has read nothing yet, whatever the clocks of the server and the browser say. (for SPW-P1)
- **SPW-24** When the story is refused or missing, its passages and history leave the screen and the cache, nothing more is sent for it, and the page says that it is not available. (for SPW-P10)
- **SPW-62** On the story's own page a refusal lasts until the browser reads the story successfully, which each later visit tries again.
  A page that is shown again as it was first rendered does not bring the story back, however long ago the refusal was. (for SPW-P10)
- **SPW-82** The journal and a past passage are shown again as soon as they can be read again, also when the story's own page was not opened since. (not built) (for SPW-P10)
- **SPW-63** If a read fails for another reason, the page says what could not be loaded and offers to try again, never as empty.
  A later read that fails keeps what was read and says that it could not be refreshed. (for SPW-P10, SPW-P3)
- **SPW-64** If the address names no passage, or one that the server does not have, the page says that this passage is not available.
  That says nothing about the story, which stays as it was read. (for SPW-P10)

### While the Storyteller works

Constrained by [while the Storyteller works](../../../docs/product/experience/reading-and-choosing.md#while-the-storyteller-works).

- **SPW-25** While the next passage is written, the last published one stays readable, and the screen shows only the activity that the server reports: no invented progress and never a bare spinner. (for SPW-P4)
- **SPW-26** A message on the stream of changes only says that something changed; the screen then reads the story again.
  Such a message can be lost without a sign, so the story is also read when the stream opens, and in a visible tab at least every 11 seconds while a passage is being written, whether an illustration is pending too or not. (for SPW-P4)
- **SPW-65** While the stream of changes is not open, the screen says that progress may be out of date, and reads the story at a short, fixed interval until its work settles.
  The interval grows, up to a limit, only after failed reads. (for SPW-P4)
- **SPW-50** If the server refuses the stream of changes, or answers with something that is no stream, the story is read again, and then the stream is opened again as [web-http](../http/REQUIREMENTS.md#an-event-stream) says (WH-30, WH-35, WH-36).
  It stays closed once that read refuses the story or the session, and once the participant leaves the page. (for SPW-P4, SPW-P10)

### The journal

Constrained by [the journal](../../../docs/product/experience/journal-and-return.md#the-journal) and [history](../../../docs/product/story/continuity-and-history.md#history).

- **SPW-28** The journal lists the published passages newest first and loads older ones only when asked. (for SPW-P7)
- **SPW-29** Each listed passage opens on its own page as it was published: its exact original text, and the options it offered.
  There and in the list, those options and the risk of each stand as text that cannot be pressed. (for SPW-P7)
- **SPW-39** A past passage is shown in the look it was published with, never with the story's current styling or state, and names the Storyteller that wrote it. (not built) (for SPW-P7)
- **SPW-67** The first words of a passage in the journal are called a preview. (not built)
  Without it, they read like the whole passage, because they are cut without a sign. (for SPW-P7)
- **SPW-30** The journal and a past passage lead to the current passage in one step, and a past passage leads back to its own entry in the journal. (for SPW-P7)
- **SPW-66** Whoever comes back to the journal finds it where they left it, also from the current passage and after reading for long. (not built) (for SPW-P7)
- **SPW-31** A journal that was read and is empty says that there are no passages yet. (for SPW-P3)

### Around the passage

- **SPW-4** The journal and the story archive are reachable from the screen without competing with the current passage; the archive link appears only where the archive answers.
  Without the last, the link would lead to a page that does not exist. (for SPW-P12)

### Illustrations

Constrained by [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations) and [SP-213](../../domain/story-play/REQUIREMENTS.md#illustrations).

- **SPW-45** Where the passage carries no illustration, nothing appears, and an image that cannot be loaded is hidden without a message. (for SPW-P8)
- **SPW-46** A shown illustration has the alternative text "Illustration of passage N". (for SPW-P9)
- **SPW-83** The image is read from the API under the session of the page, never from a public address. (for SPW-P10)
- **SPW-84** The image takes the size that the story reports from the start, and is loaded only when it comes near the visible part of the page.
  Without it, the page would jump when the image arrives, and a reader would load what they never look at. (for SPW-P8)
- **SPW-47** Where the view offers an illustration (none or failed), any published passage, the current one or a past one on its page, shows a control to ask for it.
  Pending reads "Illustration pending", without the control, and failed "Illustration unavailable", with the control to ask again; neither is announced as a story event. (for SPW-P8)
- **SPW-74** Asking sends the maximum that the view reports, once, also for a double press, and never again by itself.
  The control can be pressed again only after the story and that passage have been read again. (for SPW-P2, SPW-P8)
- **SPW-75** Only a refusal that proves that nothing was started (SPW-13) says so of an illustration, as for a choice.
  After any other failure (a lost connection, a timeout, a server error) it is not yet known whether the request arrived, and the screen says so.
  Asking again cannot illustrate the passage twice ([SP-209](../../domain/story-play/REQUIREMENTS.md#illustrations)). (for SPW-P3, SPW-P8)
- **SPW-48** While an illustration is pending and no passage is being written, the story, or the past passage whose page is open, is read again at growing intervals until the illustration is shown or has failed; any change starts with the shortest again.
  While the stream of changes is open, the story is read at most once in 10 seconds. (for SPW-P4, SPW-P8)
- **SPW-76** While the person has art turned off, no illustration is shown ([design system](../design-system/REQUIREMENTS.md), DS-12). (not built) (for SPW-P8)

### Accessibility

Constrained by [reading and choosing, accessibility](../../../docs/product/experience/reading-and-choosing.md#accessibility) and [accessibility](../../../docs/product/policies/accessibility.md#required-behavior).

- **SPW-33** At 320 CSS pixels wide, with enlarged text, by keyboard and with reduced motion, every paragraph and every current option is reachable and none is clipped. (for SPW-P9)
- **SPW-51** Text a participant or the Storyteller wrote (a title, a passage, an option and its risk) is laid out in the direction of its own script. (for SPW-P9)
- **SPW-81** That text also names the language it is written in. (not built)
  Without it, a screen reader reads a story aloud with the sounds of another language. (for SPW-P9)
- **SPW-77** A control that was pressed keeps the keyboard focus while its request is carried out, and a chosen option also while the next passage is written.
  When the button for older passages goes, the focus goes to the list. (for SPW-P9)
- **SPW-78** When a control that has the keyboard focus goes away, because its request was accepted or the next passage came, the focus goes to what took its place, without scrolling. (not built)
  Without it, a keyboard user starts again at the top of the page. (for SPW-P9)
- **SPW-86** A screen reader reads an option's risk, and the words of SPW-60 at the chosen option, with its button.
  Without it, a person who does not see the page may choose without hearing the risk. (for SPW-P9)
- **SPW-52** Each of the three pages has exactly one main region and one level-one heading in every state: while it is read, refused, failed and shown. (for SPW-P9)
- **SPW-34** Received, pending and settled are announced distinctly and politely, and an acknowledged choice is never announced as a completed outcome. (for SPW-P9, SPW-P3)
- **SPW-79** A refusal, a read that failed and one that could not be refreshed are announced as alerts, a journal or a past passage that is not available included. (for SPW-P9)
- **SPW-80** When writing fails, or the connection is lost, while the page is open, a screen reader is told, once for each failure and each loss.
  A failure that stood there when the page was opened is not announced.
  Without it, a person who does not see the page waits for a passage that will not come. (for SPW-P9)
- **SPW-38** Controls are the design system's primitives in their own variants, without local restyling. (inspection)
  Without it, they could miss the keyboard operation and the visible focus that the [design system](../design-system/REQUIREMENTS.md) provides. (for SPW-P9)

### First render

- **SPW-35** The story view is read on the server and rendered with the page, so the screen shows it without reading it again before the change stream opens (SPW-26).
  A read that failed there is left out, and the screen then reads the story in the browser. (for SPW-P11)

### Public surface

- **SPW-42** `@offscreen/story-play-web` exports at runtime exactly `JournalScreen`, `NowScreen` and `PublicationScreen`, and `@offscreen/story-play-web/server` exactly `loadStoryView`.
  Without it, a page could show a passage or offer a choice past the rules of the screens, for example to a person who was refused the story. (for SPW-P11)

## Services

None: a web package is made of screens, components, hooks and plain modules, and has no service class.

## Files

Story Play Web is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder        | Holds                                                                       | May import from               |
| ------------- | --------------------------------------------------------------------------- | ----------------------------- |
| `screens/`    | What a story page mounts                                                    | `components/`, `hooks/`, `./` |
| `components/` | The parts of those screens                                                  | `hooks/`, `./`                |
| `hooks/`      | The commands, the change stream and the rereads, each one stateful behavior | `./`                          |
| `server/`     | The server-only read for a story page's first render                        | `./`                          |
| `./`          | The public entry, the reads and requests, and the plain modules             | `screens/`                    |

| File                                      | Its job                                                                                                                                                                                                                                    | Must not hold                                                                                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `index.ts`                                | The root entry: exports exactly the three screens and their props types (SPW-42).                                                                                                                                                          | Anything but exports                                                                                                                                   |
| `address.ts`                              | What a page's address says and names: the number of a past passage, and the place of a passage in the journal (SPW-30, SPW-64, SPW-66).                                                                                                    | Reading the passage (`queries.ts`)                                                                                                                     |
| `queries.ts`                              | The query options and their keys, what a refused story does to the cache, the commands, and the request and image address of an illustration (SPW-24, SPW-28, SPW-29, SPW-40, SPW-62, SPW-74, SPW-82, SPW-83).                             | What a refusal means (`refusals.ts`), the retry of a failed read ([AW-20](../authn/REQUIREMENTS.md)) or the wait before the next one (`poll-delay.ts`) |
| `wire.ts`                                 | The schemas that Story Play does not export: the acknowledgement and the change notice (SPW-26, SPW-58).                                                                                                                                   | The shape of a story or a passage, which Story Play exports                                                                                            |
| `command-record.ts`                       | The tab's record of a sent command: its schema, key and storage, telling every screen of the tab, forgetting other sessions' records, and what it means for the controls (SPW-6, SPW-9 to SPW-11, SPW-95).                                 | When a record is saved or cleared (`hooks/`)                                                                                                           |
| `command-resolution.ts`                   | Whether a story view settles what the record asked for, and where the story stands, by which a refusal is still about it (SPW-16, SPW-58).                                                                                                 | Reading the story or clearing the record (`hooks/`)                                                                                                    |
| `refusals.ts`                             | Which failures prove that nothing was started, which notice each gives, and which refuses the story (SPW-7, SPW-13, SPW-16, SPW-20, SPW-23, SPW-24, SPW-49, SPW-59).                                                                       | The wording of a notice (`story-text.ts`)                                                                                                              |
| `story-text.ts`                           | The wording of a step, a notice, a lost connection, a failed illustration request and what is announced politely (SPW-7, SPW-14, SPW-15, SPW-17, SPW-20, SPW-25, SPW-34, SPW-49, SPW-61, SPW-75, SPW-80, SPW-85).                          | Which notice a refusal gives (`refusals.ts`)                                                                                                           |
| `poll-delay.ts`                           | How long until unsettled work is read again, for a story and for a past passage, and when not at all (SPW-48, SPW-65).                                                                                                                     | Starting a read (`hooks/use-progress-fallback.ts`, `queries.ts`)                                                                                       |
| `hooks/use-command.ts`                    | The participant's command as a screen uses it: composes record, send and check, guards against a double press, drops a notice that is no longer true (SPW-6, SPW-8, SPW-12, SPW-16, SPW-59).                                               | The send (`hooks/use-send-command.ts`), the check (`hooks/use-check-command.ts`) or following the record (`hooks/use-command-record.ts`)               |
| `hooks/use-command-record.ts`             | Follows the tab's record of this story's command, clears it once the view settles it, and forgets those of other sessions (SPW-10, SPW-11, SPW-58).                                                                                        | How the record is kept (`command-record.ts`) or what settles it (`command-resolution.ts`)                                                              |
| `hooks/use-send-command.ts`               | Sends one command, or the recorded one again: the guards, the record, the request, and the one read after an unknown outcome (SPW-8, SPW-9, SPW-12, SPW-13, SPW-24, SPW-58, SPW-59).                                                       | How the record is kept (`command-record.ts`) or what a refusal means (`refusals.ts`)                                                                   |
| `hooks/use-check-command.ts`              | The participant's check of an unconfirmed command: one new story read, never a resend (SPW-12).                                                                                                                                            | Sending a command (`hooks/use-send-command.ts`)                                                                                                        |
| `hooks/use-illustration-request.ts`       | Asks for one passage's illustration: one request in flight, then the story and its passages read again (SPW-74).                                                                                                                           | The request itself (`queries.ts`) or the words of its refusal (`story-text.ts`)                                                                        |
| `hooks/use-new-passage.ts`                | Which passage the screen opened on, and whether a newer one is offered to a reader elsewhere on the page (SPW-27, SPW-34).                                                                                                                 | The notice's button or the focus it moves (`components/current-story.tsx`)                                                                             |
| `hooks/use-focus-handover.ts`             | Gives the focus of a control that is withdrawn to another element, without scrolling (SPW-27).                                                                                                                                             | When the control is shown (`components/current-story.tsx`)                                                                                             |
| `hooks/use-story-events.ts`               | The one change stream of a viewed story, and whether it is live or the browser is offline (SPW-22, SPW-26, SPW-50).                                                                                                                        | Reading the story itself (`queries.ts`) or polling (`hooks/use-progress-fallback.ts`)                                                                  |
| `hooks/use-progress-fallback.ts`          | Reads the story again while its work is unsettled: often without a stream, seldom with one (SPW-26, SPW-48, SPW-65).                                                                                                                       | How long to wait (`poll-delay.ts`)                                                                                                                     |
| `screens/now-screen.tsx`                  | The current passage's page: reads the story, decides which state to show, and puts the announcements in its live regions (SPW-24, SPW-34, SPW-35, SPW-52, SPW-62, SPW-63, SPW-80).                                                         | Sending a command (`hooks/use-command.ts`) or the story's own markup (`components/current-story.tsx`)                                                  |
| `screens/journal-screen.tsx`              | The journal page: reads the pages of passages and whether the story is refused, and shows each state of that read (SPW-24, SPW-28, SPW-30, SPW-31, SPW-52, SPW-63, SPW-66, SPW-77, SPW-79, SPW-82).                                        | The markup of an entry (`components/journal-entry.tsx`)                                                                                                |
| `screens/publication-screen.tsx`          | One past passage's page: reads the passage its address names, and shows each state of that read with the way back (SPW-24, SPW-29, SPW-30, SPW-39, SPW-48, SPW-52, SPW-63, SPW-64, SPW-79, SPW-82).                                        | The markup of a passage (`components/passage.tsx`)                                                                                                     |
| `components/story-nav.tsx`                | The row of links between a story's pages (SPW-4, SPW-30).                                                                                                                                                                                  | Which links a page offers (`screens/`, `components/current-story.tsx`)                                                                                 |
| `components/archive-link.tsx`             | The link to the story's archive, shown only where the archive answers (SPW-4).                                                                                                                                                             | Any other link of the page (`components/current-story.tsx`)                                                                                            |
| `components/current-story.tsx`            | The story as it stands, in an order in which nothing that arrives moves the passage or its options save the words at an option, the offer of a newer passage, and where a notice stands (SPW-4, SPW-16, SPW-27, SPW-54, SPW-78).           | Reading the story (`screens/now-screen.tsx`) or sending a command (`hooks/use-command.ts`)                                                             |
| `components/passage.tsx`                  | A passage's heading and exact text in its paragraphs, or that it is erased or unreadable (SPW-1, SPW-51, SPW-53, SPW-81).                                                                                                                  | Options of any kind (`components/choice-list.tsx`, `components/inert-options.tsx`)                                                                     |
| `components/choice-list.tsx`              | The current passage's options, choosable only where the view offers a step (SPW-2, SPW-5, SPW-6, SPW-37, SPW-16, SPW-51, SPW-55, SPW-60, SPW-77, SPW-86).                                                                                  | Whether a command is already out (`hooks/use-command.ts`)                                                                                              |
| `components/inert-options.tsx`            | The options a published passage offered, with their risk, as text, in the journal and on its page (SPW-29).                                                                                                                                | Anything that can be chosen (`components/choice-list.tsx`)                                                                                             |
| `components/setup-panel.tsx` (not built)  | The setup and its commands: its state, the way to its documents, the open decision (SPW-87, SPW-88, SPW-91 to SPW-94, SPW-96 to SPW-98).                                                                                                   | The Story Prompt's field                                                                                                                               |
| `components/story-prompt.tsx` (not built) | The Story Prompt with its field and what becomes of a change (SPW-89, SPW-90, SPW-98, SPW-99).                                                                                                                                             | Sending a command                                                                                                                                      |
| `components/story-progress.tsx`           | The connection's state and the participant's own request: sending, unconfirmed with its check and its sending again, a notice that no option shows, an unreadable record (SPW-10, SPW-12, SPW-16, SPW-22, SPW-59, SPW-61, SPW-65, SPW-79). | The step being written (`components/continuation-panel.tsx`)                                                                                           |
| `components/continuation-panel.tsx`       | The step from the current passage, or the opening, and its retry (SPW-17, SPW-18, SPW-25, SPW-44, SPW-77).                                                                                                                                 | The step's words (`story-text.ts`)                                                                                                                     |
| `components/illustration.tsx`             | A passage's illustration or its state, and the control that asks for it (SPW-45 to SPW-47, SPW-75, SPW-76, SPW-84).                                                                                                                        | The request (`hooks/use-illustration-request.ts`)                                                                                                      |
| `components/journal-entry.tsx`            | One passage in the journal: its heading, preview, options and the link to it (SPW-29, SPW-30, SPW-67).                                                                                                                                     | Anything that can be chosen (`components/choice-list.tsx`)                                                                                             |
| `server/load-story-view.ts`               | `loadStoryView`: the server-only read of the story view, as cache state for the first render (SPW-35, SPW-40).                                                                                                                             | Telling a refusal from an outage (`queries.ts`)                                                                                                        |
| `server/index.ts`                         | The `server` entry: exports exactly `loadStoryView` (SPW-42).                                                                                                                                                                              | Anything but exports                                                                                                                                   |

## Owned data

| Data                                                                                            | Kept until                                                                         | Erased by                                 | Statements              |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------- | ----------------------- |
| The record of a choice or a retry whose outcome is not known, in the storage of the browser tab | It is settled, a story is opened there under another sign-in, or the tab is closed | This package, or the browser with the tab | SPW-9 to SPW-11, SPW-58 |

## Invariants

- **SPW-36** Reading, opening the journal or a past passage, and moving around never send a command or spend anything. (inspection) (for SPW-P6)
- **SPW-37** Only an option of the current passage can be chosen, and only while the story view offers a next step. (for SPW-P1, SPW-P7)
- **SPW-85** The screen never shows an outcome that the story has not published ([no false success](../../../docs/product/experience/reading-and-choosing.md#invariants)). (for SPW-P3)

## Bounds

| Policy value                                                                        | Value                                                                                     | Serves         |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------- |
| `DELAYS_MS` in [`poll-delay.ts`](src/poll-delay.ts)                                 | 2 s; after failed reads in a row 5 s, then 10 s                                           | SPW-65         |
| `PENDING_DELAYS_MS` in [`poll-delay.ts`](src/poll-delay.ts)                         | 2, 5, 10 and then 30 s                                                                    | SPW-48         |
| `LIVE_DELAY_MS` in [`use-progress-fallback.ts`](src/hooks/use-progress-fallback.ts) | 10 s, and up to a tenth more at random, so that not all readers ask at once: 11 s at most | SPW-26, SPW-48 |

Every other read follows the [session scope's policy](../authn/REQUIREMENTS.md) (AW-20), with one exception: whether the archive answers is asked once for each passage.

## Best effort

- A hint on a live stream may be lost without a sign; the next read makes up for it (SPW-26).
- An image that cannot be loaded, and a link to an archive that does not answer, stay away without a word (SPW-4, SPW-45).

## Concerns

| Concern                   | Answer                                                                                                                              |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | SPW-24, SPW-50, SPW-62: the API decides who may read or continue a story ([SP-33, SP-99](../../domain/story-play/REQUIREMENTS.md)). |
| Untrusted input           | SPW-1 for what a model wrote, SPW-10 for the stored record, SPW-64 for the address                                                  |
| Secrets and personal data | SPW-11, SPW-24, SPW-62, SPW-83; the record holds no text of the story.                                                              |
| Concurrent calls          | SPW-8, SPW-40, SPW-74; when two tabs choose, the API admits one ([SP-21](../../domain/story-play/REQUIREMENTS.md)).                 |
| Repetition and retry      | SPW-8, SPW-59, SPW-74, SPW-75                                                                                                       |
| A dependency fails        | SPW-12, SPW-35, SPW-50, SPW-63, SPW-65, SPW-75                                                                                      |
| Atomicity                 | SPW-9: the record is written before the request is sent.                                                                            |
| Retention and erasure     | SPW-11, SPW-24, SPW-53, SPW-58                                                                                                      |
| Telemetry                 | None: the package records nothing; errors in the browser are reported by [Web](../../../apps/web/REQUIREMENTS.md) (WEB-51).         |
| Paid or external calls    | SPW-8, SPW-36, SPW-74; only the product's own API is called.                                                                        |

## Not required

- Free text that a participant sends into the story ([choosing](../../../docs/product/experience/reading-and-choosing.md#choosing)).
- A chat log, a command console or one fixed layout ([reading and choosing, not required](../../../docs/product/experience/reading-and-choosing.md#not-required)).
- Who a story's participants are, and choosing together: [participation](../../../docs/product/story/participation.md) does not say yet how several share one story.
- That a choice, a retry or an illustration takes effect once although it arrives twice: [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-22, SP-41, SP-209).
- The header around the screens, and the title of the browser tab: [Web](../../../apps/web/REQUIREMENTS.md).
- The story's own name: [Stories](../../domain/stories/REQUIREMENTS.md#defects-to-fix).

## Open questions

### Defects to fix

Here a page above this set says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** when a person was refused a story and may read it again, its journal and its past passages stay "not available" in that tab until the story's own page is opened or the page is loaded anew, although the server already answers them. Only a read of the story itself ends the refusal. Target: a successful read of the journal or of a passage ends it too. Decides: the tech lead, how. Waits: SPW-P10, SPW-82.
- **Defect:** the keyboard focus is lost with the chosen option when the next passage comes, with the retry and "Send it again" when they are accepted, and with the control for an illustration. "Try again" of a failed read does the same, which is the [design system's](../design-system/REQUIREMENTS.md#defects-to-fix) defect (DS-64). Decides: the tech lead, how. Waits: SPW-P9, SPW-78.
- **Defect:** the journal keeps its place only on the way back from a past passage, and only while the browser still holds the list, which is five minutes. Its link on the story's own page always leads to the top. The [product](../../../docs/product/experience/journal-and-return.md#the-journal) wants the place kept between the two. Decides: the tech lead, how. Waits: SPW-P7, SPW-66.
- **Defect:** the journal shows the first 160 characters of a passage without saying that they are a [preview](../../../docs/product/experience/journal-and-return.md#the-journal), and Story Play cuts them without a sign, also inside a word. Decides: the tech lead, how. Waits: SPW-P7, SPW-67.
- **Defect:** an illustration would still be shown with [art turned off](../../../docs/product/experience/settings.md#personal-settings), because it is not marked as the design system asks. Nobody can turn art off yet. Decides: the tech lead, together with the display settings ([AN-54](../../platform/authn/REQUIREMENTS.md#for-the-tech-lead-to-find-out)). Waits: SPW-P8, SPW-76.
- **Defect:** a past passage has no way to the passage before or after it, so reading back goes through the journal each time. Decides: the tech lead, how. Waits: SPW-30 ([#373](https://github.com/DenisSkulovic/offscreen-rpg/issues/373)).
- **Defect:** the journal can lack the newest passage for half a minute, because what was read before counts as current that long. Decides: the tech lead, how. Waits: SPW-28 ([#373](https://github.com/DenisSkulovic/offscreen-rpg/issues/373)).
- **Defect:** a past passage has no way to the archive as it was at that passage, so a reader finds the passage again by hand in the archive. Decides: the tech lead, how. Waits: SPW-30 ([#377](https://github.com/DenisSkulovic/offscreen-rpg/issues/377)).

### Questions for the owner

- **Needs clarification:** should a past passage show which option was chosen from it? The options stand there, and in the journal, without a sign of the one that was taken, and no product page says anything of it. Story Play already returns it (SP-95). Recommended: yes, because whoever reads back wants to know what they did; the [journal's page](../../../docs/product/experience/journal-and-return.md#the-journal) then says so. Decides: the owner, because it is something that a person sees. Waits: SPW-29.

When writing counts as [taking longer than expected](../../../docs/product/policies/responsiveness.md#required-behavior) is already asked there for the whole product; SPW-18 waits for it.

### For the tech lead to find out

- **Not built yet:** [reading on and an ending](../../../docs/product/story/options-and-choices.md#continuing-a-story), which [Story Play](../../domain/story-play/REQUIREMENTS.md#not-required) holds for a later increment and does not report. Decides: the tech lead, when, with Story Play first. Waits: SPW-55, SPW-56.
- **Not built yet:** features that the product describes and Story Play holds in the same way: a [recap](../../../docs/product/experience/journal-and-return.md#returning-after-a-break) after a break, an [overview and a search](../../../docs/product/experience/journal-and-return.md#reading-a-long-story) of the journal, [forks](../../../docs/product/experience/journal-and-return.md#forks), [story details](../../../docs/product/experience/story-context.md#required-behavior), the [adjustments of a story](../../../docs/product/experience/settings.md#a-storys-adjustments) and the [record of checks](../../../docs/product/story/mechanics.md#what-participants-see). Each gets its statements here when Story Play first offers it. Decides: the tech lead, when. Waits: SPW-P7, SPW-P12.
- **Not built yet:** a look for a story and its scenes, now and in the past. No story carries one, and nothing names the Storyteller of a past passage to the reader, only its number. The product judges the look in five atmospheres. Decides: the tech lead, with the [design system](../design-system/REQUIREMENTS.md#for-the-tech-lead-to-find-out). Waits: SPW-39, SPW-57.
- **Not built yet:** the language of a story, which the API does not name. [WCAG 2.2](https://www.w3.org/TR/WCAG22/#language-of-parts) asks for it at Level AA, the level of the [product](../../../docs/product/policies/accessibility.md#required-behavior). Recommended: the Storyteller names it with each passage. Decides: the tech lead, with Story Play. Waits: SPW-P9, SPW-81.
- **Needs a sentence on the product page:** a pause can stop a step that is already being written. The screen then says that writing failed because it was paused, and that what the attempt used counts, since [failed attempts count](../../../docs/product/policies/charges-and-spending.md#invariants). The [states](../../../docs/product/experience/reading-and-choosing.md#states) say that paused writing says nothing about money. Decided: the screen stays. The row "Writing paused" needs: "A step that a pause stops while it is being written is shown as failed, and what it used counts." Decides: the tech lead, when. Waits: SPW-17, SPW-49.
