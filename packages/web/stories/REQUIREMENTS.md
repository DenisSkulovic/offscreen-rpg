# packages/web/stories requirements

- **ID prefix:** `STW`
- **Kind:** web package
- **Owns:** the stories home, the list of a participant's stories, beginning a story, changing a story's name, and the progress of a story being started, including the browser's record that keeps a start from being sent twice, and the text of New Story that a tab keeps for the account that wrote it.
- **Does not own:** what a story's settings are and their limits ([Stories](../../domain/stories/REQUIREMENTS.md)), whether a start is accepted and what its state is ([Story Play](../../domain/story-play/REQUIREMENTS.md)), reading a started story ([story-play-web](../story-play/REQUIREMENTS.md)), the session a page belongs to and the policy of reads and commands ([authn-web](../authn/REQUIREMENTS.md)), the transport ([web-http](../http/REQUIREMENTS.md)).

## Purpose

Get a signed-in participant back into the right story, or into a new one, with one obvious next step, and start a story exactly once however the connection behaves ([stories home](../../../docs/product/experience/stories-home.md#purpose), [story creation](../../../docs/product/experience/story-creation.md#purpose)).
Consumers: `@offscreen/web` (the home, stories, new-story and start pages, and its development story host).

## Promises

- **STW-P1** **The next step is offered, never taken.** Home offers the one step that makes sense: into the only story, to the list, or to a new story. No page takes a person into a story, or away from where they have gone since.
  For: [home](../../../docs/product/experience/stories-home.md#home), [opening is navigation](../../../docs/product/experience/stories-home.md#invariants).
- **STW-P2** **Never a false "there is nothing".** Still loading, failed, incomplete and empty are told apart, for a person's stories and for everything that can be chosen for a new one. What was read before stays when a later read fails.
  For: [states of the stories home](../../../docs/product/experience/stories-home.md#states), [waiting is never a blank screen](../../../docs/product/policies/responsiveness.md#required-behavior).
- **STW-P3** **A person finds their stories.** The list shows the stories there are, each with its title and its Storyteller, and those still being started and those that have ended apart. Drafts, and what a story is about and where it stands are not shown yet.
  For: [my stories](../../../docs/product/experience/stories-home.md#my-stories), [no invented rows](../../../docs/product/experience/stories-home.md#invariants).
- **STW-P4** **One text is enough.** A story begins with a Story Prompt and nothing else, with no cost to confirm and no amount to see. Ready-made prompts, the choice of a Storyteller and collections are offers. A person can look at them first, and looking changes nothing.
  For: [beginning](../../../docs/product/experience/story-creation.md#beginning), [no amounts and no separate confirmation](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much), [editing for one story](../../../docs/product/storyteller/profiles-and-settings.md#a-profile-and-a-storys-direction).
- **STW-P5** **What was written and chosen is what is sent.** Texts go out to the last character. One that is too long is not cut: the screen says so. Nothing replaces a person's own words without saying it first, and leaving an unfinished Story Prompt asks first, except with the browser's Back button. What was written stays in the tab for its account, through a reload, a new sign-in and a refused start. Drafts and a prompt written before signing in are not built yet.
  For: [the prompts are kept](../../../docs/product/experience/story-creation.md#invariants), [drafts](../../../docs/product/experience/story-creation.md#drafts), [typed intent survives sign-in](../../../docs/product/experience/first-contact.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-30).
- **STW-P6** **One start, one story.** However often a person clicks, reloads or loses the connection, one start makes one story. While nobody knows whether it arrived, the same browser tab starts no other.
  For: [one start, one story](../../../docs/product/experience/story-creation.md#invariants), [unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-16).
- **STW-P7** **What became of a start is told truly.** The person sees whether it is being written, has failed or is ready, without reloading. If it was not accepted, the screen says why. If nobody knows yet, it says that, and the person can check again.
  For: [starting](../../../docs/product/experience/story-creation.md#starting), [a participant is told that writing is paused or the allowance is used up](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-18, SP-39).
- **STW-P8** **Looking costs nothing.** Opening these pages, listing stories and going through the offers never starts or continues a story and never spends anything.
  For: [opening is navigation](../../../docs/product/experience/stories-home.md#invariants).
- **STW-P9** **Nobody continues another's text.** What one account wrote, chose or sent is neither shown nor sent to another.
  For: [authentication](../../../docs/system/identity-and-access.md#authentication), [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story).
- **STW-P10** **Everybody can use it.** These pages work by keyboard, with a screen reader, in a narrow window and with enlarged text, and show words in any script correctly.
  For: [accessibility of creation](../../../docs/product/experience/story-creation.md#accessibility), [accessibility](../../../docs/product/policies/accessibility.md#required-behavior).
- **STW-P11** **Developers can try it without a paid model.** On a development system a developer can begin a story that a built-in script writes, or one whose making they can look into, while it is written and afterwards. Nobody else is offered either.
  For: [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-122, SP-140, SP-142).
- **STW-P12** **The page arrives filled.** Home and the list come with the stories already in them, where the server could read them in time. The pages that show these screens decide nothing about stories themselves.
  For: [Web](../../../apps/web/REQUIREMENTS.md) (WEB-1, WEB-21), [waiting is never a blank screen](../../../docs/product/policies/responsiveness.md#required-behavior).

## Interface

The package exports TypeScript source through its export map; consumers import only these entries.

### Offers

| Name | Kind | Statements |
| --- | --- | --- |
| `HomeScreen` | screen | STW-1 to STW-4, STW-28, STW-54, STW-77, STW-86, STW-97, STW-120, STW-140, STW-141, STW-147 |
| `MyStoriesScreen` | screen | STW-6 to STW-10, STW-28, STW-38, STW-55, STW-84, STW-96, STW-120, STW-140, STW-141 |
| `NewStoryScreen` | screen | [Beginning](#beginning-a-story) to STW-77, STW-89 to STW-91, STW-130 to STW-132, STW-142 to STW-146 |
| `LaunchStatusScreen`, with `renderFrame` for the host's frame | screen | STW-20 to STW-27, STW-77, STW-78, STW-80, STW-82, STW-85, STW-92 to STW-94 |
| `StoriesSkeleton`, for the page that is still loading | component | STW-1 |
| `TypedTextGuard`, for every page of a signed-in account | component | STW-101 |
| `forgetTypedText`, for the host's sign-out | function | STW-102 |
| `describeKeptText`, for the notice of an ended session | function | STW-105 |
| `./server`: `loadStories`, the first page of stories for a page | function | STW-28 |

### Errors

None: the screens show every failure themselves, and `loadStories` leaves a failed read to the browser (STW-28).

### Configuration

None: the package reads no setting; the API's address arrives with the call of `loadStories`.

## Required behavior

### Home

Constrained by [home](../../../docs/product/experience/stories-home.md#home) and its [states](../../../docs/product/experience/stories-home.md#states).

- **STW-1** While the stories are read, Home shows that it is loading; when that fails for any reason, it says that the stories are unavailable and offers a retry.
  In neither case does it offer Begin or an empty state.
  Stories read before a failed refresh stay, with a notice that they may be out of date. (for STW-P2)
- **STW-2** When the read succeeds, Home offers one dominant action: Continue into the story when there is exactly one, My stories when there are several, and Begin a story when there are none.
  For an only story without a first passage, STW-86 and STW-97 name the step in place of Continue; for one that has ended, STW-147. (for STW-P1)
- **STW-147** When the only story has ended, Home says so and offers Read it, which leads to the story, without calling that Continue.
  Without it, Home would promise a next passage that never comes. (for STW-P1)
- **STW-97** When the only story has not begun, Home says whether its setup is being written, failed or waits for the first passage, and leads to it, without calling that Continue. (for STW-P1, STW-P7)
- **STW-86** When the only story has no first passage yet, Home says that it is being written or that its opening failed, and leads to it, without calling that Continue or Open. (for STW-P1, STW-P7)
- **STW-3** While a start is unresolved, Home offers to check that start instead of offering Begin.
  Without it, Home would offer a step that New Story then refuses, and the person would not learn of the open start. (for STW-P1, STW-P7)
- **STW-54** While a start is unresolved, Home still offers the way into the stories that there are. (for STW-P1)
- **STW-4** Home never enters a story by itself and never claims which story was played last unless the read records it. (inspection) (for STW-P1)

### My stories

Constrained by [my stories](../../../docs/product/experience/stories-home.md#my-stories).

- **STW-6** My stories lists each story by title, with the name of the Storyteller profile that writes it, and an explicit Open, except where STW-38 names another action. (for STW-P3)
- **STW-110** Where the server says that the person may rename a story, My stories offers it: a window with the name, which Save stores.
  A blank or too long name is not sent, and the window says why.
  The window and what was typed stay while the list is read again. (for STW-P3)
- **STW-111** A name is sent once, with the one the window showed when it opened, and the stories are read again however it ends.
  Unless it was saved, the window keeps what was typed and says what became of it.
  After a change elsewhere it says the name now, which the next Save replaces. (for STW-P2, STW-P3)
- **STW-7** My stories, and each list of collections, grows by a page when the participant asks, with the server's cursor.
  If a further page fails, the rows already shown stay, the failure says that the list is not complete, and the same button tries again. (for STW-P2, STW-P3)
- **STW-55** The button for a further page keeps the keyboard focus while the page is read and announces the wait; when the last page takes the button away, the focus goes to the list. (for STW-P10)
- **STW-8** The list claims to be empty only after a complete, successful read.
  A start whose outcome is not known is no part of that read: the list is not said to be empty while the tab holds one (STW-84), or before its record is read. (for STW-P2)
- **STW-84** While this tab holds a start whose outcome is not known, My stories tells of it, offers to check it, and does not claim to be empty. (for STW-P2, STW-P7)
- **STW-9** Stories still being started are listed apart from playable ones.
  A story whose opening failed says so, and that opening it leads to the retry. (for STW-P3)
- **STW-38** My stories says of an ended story that it has ended, lists it apart from stories that can be continued, and calls its action Read.
  Without it, a person would look for the next step in a story that has none. (for STW-P3)
- **STW-10** Each story shows its premise, its current situation, whether it waits on the participant and when they last took part. (not built) (for STW-P3)

- **STW-96** My stories tells apart, in words, a story that is being set up, a setup that failed, one that is set up, one whose first passage is being written, and a playable one, and each leads to its page ([my stories](../../../docs/product/experience/stories-home.md#my-stories)).
  Without it, a person would not find the story that waits for them. (for STW-P3)
- **STW-120** My stories and Home say the state of a story in words, those of [its page](../story-play/REQUIREMENTS.md#before-the-story-begins) where it has them, never by colour alone.
  To a screen reader they describe the action that leads to the story.
  Without it, a person would not hear what waits behind an action. (for STW-P3, STW-P10)

### A story that is moving

- **STW-140** While a setup or first passage is being written, Home and My stories reread every loaded page at bounded, backing-off intervals.
  They stop when none is written, one is refused or a further page fails, pause in hidden tabs, and survive passing failures.
  Without it, a finished story would seem unfinished until a reload. (for STW-P7)
- **STW-141** When a later read finds a story in another state, Home and My stories announce it politely, with its title.
  Without it, a person using a screen reader would not learn of a change that no action of theirs made. (for STW-P7, STW-P10)

### Beginning a story

Constrained by [beginning](../../../docs/product/experience/story-creation.md#beginning) and the [limit of a Story Prompt](../../../docs/product/story/configuration.md#bounds).

- **STW-12** Beginning has one way in, the Story Prompt, and never asks for a title, character, profession, rules family, Storyteller profile, mode, review or creative settings before starting.
  A participant may choose a profile, but never has to; the developer's checkboxes (STW-48) are offers, never questions. (for STW-P4)
- **STW-11** The Story Prompt field keeps the text exactly as typed, and says when it is over the bound that [Stories](../../domain/stories/REQUIREMENTS.md) gives, in UTF-16 code units.
  When Begin is pressed with a blank or too long text, nothing is sent and the field takes the focus; it says what is wrong until the text is right. (for STW-P5, STW-P10)
- **STW-41** Where the start is refused while its form is shown, the Story Prompt and the selection stay in it exactly as typed, because the server keeps nothing of a refused start ([SP-30](../../domain/story-play/REQUIREMENTS.md#admitting-a-step)). (for STW-P5)
- **STW-71** If a start is refused when its form is no longer there, after a reload or after the participant left, its Story Prompt, edited storyteller prompt and selection are on New Story.
  Its record goes with the refusal; the tab's kept text (STW-99) does not. (for STW-P5)

### Looking and choosing

Starters, Storytellers and collections are each chosen in a window over the form.

- **STW-45** Opening the starter or the storyteller window, viewing its items and closing it without Select, by its Close control, Escape or a click beside it, changes nothing that the form has chosen or sends. (for STW-P4)
- **STW-60** While what a window lists is loading, cannot be read or is empty, the window says which of these it is.
  What cannot be read can be read again there, and what was read before a failed refresh stays, with a notice. (for STW-P2)
- **STW-59** Before Select replaces a person's own words, the window says so: a Story Prompt that is not a starter's, or an edited storyteller prompt by another Storyteller's. (for STW-P5)
- **STW-42** A button over the form opens a window that lists the starters beside the title, summary and full Story Prompt of the one being viewed.
  Select fills the field with that text, which stays freely editable, and closes the window.
  It is disabled where it would change nothing. (for STW-P4)
- **STW-153** The button, the window and its messages say *starter*.
  Without it, the screen and the product would use two words for one thing. (for STW-P10)
- **STW-148** The window says which starters have a prepared setup, and shows the documents of the one viewed, read when they are asked for.
  Without it, a participant would choose a setup that they could not look at. (for STW-P4)
- **STW-162** What the list says beside a title goes below it where the two do not fit, so that no word of a title is broken. (demonstration)
  Without it, the titles of starters with a setup are hard to read. (for STW-P10)
- **STW-149** Selecting a starter chooses its Storyteller, if it names one, and holds its setup or removes a held one.
  The form says which setup it holds, lets it be removed, and keeps it through a change of the prompt and a reload.
  Without it, a start would bring what was not chosen. (for STW-P4, STW-P5)
- **STW-150** A starter whose Storyteller is not among those that can be chosen is shown, says so and cannot be selected.
  Without it, another Storyteller would write than the one the starter names. (for STW-P4)
- **STW-151** The start names the held starter, and the record of a start keeps it, so that the same start sent again is the same request.
  Without it, a repeated start would be refused as another one. (for STW-P5, STW-P7)
- **STW-152** If a start is refused with `starter_unavailable`, the screen says that the setup is no longer offered, reads the starters again and keeps the form (STW-41).
  Without it, the participant would not know why, or what to remove. (for STW-P5, STW-P7)
- **STW-154** While a starter's setup is held, a start offer that refuses for the allowance or for writing (STW-142) neither shows its message nor keeps Begin from being pressed.
  Without it, a start that costs nothing would be blocked. (for STW-P7)
- **STW-155** If a start is refused with `setup_too_large`, the screen says that the setup is too large for this Storyteller and keeps the form (STW-41).
  Without it, the participant would not know what to change. (for STW-P5, STW-P7)
- **STW-43** Choose a storyteller opens a window that lists the profiles beside the name, description and instructions of the one viewed; Select chooses that one and closes the window.
  The form names who will write, the chosen one or the default, or says that one must be chosen, and says when its text was edited. (for STW-P4, STW-P5)
- **STW-62** A choice of a Storyteller is kept, and sent with the start, even when a later read no longer lists the profile.
  Without it, another Storyteller would write than the one chosen, where the server now refuses the start. (for STW-P5)
- **STW-46** The viewed Storyteller's instructions stand in a text area named Storyteller prompt, where they can be edited freely and set back to the Storyteller's own; Select takes the text as it stands.
  The window states the text's size against its bound, and Select is disabled while the text is blank or beyond it. (for STW-P4, STW-P5)
- **STW-65** An edit to a Storyteller's prompt is kept with the form's text (STW-99), and the window shows it again.
  After Restore original, Select or not, that is the Storyteller's own text.
  That Storyteller stays listed and viewable though a later read drops it.
  Without the last, Select could take another one unnoticed. (for STW-P5)
- **STW-95** While the Storyteller that will write has a kept text that differs from what the start would send, the form says beside its name that the change is not used yet and that Select takes it.
  Without it, another text than the one last typed would be sent unnoticed. (for STW-P5)
- **STW-47** The start sends the storyteller prompt exactly as it stands, with the version of the profile that it was edited from, only when it differs from that version's own text; otherwise it sends none.
  Without the last, a story would count as edited though nobody edited anything. (for STW-P5)
- **STW-44** Add collections opens a window that lists the participant's own collections and those shared with them, each attached or detached there at once, up to the number of references that Stories allows.
  The form lists the attached ones, each with a control that removes it and moves the focus to Add collections. (for STW-P4, STW-P10)
- **STW-50** In the window of the collections a participant can look inside one before attaching it: its documents, a page at a time, and the text of each, continued on request.
  That is the very version that attaching would attach then.
  Looking changes nothing in the form. (for STW-P4)
- **STW-68** If a collection or document that a participant looks into is no longer available, the window says so, distinct from a failed read, which offers a retry. (for STW-P2)
- **STW-130** A collection, and a document of it, is looked into in the same window.
  Going back shows the list as it was left, with its pages, and the focus on the entry that one came from.
  Without it, a person would search a long list again after each look. (for STW-P4, STW-P10)
- **STW-131** A document that a participant looks into is shown by [document-viewer](../document-viewer/REQUIREMENTS.md), as Markdown where its media type says so and as plain text otherwise.
  One that cannot be shown says so in its place.
  Without the last, one bad text would take the whole form with it. (for STW-P4, STW-P10)
- **STW-132** What is read of a collection is held only while the window shows it: it is written to no tab storage, log or report, and no text is put in an address, not even by a link within a document.
  Without it, a private text could stay where the next person finds it. (for STW-P9)

### Sending the start

- **STW-34** Starting is one action: submitting the Story Prompt sends it, with no cost step and no amount shown.
  Begin waits for the start offer of its mode ([SP-200](../../domain/story-play/REQUIREMENTS.md#execution-modes)), and the form says so. (for STW-P4, STW-P7)
- **STW-144** When the start offer cannot be read, New Story says that it could not be checked whether a story can be started, and offers to try again.
  Only where the answer is that the mode is not offered does it say that no story can be started now. (for STW-P7)
- **STW-142** While the chosen mode's start offer is refused for the allowance, a pause or unavailable writing ([SP-461](../../domain/story-play/REQUIREMENTS.md#execution-modes)), New Story says which, once, above the first field.
  Begin cannot be pressed and has that message as its description.
  (for STW-P4, STW-P7)
- **STW-143** The message of STW-142 has a button that reads the offer again, and the offer is read again each time the participant comes back to the page or to its tab.
  Without it, a lifted pause or a new allowance would stay unnoticed. (for STW-P7)
- **STW-145** The message of STW-142 says what can be done, true for every cause of its reason: only the operator raises an allowance, a pause is waited out, unavailable writing is tried later.
  It offers no membership, which adds no allowance. (for STW-P7)
- **STW-161** A start, start offer or retry refused for an allowance or limit says that it is used up; a start says "Your allowance is used up.
  Nothing was started."
  "Not enough" would be untrue while work starts with anything left. (for STW-P7)
- **STW-146** While the message of STW-142 says a reason, a refused start with the same reason is not said again below.
  When its button lifts the refusal, the Story Prompt field takes the focus. (for STW-P7)
- **STW-14** If a start is refused before it is admitted, the screen names the reason, distinct from a failure: the allowance or a limit is exhausted, writing is paused, or another reason why it cannot be admitted.
  If a Begin is refused because its Storyteller is unavailable, the reason stands at that choice, until another is chosen. (for STW-P7)
- **STW-160** A start or a retry that is refused as `steps_running`, and the start offer read while it is, says "Three passages are already being written.
  Wait until one of them is finished.", and that nothing was started where something was sent.
  Without it, a participant would think that something failed or that money ran out. (for STW-P7)
- **STW-89** While the browser is offline, Begin and New Story's Send the same start again cannot be pressed, and New Story says that there is no connection.
  Without it, a press would leave an unresolved record that then blocks the tab. (for STW-P5, STW-P7)
- **STW-91** Without a connection, New Story promises that the text stays and that one can begin later only when nothing is on its way or blocked.
  Without it, the screen could promise a Begin that stays blocked. (for STW-P7)
- **STW-90** The read of a start by its client key never waits for the connection: without one it fails at once, and the start stays uncertain (STW-20).
  Without it, the screen would say "starting" without end. (for STW-P7)

### For developers

- **STW-48** New Story offers a developer two unticked checkboxes, each only where the server allows it: Scripted run, where the start offer for the scripted mode does not refuse the mode ([SP-122, SP-200](../../domain/story-play/REQUIREMENTS.md#execution-modes)), and Inspect, where inspection is reported as available.
  A start opts into inspection only while that box is ticked and still offered. (for STW-P11)
- **STW-72** While Scripted run is ticked, the start is scripted and the form says that the built-in scripted model writes; otherwise it is live, and nothing else, the address included, chooses the mode.
  Begin waits for the start offer of the mode now chosen. (for STW-P11)
- **STW-74** A refusal of a start made with Begin is shown only while the mode it refused is chosen.
  What comes of a start sent again, a refusal included, is shown whatever is ticked, because it speaks of that earlier start; sending it again never changes the checkbox. (for STW-P7)

### Drafts

Constrained by [drafts](../../../docs/product/experience/story-creation.md#drafts) and [signing in](../../../docs/product/experience/first-contact.md#signing-in); drafts are stored by [Stories](../../domain/stories/REQUIREMENTS.md) (STY-33).

- **STW-35** A participant can leave an unfinished Story Prompt and find it again as a draft of their account.
  Saving it is a convenience, never a required step, and its outcome is shown as saved, not saved or not confirmed. (not built) (for STW-P5)
- **STW-36** With no story and a draft, Home's dominant action is Resume the draft; My stories lists drafts apart from stories. (not built) (for STW-P1, STW-P3)
- **STW-52** Until drafts exist (STW-35), closing or reloading New Story with a Story Prompt in the field asks for confirmation, unless the story was started from it; so does following a link away, the header's included.
  The browser's Back within the application is not asked. (for STW-P5)
- **STW-37** A Story Prompt typed before signing in is kept in that tab, and only there, as the tab's kept text (STW-99) without an account tag.
  It is restored for the account that signs in next in that tab, exactly as typed. (not built) (for STW-P5)

### What the tab keeps

Constrained by [what a browser keeps](../../../docs/system/privacy-and-data-lifecycle.md#what-a-browser-keeps).

- **STW-99** New Story's prompts, chosen Storyteller and attached collections are kept in one entry of the tab's storage, with their writer's account tag ([Authn](../../platform/authn/REQUIREMENTS.md), AN-112).
  It is written a moment after the last change, at once when the page is hidden or the form is left.
  A form with nothing in it keeps none. (for STW-P5)
- **STW-100** New Story of the same account, under whichever session, shows the kept text in its fields exactly as typed. (for STW-P5)
- **STW-101** A page of another account never shows or sends the kept text or a record of a start, and removes both. (for STW-P9)
- **STW-102** The kept text is removed once a start with its Story Prompt is accepted, though a prompt changed since is kept.
  A sign-out on purpose removes it, with the tab's records of starts (STW-19).
  Without the last, the next person at the computer could find a text in the tab. (for STW-P5, STW-P9)
- **STW-103** When the tab cannot keep the text, typing goes on, and leaving still asks (STW-52).
  An entry that cannot be read leaves New Story empty.
  Where only its storyteller prompts or collections cannot be read, as after a release, the Story Prompt is still shown and kept. (for STW-P5)
- **STW-104** The kept text is sent only by a start that the participant makes, and is written to no log or report. (inspection)
  Without it, a private text would leave the tab unasked. (for STW-P9)
- **STW-105** When asked at the end of a session, the package says that what was written is kept in the tab for its account, and only when the tab holds it; it never gives the text itself. (for STW-P5, STW-P9)

### Starting once

Constrained by [starting](../../../docs/product/experience/story-creation.md#starting) and [unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior).

- **STW-16** A start is sent once, and again only when the participant explicitly sends the same recorded start again (STW-25), its client key and request unchanged ([SP-16](../../domain/story-play/REQUIREMENTS.md#starting-a-story)).
  A double click, a reload or a lost response never sends it again, and it is never held back for a reconnect, queued or retried automatically. (for STW-P6)
- **STW-17** Before a start is sent, a record of it is written to the tab's storage; if the record cannot be written, nothing is sent and the participant is told. (for STW-P6)
- **STW-18** The record is checked against a schema when read.
  If it cannot be read, it is kept and nothing can be started from this tab.
  The participant is told, with the way out: to allow site storage, or to open the page in a new tab. (for STW-P6)
- **STW-19** The record belongs to the account that wrote it, and holds only the client key and the request: the mode and what the participant wrote and chose.
  It is removed once the start resolves: it is refused before admission (STW-21), its response arrives, or the server's read by client key finds it. (for STW-P6, STW-P9)
- **STW-106** After a new sign-in of the same account, the tab's unresolved start is found again: it is checked, sent again under its client key or resolved, and no other start is sent until then.
  Another account is never shown it and never sends it.
  Without it, a story that had begun could be started a second time. (for STW-P6, STW-P9)
- **STW-21** A refusal that [Story Play's codes](../../domain/story-play/REQUIREMENTS.md#admitting-a-step) (SP-39) mark as made before admission shows its reason and says that nothing was started; any other failure keeps the record.
  So does `not_found` to a start sent again, which may have been admitted before the participant lost access: it is read like a lost answer (STW-20). (for STW-P6, STW-P7)
- **STW-20** After a lost or unacknowledged answer, the screen reads that same start by its client key ([SP-18](../../domain/story-play/REQUIREMENTS.md#starting-a-story)).
  Until a read finds it, it is never shown as started, failed or never started: a read that finds nothing shows it as not found yet, since the request may still commit, and one that fails as uncertain. (for STW-P7)
- **STW-88** A start or a retry of the opening that the API accepts, with `202` ([API-32](../../../apps/api/REQUIREMENTS.md#story-commands)), has arrived: the screen asks nothing more to learn that, and says neither that it failed nor that its outcome is unknown.
  Without it, one more lost answer would leave a story that began told as unknown. (for STW-P7)
- **STW-49** A start that is found to have arrived opens its status screen only while the participant is on New Story, also when they left it and came back; whoever is elsewhere stays there.
  Either way the story lists and the state of that start are read again, so the started story appears there. (for STW-P1, STW-P3)
- **STW-77** A participant who left New Story before a refusal came reads it on Home, on New Story, and on that start's status screen, which then no longer says that it may arrive.
  It is told until another start is sent or five minutes after they left, and not elsewhere once shown on the New Story that sent it. (for STW-P7)

### Start progress

Constrained by [starting](../../../docs/product/experience/story-creation.md#starting).

- **STW-22** The status screen shows a start as being written, with the Storyteller's activity, as failed or as ready, and offers only the actions that the server offers ([SP-18, SP-89](../../domain/story-play/REQUIREMENTS.md#reading-a-story)).
  A ready start shows an explicit Open for the first passage; opening is navigation. (for STW-P1, STW-P7)
- **STW-98** The status screen follows the setup of a start: being written or failed, all that this section says of the opening holds for it.
  A ready one is said to wait for the participant, and leads to the story's page.
  Without it, a finished setup would look like a start that hangs. (for STW-P1, STW-P7)
- **STW-24** A failed start says so and offers the retry of its opening step, which continues from the preparation already made ([SP-40, SP-43](../../domain/story-play/REQUIREMENTS.md#retrying-a-step)).
  The retry is never sent again by itself, and a press while one is on its way sends nothing; after an unknown answer the participant may retry, which starts it only once ([SP-41](../../domain/story-play/REQUIREMENTS.md#retrying-a-step)). (for STW-P6, STW-P7)
- **STW-85** A failed start says why the opening failed, as far as the server reports it ([SP-46](../../domain/story-play/REQUIREMENTS.md#retrying-a-step)), and names the next step.
  Without it, a person who meets the same limit again and again would only be asked to retry. (for STW-P7)
- **STW-78** Only a refusal made before admission (STW-21) says that the retry was refused and nothing was started.
  Any other failed answer to a retry, a lost connection, a timeout and a server failure included, says that it is not yet known whether the retry was received, and the start is read again. (for STW-P7)
- **STW-80** When a retry is refused because the allowance or a limit is exhausted, or writing is paused or unavailable, the screen says which, that nothing was started and when to retry. (for STW-P7)
- **STW-25** While a start is not found or uncertain, its record is kept and the tab sends no other start.
  The participant can check again or, where the record is, send it again from New Story (STW-16).
  The status screen's link says that it leads there. (for STW-P6, STW-P7)
- **STW-26** While a start is moving, its status is read at bounded, backing-off intervals from one second on, so that a story written quickly is offered at once.
  The reads pause in a hidden tab, stop at a final state and at a refused read, and begin anew after a retry of the opening. (for STW-P7)
- **STW-82** A read of a start's status that fails for a passing reason is followed by the next one at the next interval, without the participant asking.
  Until one is answered, the screen keeps saying that it is checking and that the status could not be read. (for STW-P7)
- **STW-92** While a start is being written, the status screen listens to its story's stream of changes ([SP-100](../../domain/story-play/REQUIREMENTS.md#progress)).
  It reads the start again at each message and each opening, beside the reads of STW-26.
  A refused read ends the listening.
  Without it, a first passage could stay unseen for 15 seconds, or in a hidden tab for longer. (for STW-P7)
- **STW-93** The tab's title says that the story is ready, or that its opening failed, once a read reports it, also in a hidden tab.
  It does not say that the opening failed while the latest read failed.
  Without it, a person who turned to another tab would have to come back to look. (for STW-P7)
- **STW-94** While a start is being written, the status screen says that the participant may leave and find the story in My stories, and leads there.
  Without it, a person would think that they must wait on this page. (for STW-P1, STW-P7)
- **STW-27** The page that holds the status screen can put its own surroundings around it, and is given the story once the status names it; the screen then neither starts anew nor reads again.
  Without it, the development page could not put its panels around this screen (WEB-21). (for STW-P11)

### First render

- **STW-28** The first page of the stories is read on the server and rendered with Home and My stories; the browser does not read it again while it is fresh.
  A read that failed there is left out, never answered as an empty list, and the browser reads it, as it does under STW-140. (for STW-P2, STW-P12)

### Accessibility

- **STW-29** Beginning a story is a native form, operable by keyboard and screen reader, with every field labelled. (for STW-P10)
- **STW-83** A long Story Prompt stays readable and editable at 320 CSS pixels wide and with enlarged text. (demonstration) (for STW-P10)
- **STW-30** Status changes are announced politely and refusals and failures as alerts; an acknowledged start is never announced as a started story.
  A control that waits because it was pressed keeps the keyboard focus and ignores further presses. (for STW-P7, STW-P10)
- **STW-31** Controls are the design system's primitives (text area, dialog, checkbox), and a link that looks like a button is its Button Link. (inspection)
  Without it, they could miss the keyboard operation and the visible focus that the [design system](../design-system/REQUIREMENTS.md) provides. (for STW-P10)
- **STW-53** What a person or a model wrote (titles, names, descriptions, prompts) is shown and edited in the direction of its own text. (for STW-P10)

### Public surface

- **STW-39** `@offscreen/stories-web` exports at runtime exactly `HomeScreen`, `LaunchStatusScreen`, `MyStoriesScreen`, `NewStoryScreen`, `StoriesSkeleton`, `TypedTextGuard`, `describeKeptText` and `forgetTypedText`, and `@offscreen/stories-web/server` exactly `loadStories`.
  Without it, a page could build logic of its own on a part of the inside. (for STW-P12)

## Services

None: a web package is made of screens, components, hooks and plain modules, and has no service class.

## Folders

Paths are relative to `src/` ([what this section is](../../../.agents/rules/service-structure.md#the-folder-list), [the kinds of a web package](../../../.agents/stacks/web/stack-web.md#web-package-shape)).

| Folder | Holds | May import from |
| --- | --- | --- |
| `screens/` | What a stories page mounts | `components/`, `hooks/`, `./` |
| `components/` | The parts of a stories screen | `hooks/`, `./` |
| `hooks/` | The start, its record and retry, the form, and a rename | `./` |
| `server/` | The server-only read a route does first | `./` |
| `./` | The public entry, the requests and the plain modules | `components/`, `screens/` |

## Owned data

| Data | Kept until | Erased by | Statements |
| --- | --- | --- | --- |
| The record of an unresolved start, with its Story Prompt, in the storage of the browser tab | It resolves, another account signs in there, sign-out, or the tab closes | This package, or the browser with the tab | STW-16 to STW-19, STW-25 |
| New Story's text, with the account tag of its writer, in the storage of the browser tab | It is used, another account signs in there, sign-out, or the tab is closed | This package, or the browser with the tab | STW-99 to STW-103 |

## Invariants

- **STW-32** Opening, listing or browsing stories never starts or continues a story or spends anything. (inspection) (for STW-P8)
- **STW-33** No row shows a story, draft or start that the server did not return. (inspection) (for STW-P3)
- **STW-51** A New Story form shown for another account, or after a sign-out on purpose, starts empty: nothing that was typed or chosen before is shown or sent. (for STW-P9)

## Bounds

The limits of a Story Prompt and of the number of references are those of [Stories](../../domain/stories/REQUIREMENTS.md), and that of a storyteller prompt is [Storyteller's](../../domain/storyteller/REQUIREMENTS.md).

| Policy value | Value | Serves |
| --- | --- | --- |
| `START_POLL_MS`, `START_POLL_MAX_MS` | After the n-th answer 0.5 s × 2ⁿ, at most 15 s, in [`start-poll.ts`](src/start-poll.ts) | STW-26 |
| `LIST_POLL_MS`, `LIST_POLL_MAX_MS` | After the n-th answer 2 s × 2ⁿ⁻¹, at least 2 s and at most 30 s, in [`start-poll.ts`](src/start-poll.ts) | STW-140 |

These reads are exceptions to the [session scope's policy](../authn/REQUIREMENTS.md) (AW-20):

- the state of a start is always read afresh, also when the participant comes back to the window or the connection returns, a failed read is not tried once more at once, and it is tried also while the browser is offline (STW-26, STW-82, STW-90);
- the start offer is read again at every return to the page or to its tab, however fresh (STW-143);
- the developer capabilities are never retried, because without an answer the developer's checkbox only stays away (STW-48).

## Best effort

- The developer's checkboxes: when what decides about them cannot be read, they stay away without a word (STW-48).
- The reason of a refusal for a participant who left New Story: it is gone after five minutes, or when the page is loaded anew (STW-77).

## Concerns

| Concern | Answer |
| --- | --- |
| Authorization | STW-19, STW-51: the API decides who may see or start a story ([SP-33](../../domain/story-play/REQUIREMENTS.md)). |
| Untrusted input | STW-11, STW-18, STW-46, STW-131 |
| Secrets and personal data | STW-19, STW-37, STW-51, STW-99 to STW-106, STW-132 |
| Concurrent calls | STW-16, STW-24, STW-49; two tabs that each start a story make two, as two starts do. |
| Repetition and retry | STW-16, STW-24, STW-25 |
| A dependency fails | STW-1, STW-7, STW-20, STW-34, STW-60, STW-68, STW-78, STW-89 to STW-91, STW-142, STW-144 |
| Atomicity | STW-17: the record is written before the start is sent. |
| Retention and erasure | STW-19, STW-102 and an [open question](#for-the-tech-lead-to-find-out) |
| Telemetry | None: the package records nothing; errors in the browser are reported by [Web](../../../apps/web/REQUIREMENTS.md) (WEB-51). |
| Paid or external calls | STW-16, STW-24, STW-32; only the product's own API is called. |

## Not required

- Runs, tasks, starters or the Storyteller's workspace as places to visit ([stories home, not required](../../../docs/product/experience/stories-home.md#not-required)).
- A setup wizard or a generated preview to approve ([story creation, not required](../../../docs/product/experience/story-creation.md#not-required)).
- Deciding whether a developer may inspect a story: [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-141); this screen only offers it (STW-48).
- The header's links and what they ask: [Web](../../../apps/web/REQUIREMENTS.md) and the design system's [leave warning](../design-system/REQUIREMENTS.md) (DS-56).

## Open questions

### Defects to fix

- **Defect:** the window that renames a story and the text of a document load late without a loading boundary of their own, so the whole page may give way to "Loading…" for a moment when one first opens. This was read in Next.js, not seen. Decides: the tech lead, how. Waits: STW-110.
- **Defect:** in a window of 320 by 256 pixels the middle row of the picker on New Story may be only about 70 pixels high, and a failure message may run over the footer. This was calculated, not seen. Decides: the tech lead, how. Waits: STW-P4 ([#368](https://github.com/DenisSkulovic/offscreen-rpg/issues/368)).
- **Defect:** a text that is too long is refused without saying by how much or in what unit. The Story Prompt is counted in characters and the storyteller prompt in bytes, so Cyrillic counts double in the second. Decides: the tech lead, how. Waits: STW-P5, STW-11, STW-46 ([#373](https://github.com/DenisSkulovic/offscreen-rpg/issues/373)).
- **Defect:** Home can offer Begin for a moment although a start is unresolved, because the first HTML cannot know the tab's record and Home does not wait for it. This was read in the code, not seen. Decides: the tech lead, how. Waits: STW-3 ([#882](https://github.com/DenisSkulovic/offscreen-rpg/issues/882)).
- **Defect:** a picker whose window opens before its list was read shows the first entry instead of the chosen one. Decides: the tech lead, how. Waits: STW-P4 ([#882](https://github.com/DenisSkulovic/offscreen-rpg/issues/882)).
- **Defect:** reading the kept text while React renders can also write what was still waiting to the tab's storage, which React does not allow. No wrong result is known. Decides: the tech lead, how. Waits: STW-99 ([#882](https://github.com/DenisSkulovic/offscreen-rpg/issues/882)).
- **Defect:** a release is asked at each visit for the offer of a scripted start and for what a developer may do, and refuses both. Decides: the tech lead, how. Waits: STW-48 ([#880](https://github.com/DenisSkulovic/offscreen-rpg/issues/880)).

### Questions for the owner

No new question was found. When a start is shown as [taking longer than expected](../../../docs/product/policies/responsiveness.md#required-behavior) is already asked there for the whole product.

### For the tech lead to find out

- **Needs clarification:** this package and [story-play-web](../story-play/REQUIREMENTS.md) each follow the connection with a hook of their own and each word why writing failed. Should either have one owner? Decides: the tech lead. Waits: STW-85, STW-89.
- **Not built yet:** drafts wait for a place to store them ([Stories](../../domain/stories/REQUIREMENTS.md), STY-33); what a story is about and where it stands wait for Story Play, which does not report them; a prompt before signing in waits for a page that offers the field. Decides: the tech lead, when. Waits: STW-10, STW-35 to STW-37.
- **Needs clarification:** how does a person see that a start is [queued](../../../docs/product/experience/story-creation.md#starting)? Story Play reports a start that no Worker has taken up yet as being written (SP-18), and the screen repeats it. Decides: the tech lead, with Story Play. Waits: STW-22.
- **Needs clarification:** does leaving New Story also ask first when only a storyteller prompt was edited? Today it does not. The edit is kept in the tab (STW-99), so only closing the tab loses it. The product speaks of [drafts](../../../docs/product/experience/story-creation.md#drafts) of a Story Prompt alone. Recommended: ask in both cases. Decides: the tech lead. Waits: STW-P5, STW-52.
