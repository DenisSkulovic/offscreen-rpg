# packages/web/story-play requirements

- **ID prefix:** `SPW`
- **Kind:** web package
- **Owns:** the screens inside a story: the current passage and its options, choosing and every state of continuing, what is shown while the Storyteller works, the journal and a single past passage, illustrations, and the browser's record that keeps a choice from being sent twice.
- **Does not own:** what holds when a story continues, whether a step is accepted and what became of it ([Story Play](../../domain/story-play/REQUIREMENTS.md)), what a step costs ([Usage](../../commerce/usage/REQUIREMENTS.md)), the session a page belongs to and the policy of reads and commands ([authn-web](../authn/REQUIREMENTS.md)), the transport ([web-http](../http/REQUIREMENTS.md)), the story archive ([library-web](../library/REQUIREMENTS.md)), beginning a story ([stories-web](../stories/REQUIREMENTS.md)), the visual language ([design system](../design-system/REQUIREMENTS.md)).

## Purpose

Let a participant read their story and steer it, with every state of continuing shown honestly and no choice ever sent twice by itself ([reading and choosing](../../../docs/product/experience/reading-and-choosing.md#purpose), [journal and return](../../../docs/product/experience/journal-and-return.md#purpose)).
Consumers: `@offscreen/web` (the story, journal and past-passage pages, and its development story host).

## Promises

- **SPW-P1** **The story is there to read.** A person reads the current passage whole and as it was written, with everything that can be chosen from it now; a text that was erased is called that. When the next passage is published, it takes the place of the old one at once, together with its options. The page does not scroll by itself, and a person who was reading further down gets a notice that leads to it. The reason for a refused choice stands at the option pressed, and everything else that arrives stands below. Reading on where nothing is offered is not built yet.
  For: [the current passage](../../../docs/product/experience/reading-and-choosing.md#the-current-passage), [a new passage](../../../docs/product/experience/reading-and-choosing.md#a-new-passage), [presentation](../../../docs/product/experience/reading-and-choosing.md#presentation), [continuing a story](../../../docs/product/story/options-and-choices.md#continuing-a-story).
- **SPW-P2** **Nothing is sent twice by itself.** However often a person clicks, reloads or loses the connection, one choice goes out once, and so does another try. While nobody knows whether it arrived, the page of that story in that browser tab sends no other. The participant can send that same one again, which cannot start it twice.
  For: [states](../../../docs/product/experience/reading-and-choosing.md#states), [never charged twice](../../../docs/product/policies/charges-and-spending.md#invariants), [unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-22, SP-41).
- **SPW-P3** **What became of a choice is told truly.** Received, refused, failed, paused, no allowance left, out of date, offline and not yet known each have words of their own, and nothing counts as done before the story has published it. That writing takes unusually long is not told yet.
  For: [states](../../../docs/product/experience/reading-and-choosing.md#states), [no false success](../../../docs/product/experience/reading-and-choosing.md#invariants), [unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior).
- **SPW-P4** **A wait shows what is really going on.** While the next passage is written, the last one stays readable and the screen says what the Storyteller is doing. The new passage comes without a reload, also when live changes fail, then about 10 seconds late at most. For that the screen asks the server no more often than it needs to.
  For: [while the Storyteller works](../../../docs/product/experience/reading-and-choosing.md#while-the-storyteller-works), [responsiveness](../../../docs/product/policies/responsiveness.md#required-behavior), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants).
- **SPW-P5** **No prices in a story.** Choosing is all the agreement that is needed, and no screen here shows an amount. When the allowance, the budget that a person has for all their stories, is used up, the screen says so (SPW-135). It also says so when too much is running at once (SPW-133, SPW-134).
  For: [who pays and how much](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-31).
- **SPW-P6** **Reading is not steering.** Opening a story, its journal or a past passage and moving around never continues the story, writes anything or spends anything.
  For: [reading is not steering](../../../docs/product/experience/reading-and-choosing.md#invariants), [reading history changes nothing](../../../docs/product/experience/journal-and-return.md#invariants).
- **SPW-P7** **The past stays as it was.** The journal leads to every passage in its exact text, with the options it offered, and none of them can be chosen again. Somebody who only scrolled the journal, without opening a passage, finds its top again, which is a defect. The name of the Storyteller who wrote a passage, a summary for whoever returns, an overview, a search, and beginning a story of its own from an earlier passage are not built yet.
  For: [the journal](../../../docs/product/experience/journal-and-return.md#the-journal), [returning after a break](../../../docs/product/experience/journal-and-return.md#returning-after-a-break), [history](../../../docs/product/story/continuity-and-history.md#history).
- **SPW-P8** **An illustration is an extra.** Where the Storyteller offers pictures for places in a passage, whoever may choose in the story can ask for each by itself, and it is drawn there. A picture never stands in the way of reading or choosing, whether it is late, fails or never comes. Whoever has turned pictures off sees none, though the setting that turns them off is not built yet.
  For: [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations), [presentation](../../../docs/product/experience/reading-and-choosing.md#presentation), [the no-art mode](../../../docs/product/experience/settings.md#personal-settings).
- **SPW-P9** **Everybody can use it.** The story works by keyboard, with a screen reader, in a narrow window and with enlarged text, and shows words in any script correctly. Three things are still missing: the keyboard loses its place when a pressed control goes away, a screen reader hears nothing new from one past passage to the next, and a text does not say which language it is in.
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

| Name | Kind | Statements |
| --- | --- | --- |
| `NowScreen`, the current passage | screen | [The current passage](#the-current-passage) to [while the Storyteller works](#while-the-storyteller-works), SPW-117 to SPW-126, SPW-129, SPW-138 to SPW-148 |
| `JournalScreen`, the published passages | screen | SPW-28, SPW-30, SPW-31, SPW-66, SPW-67, SPW-82, SPW-113, SPW-127, SPW-132, SPW-137 |
| `PublicationScreen`, one past passage | screen | SPW-29, SPW-30, SPW-39, SPW-48, SPW-53, SPW-64, SPW-82, SPW-103, SPW-113, SPW-117 to SPW-126, SPW-129, SPW-132, SPW-136 |
| `./server`: `loadStoryView`, the story as first read for its own page | function | SPW-35 |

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
- **SPW-54** Whatever else arrives (progress, a notice, a lost connection) stands below the passage and its options, and never replaces, moves or covers either.
  An offered picture stays in its line or frame (SPW-117 to SPW-119).
  A person's own press may move what is below (SPW-16, SPW-60, SPW-118). (for SPW-P1, SPW-P8)
- **SPW-44** Once the story has begun, and before passage 1 exists, the screen shows the opening step as the [story view](../../domain/story-play/REQUIREMENTS.md#reading-a-story) reports it: being written, with the Storyteller's activity, or failed, with its retry.
  Without it, a story whose opening failed would be an empty page. (for SPW-P3, SPW-P4)

### The look of the page

Constrained by [presentation](../../../docs/product/experience/reading-and-choosing.md#presentation) and [no-art](../../../docs/product/experience/settings.md#personal-settings).
What a look and a style are is [Story Play's](../../domain/story-play/REQUIREMENTS.md#the-look-of-a-passage) (SP-385, SP-386).
The **surroundings** are what the page of a story shows around and behind its content.

- **SPW-57** The surroundings of the story's page have the look of the current passage, from the moment that SPW-106 says; while that is neutral, and before the first passage, there are none. (for SPW-P1)
- **SPW-104** Each value of a scene does in the surroundings what the table of Story Play says of it, so that two scenes that differ in one value look different.
  Without it, the Storyteller would choose something that nobody sees. (for SPW-P1)
- **SPW-105** The passage, its options, every message and every control of the page stand on an opaque surface in the design system's colors, and nothing of a scene reaches them ([DS-15](../design-system/REQUIREMENTS.md#atmosphere)).
  Without it, a scene could make the text unreadable. (for SPW-P1, SPW-P9)
- **SPW-106** The look of a new passage comes once the passage's heading is in view: at once with the passage, or, where **Read new passage** stands (SPW-27), when the reader has come to it.
  Without it, the light would change around somebody who has not come to the new passage yet. (for SPW-P1)
- **SPW-107** While the next passage is written, and after its writing failed, the last look stays.
  Without it, the page would turn grey at each choice. (for SPW-P4)
- **SPW-108** From one look to the next the surroundings fade in 400 ms; nothing else of the page fades or moves with them, and nothing in them moves otherwise. (for SPW-P1)
- **SPW-109** Where less motion is asked for, the next look is there at once, without a fade ([DS-11](../design-system/REQUIREMENTS.md#a-persons-settings)). (for SPW-P9)
- **SPW-110** In forced-colors mode, and while the person has art turned off, there are no surroundings, and every word and control of the page is still there. (for SPW-P9)
- **SPW-111** With the extremes of every value of a scene, SPW-33 and SPW-51 hold unchanged, also in high contrast. (for SPW-P9)
- **SPW-116** The surroundings are hidden from assistive technology and take neither the focus nor a press.
  Without it, a decoration could cover a control or be read aloud. (for SPW-P9)
- **SPW-112** An option of the current passage is a button with the tone, the glow and the sign of its style, as the [design system](../design-system/REQUIREMENTS.md#tones) draws them. (for SPW-P1)
- **SPW-113** An option of a past passage has them too, on its page and in the journal, as text that cannot be pressed. (for SPW-P7)
- **SPW-114** An option without a style, or with one that the page does not know, is plain; a scene that the page does not know is neutral.
  Without it, a page left open during an update could not show the story. (for SPW-P1)
- **SPW-115** The order of the options, their words and risk, whether they can be pressed, what a screen reader says of them and what a press sends are the same with and without a style. (for SPW-P1, SPW-P9)

### Choosing

Constrained by [choosing](../../../docs/product/experience/reading-and-choosing.md#choosing) and [charges and spending](../../../docs/product/policies/charges-and-spending.md#invariants).

- **SPW-5** Choosing sends, at one press and without a further question, the choice where the story view says that one can be made ([SP-91](../../domain/story-play/REQUIREMENTS.md#reading-a-story)), and a retry the failed attempt. (for SPW-P5)
- **SPW-14** The screen shows no amount of money anywhere, and never states a limit that the server did not send. (for SPW-P5)
- **SPW-6** Choosing shows at once that the request is on its way, and every option stops looking choosable while it is sent and while the next passage is written. (for SPW-P2, SPW-P3)
- **SPW-8** A choice or a retry is sent once, identified by the story and the passage and option, or the failed attempt, that it names.
  A double press, a reload or a second screen of the tab never sends it again, and it is never paused for a reconnect, queued, retried or replayed by itself (SPW-59). (for SPW-P2)
- **SPW-9** Before a choice or a retry is sent, a record of it is written to the tab's storage; if the record cannot be written, nothing is sent and the participant is told. (for SPW-P2)
- **SPW-10** The record is checked against a schema when read.
  If it cannot be read, it is kept, and no choice, retry or illustration can be started from this story's page in this tab.
  The participant is told, with the way out: to allow site storage, or to open the story in a new tab. (for SPW-P2)
- **SPW-11** The record holds only the kind of command, the story, the passage and the option (for a retry, the failed attempt; before the story begins, what SPW-95 names).
  It belongs to the session that wrote it; the records of other sessions are removed from the tab. (for SPW-P2, SPW-P10)
- **SPW-12** After a lost or unacknowledged answer, the story is read again, and until a read settles it the screen says that the outcome is not known yet, never success or failure.
  The participant can check again, which only reads. (for SPW-P2, SPW-P3)
- **SPW-58** The record is cleared only by an acknowledgement, by a refusal that proves that nothing was started (SPW-13), or by a view, read by the browser itself, that shows the story gone on from that passage or the failed attempt tried again.
  The view that the page was rendered with may be older than the choice. (for SPW-P2)
- **SPW-13** A refusal whose code proves that nothing was started, as [Story Play](../../domain/story-play/REQUIREMENTS.md#admitting-a-step) publishes them (SP-39), clears the record and shows its reason.
  Any other failure keeps the record and reads the story once; when the session was refused, the record stays and nothing is read. (for SPW-P2, SPW-P3)
- **SPW-59** While the outcome of a choice or a retry is not known, the participant can send it again, unchanged.
  The screen says that this cannot start it twice ([SP-22, SP-41](../../domain/story-play/REQUIREMENTS.md#continuing-a-story)); a `not_found` to it keeps the record.
  Without it, one that never arrived blocks the story's page, because no read settles it. (for SPW-P2)

### Before the story begins

Constrained by [the setup is ready](../../../docs/product/experience/story-creation.md#the-setup-is-ready). The states and commands are those of [Story Play](../../domain/story-play/REQUIREMENTS.md#the-setup).

- **SPW-87** Until the story begins, its page shows its setup: being written, with the Storyteller's activity, failed, with the reason and its retry, or ready.
  Of a ready one it says that nothing goes on by itself. (for SPW-P3, SPW-P4)
- **SPW-88** Of a ready setup the page leads to its documents in the archive, and offers **Write the first passage** as its main action.
  Reading them is offered, never demanded. (for SPW-P6, SPW-P12)
- **SPW-97** The page offers the commands that the story view offers, and no other ([SP-373](../../domain/story-play/REQUIREMENTS.md#the-setup)); whoever may read but not play sees the state and the documents.
  Without it, a person would press what the server refuses. (for SPW-P3)
- **SPW-91** Wherever another setup is possible, the page offers **Write a new setup**, and beside it stands that it uses the allowance and takes the place of a present one.
  Where a failed setup can no longer be retried because the Story Prompt has changed, the page says so. (for SPW-P3, SPW-P5)
- **SPW-92** While a decision is open, the page says that the Story Prompt has changed since the setup was written, and offers **Keep this setup**, **Write a new setup** and **Undo my change**, which saves the earlier text again. (for SPW-P3)
- **SPW-93** A command of this section that has to wait cannot be pressed, stays reachable by keyboard, and names its reason beside it and to a screen reader: an open decision, a setup being written, a change being sent, a Story Prompt that is not read up to date, or a change that is not saved. (for SPW-P3, SPW-P9)
- **SPW-94** While another setup is being written, or after it failed, the page says so and that the present one stays, whose documents can still be read. (for SPW-P3, SPW-P4)
- **SPW-89** Whoever may play sees the Story Prompt in full and can change it, within the bounds of a start and with the same words for a blank or a too long one.
  It is sent only when they save it, and the page says that saving starts nothing. (for SPW-P3, SPW-P6)
- **SPW-98** While the field differs from the saved Story Prompt, every other command of this section waits, and the page offers to save the change or to discard it.
  Without it, the story could begin, for good, from a text that its participant has just replaced. (for SPW-P3, SPW-P6)
- **SPW-90** A changed text that is not saved stays in its field through every new read, refusal and failure, and leaving the page, reloading included, asks first.
  It is kept in memory only, never in the browser's storage. (for SPW-P2, SPW-P10)
- **SPW-99** Saving names the revision that the change was begun from.
  When the Story Prompt was changed elsewhere meanwhile, nothing is overwritten: the page says so and shows the saved text beside the one in the field.
  Once it is shown, the participant can save their own text over it, which names the revision shown, or discard theirs. (for SPW-P2, SPW-P3)
- **SPW-100** After an unknown answer to a saved change or a kept setup, the page reads the story again and the control can be pressed again; no record is made of either, because a repeat changes nothing (SP-369). (for SPW-P2, SPW-P3)
- **SPW-95** Another setup and the first passage go out once, with the view's prompt revision, and are recorded and followed up as a choice is (SPW-5 to SPW-13, SPW-59).
  The record names the step or setup and the revision; a later step or setup, or a begun story, settles it. (for SPW-P2, SPW-P5)
- **SPW-96** A refusal of a command of this section says what is so, that nothing was started, and what helps; the story is read again.
  For a setup too large to be kept, a shorter text or a new setup helps. (for SPW-P3)
- **SPW-101** What SPW-25, SPW-26, SPW-48 and SPW-65 say of a passage being written holds for a setup being written.
  Without it, a finished setup could stay unseen. (for SPW-P4)
- **SPW-102** A screen reader is told once when a setup is ready, when it failed, and when a decision opens or closes; when a pressed control goes away, the focus goes to what took its place. (for SPW-P9)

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
- **SPW-20** Allowance used up: when the allowance that all stories of the participant share is used up, the screen says so, and that nothing was started.
  The words name no kind of allowance, so they are true for a member too, and a one-time allowance is never presented as renewing. (for SPW-P3, SPW-P5)
- **SPW-133** A choice or another command refused as `steps_running` says "Three passages are already being written.
  Wait until one of them is finished.", with nothing started and nothing about money.
  Without it, a participant would think that something failed or that money ran out. (for SPW-P3, SPW-P5)
- **SPW-134** A picture refused as `pictures_running` says "Three pictures are already being drawn.
  Wait until one of them is finished.
  Nothing was started." (for SPW-P3)
- **SPW-135** What SPW-20 says is "Your allowance is used up.
  Nothing was started."
  "Cannot pay for this" would be untrue where work starts while anything is left. (for SPW-P3, SPW-P5)
- **SPW-49** Writing paused: the screen says that writing is paused for now and that nothing was started, and says nothing about money. (for SPW-P3)
- **SPW-17** Failed: the screen says that writing failed, why the server says it did (a pause included), and that the story is unchanged.
  Where the server offers it, the same step can be tried again, which names the failed attempt.
  It also says that anything the attempt used counts against the allowance. (for SPW-P3)
- **SPW-18** Taking longer than expected: writing is still under way past the usual time, presented as neither failure nor success. (not built) (for SPW-P3)
- **SPW-22** Offline: a lost connection is shown as such, not as a story outcome. (for SPW-P3)
- **SPW-23** Out of date: a choice made from a passage that the story has moved past starts nothing; the screen says that the story moved on and shows the current passage. (for SPW-P3)
- **SPW-56** Ended: the screen says that the story has ended and offers nothing to choose or read on; the journal and the archive stay open. (for SPW-P3)
- **SPW-130** A story counts as ended only where the server says so ([SP-437](../../domain/story-play/REQUIREMENTS.md#the-end-of-a-story)), never because a passage shows no options.
  Without it, a passage whose options were erased would look like the end. (for SPW-P3)
- **SPW-131** When the passage that ends the story arrives while the page is open, a screen reader is told once, politely, that the story has ended.
  Without it, a person who does not see the page would look for options that are not there. (for SPW-P3, SPW-P9)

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
- **SPW-65** Without an open stream of changes, the screen says that progress may be out of date.
  While a passage is written, it reads the story after 2, 3 and 5 seconds, then every 10, each wait up to a quarter shorter or longer at random.
  A changed view starts again; a failed read never hastens the next. (for SPW-P4)
- **SPW-50** If the stream of changes is refused or is no stream, the story is read and the stream opened again as WH-30, WH-35 and WH-36 [say](../http/REQUIREMENTS.md#an-event-stream).
  A loss itself reads nothing; the opening does (SPW-26), and the polling goes on (SPW-48, SPW-65).
  It stays closed once a read refuses the story or session, or the participant leaves. (for SPW-P4, SPW-P10)

### The journal

Constrained by [the journal](../../../docs/product/experience/journal-and-return.md#the-journal) and [history](../../../docs/product/story/continuity-and-history.md#history).

- **SPW-28** The journal lists the published passages newest first, as they are at each visit, and loads older ones only when asked, or up to an entry that its address names (SPW-30). (for SPW-P7)
- **SPW-29** Each listed passage opens on its own page as it was published: its exact original text, and the options it offered.
  There and in the list, those options and the risk of each stand as text that cannot be pressed. (for SPW-P7)
- **SPW-39** The page of a past passage has the look that the passage was published with, never that of the story's current passage. (for SPW-P7)
- **SPW-103** A past passage names the Storyteller that wrote it. (not built) (for SPW-P7)
- **SPW-67** The first words of a passage in the journal are called a preview. (not built)
  Without it, they read like the whole passage, because they are cut without a sign. (for SPW-P7)
- **SPW-30** The journal and a past passage lead to the current passage in one step, and a past passage leads back to its own entry in the journal.
  The journal reads older passages up to that entry, at most 25 pages of them, and goes to it unless the reader has moved the page meanwhile. (for SPW-P7)
- **SPW-66** The journal's link on the page of the story leads to the entry of the past passage that was read last, and as many of the older passages as were loaded are still there, also after reading for long. (for SPW-P7)
- **SPW-137** Whoever comes back to the journal finds it where they left it, also when they only scrolled it. (not built) (for SPW-P7)
- **SPW-127** An entry of the journal says how many shown pictures its passage has, when it has any, and loads none of them. (for SPW-P7)
- **SPW-132** The page of a past passage that ended the story, and its entry in the journal, say that the story ended there.
  Without it, whoever reads back would take the last entry for the latest of a story that goes on. (for SPW-P3, SPW-P7)
- **SPW-136** The page of a past passage links to the passage before it and the one after it, and to none where there is none.
  From the passage before the current one, the way on leads to the story's own page.
  Without it, reading back goes through the journal each time. (for SPW-P7)
- **SPW-31** A journal that was read and is empty says that there are no passages yet. (for SPW-P3)

### Coming back

- **SPW-138** After a break, the screen shows above the current passage a recap of how the story got there.
  A break is a day since their last visit, or three passages that they have not read. (not built)
  Without it, they would have to read back first. (for SPW-P7)
- **SPW-139** A recap gives the sentence of the Storyteller for each passage that it covers, in order, and links to each.
  It covers the unread passages before the current one, but at least three and at most six of the newest. (not built)
  Without the least number, whoever plays alone, and has read everything, would get none. (for SPW-P7)
- **SPW-140** For a passage without such a sentence, the recap shows the beginning of its text and calls it a preview. (not built) (for SPW-P7)
- **SPW-141** The passage and its options can be read and chosen while the recap is read, late or has failed, and a recap that comes late does not move them. (not built) (for SPW-P1, SPW-P7)
- **SPW-142** A passage counts as read once its page has shown it to this person, and by nothing else.
  That record is about the reader: it changes nothing of the story and spends nothing. (not built) (for SPW-P6, SPW-P7)

### Around the passage

- **SPW-4** The journal and the story archive are reachable from the screen without competing with the current passage; the archive link appears only where the archive answers.
  Without the last, the link would lead to a page that does not exist. (for SPW-P12)
- **SPW-143** From the screen a participant opens the details of the story: its people and beings, places, possessions, relationships and open threads, each kind only where the story view has some.
  Where it has none at all, nothing offers them. (not built)
  Without it, a story without possessions would show an empty inventory. (for SPW-P12)
- **SPW-144** Each detail links to the passages that it comes from. (not built)
  Without it, a reader could not check it against the story. (for SPW-P12)
- **SPW-145** Details that are being read, or could not be read, are shown as such, never as nothing known. (not built) (for SPW-P3, SPW-P12)
- **SPW-146** Closing the details leads back to the current passage in one step, at the place where the participant was reading. (not built) (for SPW-P12)
- **SPW-147** A menu outside the text of the story offers the adjustments that this story allows, and no other. (not built)
  Without it, nobody could change how a running story is told. (for SPW-P12)
- **SPW-148** Before an adjustment is saved, the menu says that it holds for the passages written after it, and for none that is published or being written. (not built) (for SPW-P3, SPW-P12)

### Illustrations

Constrained by [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations) and [Story Play](../../domain/story-play/REQUIREMENTS.md#illustrations).

- **SPW-83** The image is read from the API under the session of the page, never from a public address. (for SPW-P10)
- **SPW-84** The place of an image has its shape from the start, as the story reports it, and the image is loaded only when it comes near the visible part of the page.
  Without it, the page would jump when the image arrives, and a reader would load what they never look at. (for SPW-P8)
- **SPW-74** Asking sends the request once, also for a double press, and never again by itself.
  The control can be pressed again only after the story and that passage have been read again. (for SPW-P2, SPW-P8)
- **SPW-75** Only a refusal that proves that nothing was started (SPW-13) says so of an illustration, as for a choice.
  After any other failure (a lost connection, a timeout, a server error) it is not yet known whether the request arrived, and the screen says so.
  Asking again cannot order the same picture twice ([IL-28, IL-29](../../domain/illustrations/REQUIREMENTS.md#asking-for-an-offer)). (for SPW-P3, SPW-P8)
- **SPW-48** While a picture is pending and no passage is being written, the story, or the past passage whose page is open, is read again at growing intervals, also after failed reads, until none is pending; any change starts again.
  While the stream of changes is open, the story is read at most once in 10 seconds. (for SPW-P4, SPW-P8)
- **SPW-117** Each offered picture that can be asked for now ([IL-49](../../domain/illustrations/REQUIREMENTS.md#what-a-passage-shows)) is one quiet line with its title, a control at its place in the text, in the order that the story gives.
  Whoever may not play sees no such line. (for SPW-P8)
- **SPW-118** Pressing the line asks for that picture alone and opens in its place a frame of the picture's shape.
  The line and the frame change no option and no choice, and nothing else opens a frame while the page is being read, except SPW-121.
  Without it, the text would move under somebody who reads. (for SPW-P1, SPW-P8)
- **SPW-119** What becomes of the picture is shown inside its frame, whose size stays: that it is being drawn and how long ago it was asked for, the picture, or that it failed.
  There is no percentage, and none of it is announced as a story event.
  Without it, the page would jump. (for SPW-P1, SPW-P8)
- **SPW-120** A picture that is pending, shown or failed when the page is opened has its frame from the start.
  Without it, a reader would have to look for a picture they already have. (for SPW-P8)
- **SPW-121** When a picture was asked for elsewhere while the page is open, its line only says that it is being drawn, ready or failed, and keeps its height.
  Pressing it then opens the frame and orders nothing.
  Without it, the text would move because of what somebody else did. (for SPW-P1, SPW-P8)
- **SPW-122** A failed picture says so in its frame and, where the story says that it can be asked for, has a control to ask again, which names the attempt that the reader saw ([SP-420](../../domain/story-play/REQUIREMENTS.md#illustrations)). (for SPW-P3, SPW-P8)
- **SPW-123** A refusal of a request for an offer is told by SPW-75 in the frame that the press opened, which stays, with the control to ask again where that is possible.
  After `out_of_date` the story is read again, and nothing is sent by itself.
  Without it, a reader would not see which picture was refused. (for SPW-P3)
- **SPW-129** An open frame stays until the reader leaves the page, also when the story no longer gives its picture ([SP-423](../../domain/story-play/REQUIREMENTS.md#illustrations)); it then says that the picture is unavailable.
  Without it, the text would jump when a picture fails that somebody else asked for. (for SPW-P1, SPW-P8)
- **SPW-124** An image of an offer that cannot be loaded says so in its frame, with a control that loads it again and orders nothing.
  Without it, a picture that was paid for would vanish without a word. (for SPW-P8)
- **SPW-125** The alternative text of a picture is the description that the Storyteller gave it; without one, it is "Illustration of passage N".
  Without it, a person who does not see the picture would learn nothing of it. (for SPW-P9)
- **SPW-126** At 320 CSS pixels wide, with enlarged text and by keyboard, every line, frame and control of a picture is reachable, and none is clipped or wider than the text. (for SPW-P9)
- **SPW-76** While the person has art turned off, no illustration, no offer and no count of pictures is shown; a picture that is being drawn goes on ([design system](../design-system/REQUIREMENTS.md), DS-12). (for SPW-P8)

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

## Folders

Paths are relative to `src/` ([what this section is](../../../.agents/rules/service-structure.md#the-folder-list), [the kinds of a web package](../../../.agents/stacks/web/stack-web.md#web-package-shape)).

| Folder | Holds | May import from |
| --- | --- | --- |
| `screens/` | What a story page mounts | `components/`, `hooks/`, `./` |
| `components/` | The parts of those screens | `hooks/`, `./` |
| `hooks/` | The commands, the change stream and the rereads, each one stateful behavior | `./` |
| `server/` | The server-only read for a story page's first render | `./` |
| `./` | The public entry, the reads and requests, and the plain modules | `screens/` |

## Owned data

| Data | Kept until | Erased by | Statements |
| --- | --- | --- | --- |
| The record of a paid command whose outcome is not known, in the storage of the browser tab | It is settled, a story is opened there under another sign-in, or the tab is closed | This package, or the browser with the tab | SPW-9 to SPW-11, SPW-58 |

## Invariants

- **SPW-36** Reading, opening the journal or a past passage, and moving around never send a command or spend anything. (inspection) (for SPW-P6)
- **SPW-37** Only an option of the current passage can be chosen, and only while the story view offers a next step. (for SPW-P1, SPW-P7)
- **SPW-85** The screen never shows an outcome that the story has not published ([no false success](../../../docs/product/experience/reading-and-choosing.md#invariants)). (for SPW-P3)

## Bounds

| Policy value | Value | Serves |
| --- | --- | --- |
| `WRITING_DELAYS_MS` in [`poll-delay.ts`](src/poll-delay.ts) | 2, 3, 5 and then 10 s; without an open stream each up to a quarter shorter or longer at random, 12.5 s at most; a stream that is lost does not start them again | SPW-65 |
| `FAILED_DELAYS_MS` in [`poll-delay.ts`](src/poll-delay.ts) | after failed reads in a row while a picture is pending 5 s, then 10 s | SPW-48 |
| `PENDING_DELAYS_MS` in [`poll-delay.ts`](src/poll-delay.ts) | 2, 5, 10 and then 30 s | SPW-48 |
| `LIVE_DELAY_MS` in [`poll-delay.ts`](src/poll-delay.ts) | 10 s, and up to a tenth more at random, so that not all readers ask at once: 11 s at most | SPW-26, SPW-48 |
| `MAX_PAGES_TO_AN_ENTRY` in [`use-journal-entry.ts`](src/hooks/use-journal-entry.ts) | 25 | SPW-30 |

Every other read follows the [session scope's policy](../authn/REQUIREMENTS.md) (AW-20), with these exceptions: whether the archive answers is asked once for each passage; the journal is read again at each visit (SPW-28), and its pages are kept as long as the session (SPW-66); the page of a past passage reads the story at each visit (SPW-136).

## Best effort

- A hint on a live stream may be lost without a sign; the next read makes up for it (SPW-26).
- A link to an archive that does not answer stays away without a word (SPW-4).
- Where the story cannot be read, the way on from a past passage follows what the tab last read of it, and without such a read there is none (SPW-136).

## Concerns

| Concern | Answer |
| --- | --- |
| Authorization | SPW-24, SPW-50, SPW-62: the API decides who may read or continue a story ([SP-33, SP-99](../../domain/story-play/REQUIREMENTS.md)). |
| Untrusted input | SPW-1, SPW-114 and SPW-125 for what a model wrote, SPW-10 for the stored record, SPW-64 for the address |
| Secrets and personal data | SPW-11, SPW-24, SPW-62, SPW-83; the record holds no text of the story. |
| Concurrent calls | SPW-8, SPW-40, SPW-74; when two tabs choose, the API admits one ([SP-21](../../domain/story-play/REQUIREMENTS.md)). |
| Repetition and retry | SPW-8, SPW-59, SPW-74, SPW-75, SPW-121, SPW-122 |
| A dependency fails | SPW-12, SPW-35, SPW-50, SPW-63, SPW-65, SPW-75, SPW-124 |
| Atomicity | SPW-9: the record is written before the request is sent. |
| Retention and erasure | SPW-11, SPW-24, SPW-53, SPW-58 |
| Telemetry | None: the package records nothing; errors in the browser are reported by [Web](../../../apps/web/REQUIREMENTS.md) (WEB-51). |
| Paid or external calls | SPW-8, SPW-36, SPW-74; only the product's own API is called. |

## Not required

- Free text that a participant sends into the story ([choosing](../../../docs/product/experience/reading-and-choosing.md#choosing)).
- A chat log, a command console or one fixed layout ([reading and choosing, not required](../../../docs/product/experience/reading-and-choosing.md#not-required)).
- Who a story's participants are, and choosing together: [participation](../../../docs/product/story/participation.md) does not say yet how several share one story.
- That a choice, a retry or an illustration takes effect once although it arrives twice: [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-22, SP-41, [IL-28, IL-29](../../domain/illustrations/REQUIREMENTS.md#asking-for-an-offer)).
- Small previews of pictures in the journal, and storing that a person wants no pictures.
- The header around the screens, and the title of the browser tab: [Web](../../../apps/web/REQUIREMENTS.md).
- A look for the list of the journal, which shows many passages: each has its own on its page (SPW-39).
- The story's own name: [Stories](../../domain/stories/REQUIREMENTS.md#defects-to-fix).

## Open questions

### Defects to fix

Here a page above this set says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** when a person was refused a story and may read it again, its journal and its past passages stay "not available" in that tab until the story's own page is opened or the page is loaded anew, although the server already answers them. Only a read of the story itself ends the refusal. Target: a successful read of the journal or of a passage ends it too. Decides: the tech lead, how. Waits: SPW-P10, SPW-82.
- **Defect:** the keyboard focus is lost with the chosen option when the next passage comes, with the retry and "Send it again" when they are accepted, and with the control for an illustration. "Try again" of a failed read does the same, which is the [design system's](../design-system/REQUIREMENTS.md#defects-to-fix) defect (DS-64). Decides: the tech lead, how. Waits: SPW-P9, SPW-78.
- **Defect:** the browser's Back button leaves a changed Story Prompt that is not saved without asking, because the application's router does not let a page hold it back. Closing, reloading and every link of the page ask. Decides: the tech lead, how. Waits: SPW-90.
- **Defect:** the panel of the setup and the one that changes the Story Prompt load late without a loading boundary of their own, so the whole story may give way to "Loading…" for a moment when one first opens. This was read in Next.js, not seen. Decides: the tech lead, how. Waits: SPW-54.
- **Defect:** the journal keeps only the place of a past passage that was opened: whoever only scrolled it finds its top again, although the [product](../../../docs/product/experience/journal-and-return.md#the-journal) wants the place kept. The journal's one link to the current passage stands at its top, so the place on leaving by it is always the top. Decides: the tech lead, how. Waits: SPW-P7, SPW-137.
- **Defect:** the browser's Back to a journal that was left at its very top, and whose address names an entry, takes the page to that entry, because the top looks like a page that nobody has moved. Once in Chromium a Back to such a journal also went to the entry from further down, with no call of the application that scrolls; why is not known. Decides: the tech lead, how. Waits: SPW-P7, SPW-30.
- **Defect:** every past passage has the same title and heading, so a screen reader hears nothing new on going from one to the next. The title is [Web's](../../../apps/web/REQUIREMENTS.md), which gives each page a fixed one (WEB-32). Decides: the tech lead, how, and whether a title may hold a passage's number. Waits: SPW-P9, SPW-136.
- **Defect:** the journal shows the first 160 characters of a passage without saying that they are a [preview](../../../docs/product/experience/journal-and-return.md#the-journal), and Story Play cuts them without a sign, also inside a word. Decides: the tech lead, how. Waits: SPW-P7, SPW-67.
- **Defect:** a past passage has no way to the archive as it was at that passage, so a reader finds the passage again by hand in the archive. Decides: the tech lead, how. Waits: SPW-30 ([#377](https://github.com/DenisSkulovic/offscreen-rpg/issues/377)).
- **Defect:** every visit to the journal reads all its loaded pages again, one after the other, up to 25 on the way to an entry, although only the newest can have changed. Decides: the tech lead, how. Waits: SPW-28, SPW-66 ([#878](https://github.com/DenisSkulovic/offscreen-rpg/issues/878)).
- **Defect:** to decide whether the archive link stands, the page reads the archive's first documents and drops them, and a past passage reads the whole story to learn the number of the newest one. Decides: the tech lead, how. Waits: SPW-4, SPW-136 ([#879](https://github.com/DenisSkulovic/offscreen-rpg/issues/879)).
- **Defect:** whether the outcome of a changed Story Prompt is still true is decided while rendering from the query cache, without following it. It is right only because the page around it follows the same story. Decides: the tech lead, how. Waits: SPW-100 ([#882](https://github.com/DenisSkulovic/offscreen-rpg/issues/882)).

### Questions for the owner

- **Needs clarification:** should a past passage show which option was chosen from it? The options stand there, and in the journal, without a sign of the one that was taken, and no product page says anything of it. Story Play already returns it (SP-95). Recommended: yes, because whoever reads back wants to know what they did; the [journal's page](../../../docs/product/experience/journal-and-return.md#the-journal) then says so. Decides: the owner, because it is something that a person sees. Waits: SPW-29.

When writing counts as [taking longer than expected](../../../docs/product/policies/responsiveness.md#required-behavior) is already asked there for the whole product; SPW-18 waits for it.

### For the tech lead to find out

- **Not built yet:** [reading on](../../../docs/product/story/options-and-choices.md#continuing-a-story), which [Story Play](../../domain/story-play/REQUIREMENTS.md#not-required) holds for a later increment and does not report. Decides: the tech lead, when, with Story Play first. Waits: SPW-55.
- **Not built yet:** features that the product describes and Story Play holds in the same way: an [overview and a search](../../../docs/product/experience/journal-and-return.md#reading-a-long-story) of the journal, [forks](../../../docs/product/experience/journal-and-return.md#forks) and the [record of checks](../../../docs/product/story/mechanics.md#what-participants-see). Each gets its statements here when Story Play first offers it. Decides: the tech lead, when. Waits: SPW-P7, SPW-P12.
- **Not built yet:** the [recap](../../../docs/product/experience/journal-and-return.md#returning-after-a-break) after a break, the [details of a story](../../../docs/product/experience/story-context.md#required-behavior) and its [adjustments](../../../docs/product/experience/settings.md#a-storys-adjustments). Story Play offers none of them yet. Decides: the tech lead, when, with Story Play first. Waits: SPW-138 to SPW-148.
- **Not built yet:** the name of the Storyteller of a past passage. The API gives the reader only its number. Decides: the tech lead, when, with Story Play. Waits: SPW-103.
- **Not built yet:** the language of a story, which the API does not name. [WCAG 2.2](https://www.w3.org/TR/WCAG22/#language-of-parts) asks for it at Level AA, the level of the [product](../../../docs/product/policies/accessibility.md#required-behavior). Recommended: the Storyteller names it with each passage. Decides: the tech lead, with Story Play. Waits: SPW-P9, SPW-81.
- **Needs a sentence on the product page:** a pause can stop a step that is already being written. The screen then says that writing failed because it was paused, and that what the attempt used counts, since [failed attempts count](../../../docs/product/policies/charges-and-spending.md#invariants). The [states](../../../docs/product/experience/reading-and-choosing.md#states) say that paused writing says nothing about money. Decided: the screen stays. The row "Writing paused" needs: "A step that a pause stops while it is being written is shown as failed, and what it used counts." Decides: the tech lead, when. Waits: SPW-17, SPW-49.
