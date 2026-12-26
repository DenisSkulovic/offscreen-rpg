# packages/web/stories requirements

- **ID prefix:** `STW`
- **Kind:** web package
- **Owns:** the stories home, the list of a participant's stories, beginning a story, and the progress of a story being started, including the browser's record that keeps a start from being sent twice.
- **Does not own:** what a story's settings are and their limits ([Stories](../../domain/stories/REQUIREMENTS.md)), whether a start is accepted and what its state is ([Story Play](../../domain/story-play/REQUIREMENTS.md)), reading a started story ([story-play-web](../story-play/REQUIREMENTS.md)), the session a page belongs to and the policy of reads and commands ([authn-web](../authn/REQUIREMENTS.md)), the transport ([web-http](../http/REQUIREMENTS.md)).

## Purpose

Get a signed-in participant back into the right story, or into a new one, with one obvious next step, and start a story exactly once however the connection behaves ([stories home](../../../docs/product/experience/stories-home.md#purpose), [story creation](../../../docs/product/experience/story-creation.md#purpose)).
Consumers: `@offscreen/web` (the home, stories, new-story and start pages, and its development story host).

## Promises

- **STW-P1** **The next step is offered, never taken.** Home offers the one step that makes sense: into the only story, to the list, or to a new story. No page takes a person into a story, or away from where they have gone since.
  For: [home](../../../docs/product/experience/stories-home.md#home), [opening is navigation](../../../docs/product/experience/stories-home.md#invariants).
- **STW-P2** **Never a false "there is nothing".** Still loading, failed, incomplete and empty are told apart, for a person's stories and for everything that can be chosen for a new one. What was read before stays when a later read fails.
  For: [states of the stories home](../../../docs/product/experience/stories-home.md#states), [waiting is never a blank screen](../../../docs/product/policies/responsiveness.md#required-behavior).
- **STW-P3** **A person finds their stories.** The list shows the stories there are, each with its title and its Storyteller, and those still being started apart. Endings, drafts, and what a story is about and where it stands are not shown yet.
  For: [my stories](../../../docs/product/experience/stories-home.md#my-stories), [no invented rows](../../../docs/product/experience/stories-home.md#invariants).
- **STW-P4** **One text is enough.** A story begins with a Story Prompt and nothing else, with no cost to confirm and no amount to see. Ready-made prompts, the choice of a Storyteller and collections are offers. A person can look at them first, and looking changes nothing.
  For: [beginning](../../../docs/product/experience/story-creation.md#beginning), [no amounts and no separate confirmation](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much), [editing for one story](../../../docs/product/storyteller/profiles-and-settings.md#a-profile-and-a-storys-direction).
- **STW-P5** **What was written and chosen is what is sent.** Texts go out to the last character. One that is too long is not cut: the screen says so. Nothing replaces a person's own words without saying it first, and leaving an unfinished Story Prompt asks first, except with the browser's Back button. Drafts, and a prompt written before signing in, are not built yet.
  For: [the prompts are kept](../../../docs/product/experience/story-creation.md#invariants), [drafts](../../../docs/product/experience/story-creation.md#drafts), [typed intent survives sign-in](../../../docs/product/experience/first-contact.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-19).
- **STW-P6** **One start, one story.** However often a person clicks, reloads or loses the connection, one start makes one story. While nobody knows whether it arrived, this tab starts no other.
  For: [one start, one story](../../../docs/product/experience/story-creation.md#invariants), [unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-16).
- **STW-P7** **What became of a start is told truly.** The person sees whether it is being written, has failed or is ready, without reloading. If it was not accepted, the screen says why. If nobody knows yet, it says that, and the person can check again.
  For: [starting](../../../docs/product/experience/story-creation.md#starting), [a participant is told that writing is paused or the allowance is used up](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-18, SP-39).
- **STW-P8** **Looking costs nothing.** Opening these pages, listing stories and going through the offers never starts or continues a story and never spends anything.
  For: [opening is navigation](../../../docs/product/experience/stories-home.md#invariants).
- **STW-P9** **Nobody continues another's text.** What was written, chosen or sent under one sign-in is neither shown nor sent under another.
  For: [authentication](../../../docs/system/identity-and-access.md#authentication), [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story).
- **STW-P10** **Everybody can use it.** These pages work by keyboard, with a screen reader, in a narrow window and with enlarged text, and show words in any script correctly.
  For: [accessibility of creation](../../../docs/product/experience/story-creation.md#accessibility), [accessibility](../../../docs/product/policies/accessibility.md#required-behavior).
- **STW-P11** **Developers can try it without a paid model.** On a development system a developer can begin a story that a built-in script writes, or one that can be inspected. Nobody else is offered either.
  For: [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-122, SP-140, SP-142).
- **STW-P12** **The page arrives filled.** Home and the list come with what the server could already read. The pages around these screens add no logic of their own.
  For: [Web](../../../apps/web/REQUIREMENTS.md) (WEB-1, WEB-21), [waiting is never a blank screen](../../../docs/product/policies/responsiveness.md#required-behavior).

## Interface

The package exports TypeScript source through its export map; consumers import only these entries.

### Offers

| Name                                                            | Kind      | Statements                                        |
| --------------------------------------------------------------- | --------- | ------------------------------------------------- |
| `HomeScreen`                                                    | screen    | STW-1 to STW-5, STW-28, STW-54, STW-77            |
| `MyStoriesScreen`                                               | screen    | STW-6 to STW-10, STW-28, STW-38, STW-55           |
| `NewStoryScreen`                                                | screen    | [Beginning](#beginning-a-story) to STW-77, STW-81 |
| `LaunchStatusScreen`, with `renderFrame` for the host's frame   | screen    | STW-22 to STW-27, STW-77 to STW-82                |
| `StoriesSkeleton`, for the page that is still loading           | component | STW-1                                             |
| `./server`: `loadStories`, the first page of stories for a page | function  | STW-28                                            |

### Errors

None: the screens show every failure themselves, and `loadStories` leaves a failed read to the browser (STW-28).

### Configuration

None: the package reads no setting; the API's address arrives with the call of `loadStories`.

## Required behavior

### Home

Constrained by [home](../../../docs/product/experience/stories-home.md#home) and its [states](../../../docs/product/experience/stories-home.md#states).

- **STW-1** While the home view is read, Home shows that it is loading and offers no Begin and no empty state. (for STW-P2)
- **STW-2** When the read succeeds, Home offers one dominant action: Continue into the story when there is exactly one, My stories when there are several, and Begin a story when there are none. (for STW-P1)
- **STW-3** While a start is unresolved, Home offers to check that start instead of offering Begin.
  Without it, a person whose start got lost would begin a second story. (for STW-P6)
- **STW-54** While a start is unresolved, Home still offers the way into the stories that there are. (not built) (for STW-P1)
- **STW-4** Home never enters a story by itself and never claims which story was played last unless the read records it. (inspection) (for STW-P1)
- **STW-5** If the read fails for any reason, Home says that the stories are unavailable and offers a retry, never an empty state or Begin.
  Stories read before a failed refresh stay, with a notice that they may be out of date. (for STW-P2)

### My stories

Constrained by [my stories](../../../docs/product/experience/stories-home.md#my-stories).

- **STW-6** My stories lists each story by title, with the name of the Storyteller profile that writes it, and an explicit Open. (for STW-P3)
- **STW-7** My stories, and each list of collections, grows by a page when the participant asks, with the server's cursor.
  If a further page fails, the rows already shown stay, the failure says that the list is not complete, and the same button tries again. (for STW-P2, STW-P3)
- **STW-55** The button for a further page keeps the keyboard focus while the page is read and announces the wait; when the last page takes the button away, the focus goes to the list. (for STW-P10)
- **STW-8** The list claims to be empty only after a complete, successful read. (for STW-P2)
- **STW-9** Stories still being started are listed apart from playable ones. (for STW-P3)
- **STW-38** An ended story is listed as ended, apart from stories that can be continued, and opens for reading. (not built) (for STW-P3)
- **STW-10** Each story shows its premise, its current situation, whether it waits on the participant and when they last took part. (not built) (for STW-P3)

### Beginning a story

Constrained by [beginning](../../../docs/product/experience/story-creation.md#beginning) and the [limit of a Story Prompt](../../../docs/product/story/configuration.md#bounds).

- **STW-12** Beginning has one way in, the Story Prompt, and never asks for a title, character, profession, rules family, Storyteller profile, mode, review or creative settings before starting.
  A participant may choose a profile, but never has to; the developer's checkboxes (STW-48, STW-57) are offers, never questions. (for STW-P4)
- **STW-11** The Story Prompt field accepts a text up to the bound that [Stories](../../domain/stories/REQUIREMENTS.md) gives, counted in UTF-16 code units, and says when the text is over it.
  It keeps the text exactly as typed, also over the bound. (for STW-P5)
- **STW-56** When Begin is pressed while the prompt is blank or over the bound, nothing is sent, the field says what is wrong and takes the focus.
  The message goes away as soon as the text is right.
  Without it, the server would refuse the start without telling which text is wrong. (for STW-P7, STW-P10)
- **STW-41** Where the start is refused, the Story Prompt and the selection stay in the form exactly as typed, because the server keeps nothing of a refused start ([SP-19](../../domain/story-play/REQUIREMENTS.md#starting-a-story)). (for STW-P5)
- **STW-71** If a start that is sent again after a reload is refused, its Story Prompt can still be found on New Story. (not built)
  The record of it goes, and nothing else holds the text. (for STW-P5)

### Looking and choosing

Presets, Storytellers and collections are each chosen in a window over the form.

- **STW-45** Opening the preset or the storyteller window, viewing its items and closing it without Select, by its Close control or Escape, changes nothing in the form. (for STW-P4)
- **STW-60** While what a window lists is loading, cannot be read or is empty, the window says which of these it is.
  What cannot be read can be read again there, and what was read before a failed refresh stays, with a notice. (for STW-P2)
- **STW-59** Before Select replaces a person's own words, the window says so: a Story Prompt that is not a preset's, or an edited storyteller prompt by another Storyteller's. (for STW-P5)
- **STW-42** Pick a story preset opens a window that lists the presets beside the title, summary and full Story Prompt of the one being viewed.
  The first is viewed on opening, unless the field holds another's text. (for STW-P4)
- **STW-58** Select fills the field with the viewed preset's text, which stays freely editable, and closes the window.
  It is disabled when the preset has no text or the field already holds exactly that text. (for STW-P4)
- **STW-43** Choose a storyteller opens a window that lists the Storyteller profiles beside the name, description and instructions of the one being viewed: at first the chosen one, else the default, else the first.
  Select chooses the viewed profile for the start and closes the window; it is disabled when that one is already chosen with the same text. (for STW-P4)
- **STW-61** The form names the Storyteller that will write: the chosen one or the default.
  Where no default is available, it says that one must be chosen. (for STW-P4)
- **STW-62** A choice of a Storyteller is kept, and sent with the start, even when a later read no longer lists the profile.
  Without it, another Storyteller would write than the one chosen, where the server now refuses the start. (for STW-P5)
- **STW-46** The viewed Storyteller's instructions stand in a text area named Storyteller prompt, where they can be edited freely; Select takes the text as it stands.
  Once the text differs from the Storyteller's own, the window offers to restore that. (for STW-P4)
- **STW-64** The window states the size of the storyteller prompt against its bound, and Select is disabled while the text is blank or beyond it. (for STW-P5)
- **STW-65** Edits to one Storyteller survive viewing another while the window is open.
  The form says when the text was edited, and opening the window again shows the edited text. (for STW-P5)
- **STW-66** A Storyteller with an edited text stays listed and viewable, though a later read no longer lists it, while that text is the choice or the window that edited it is open.
  Without it, Select could take another one unnoticed. (for STW-P5)
- **STW-47** The start sends the storyteller prompt exactly as it stands, with the profile revision that filled it, only when it differs from that revision's own text; otherwise it sends none.
  Without the last, a story would count as edited though nobody edited anything. (for STW-P5)
- **STW-44** Add collections opens a window that lists the participant's own collections and those shared with them.
  Each is attached or detached there at once, up to the number of references that Stories allows. (for STW-P4)
- **STW-67** The form lists the attached collections, each with a control that removes it and moves the focus to Add collections. (for STW-P4, STW-P10)
- **STW-50** In the window of the collections a participant can look inside one before attaching it: its documents, a page at a time, and the text of the one viewed, continued on request when longer than one read.
  That is the exact edition that attaching would attach.
  Looking, and closing the window, changes nothing in the form. (not built) (for STW-P4)
- **STW-68** If a collection or document that a participant looks into is no longer available, the window says so, distinct from a failed read, which offers a retry. (not built) (for STW-P2)

### Sending the start

- **STW-34** Starting is one action: submitting the Story Prompt sends the start with the maximum that the start offer reports ([SP-32](../../domain/story-play/REQUIREMENTS.md#admitting-a-step)).
  There is no separate cost step, and no amount is shown. (for STW-P4)
- **STW-70** Begin waits until a maximum is known, and the form says that it waits.
  When the offer cannot be read, the form says that a story cannot be started right now and offers to try again. (for STW-P7)
- **STW-14** If a start is refused before it is admitted, the screen names the reason, distinct from a failure: the allowance or a limit is exhausted, writing is paused, or another reason why the start cannot be admitted. (for STW-P7)
- **STW-63** When a start made with Begin is refused because its Storyteller is unavailable, the reason stands at the choice of the Storyteller, until another is chosen. (for STW-P7)
- **STW-69** A `maximum_changed` refusal starts nothing and says that the start could not be taken because something changed; the next Begin sends the maximum that it reported.
  Without the last, the same refusal would come back each time. (for STW-P7)

### For developers

- **STW-57** Where the server reports that inspection is available to this person, New Story offers an Inspect (developer) checkbox, unticked; elsewhere, and without an answer, there is none. (for STW-P11)
- **STW-48** Where the start offer for the scripted mode is answered ([SP-122, SP-200](../../domain/story-play/REQUIREMENTS.md#execution-modes)), New Story offers a Scripted run (developer) checkbox, unticked; elsewhere there is none.
  While it is ticked, the form says that the built-in scripted model writes. (for STW-P11)
- **STW-72** A start is scripted while that checkbox is ticked and live otherwise, and nothing else, the address included, chooses the mode. (for STW-P11)
- **STW-73** The start carries the maximum offered for the mode now chosen: Begin waits for that offer, and a maximum that the server reported for the other mode is never sent. (for STW-P11)
- **STW-74** A refusal of a start made with Begin is shown only while the mode it refused is chosen.
  What comes of a start sent again, a refusal included, is shown whatever is ticked, because it speaks of that earlier start; sending it again never changes the checkbox. (for STW-P7)

### Drafts

Constrained by [drafts](../../../docs/product/experience/story-creation.md#drafts) and [signing in](../../../docs/product/experience/first-contact.md#signing-in); drafts are stored by [Stories](../../domain/stories/REQUIREMENTS.md) (STY-33).

- **STW-35** A participant can leave an unfinished Story Prompt and find it again as a draft of their account.
  Saving it is a convenience, never a required step, and its outcome is shown as saved, not saved or not confirmed. (not built) (for STW-P5)
- **STW-36** With no story and a draft, Home's dominant action is Resume the draft; My stories lists drafts apart from stories. (not built) (for STW-P1, STW-P3)
- **STW-52** Until drafts exist (STW-35), closing or reloading New Story with a Story Prompt in the field asks for confirmation, unless the story was started from it; so does following a link away, the header's included.
  The browser's Back within the application is not asked. (for STW-P5)
- **STW-37** A Story Prompt typed before signing in is kept in that tab, and only there, until sign-in completes, then restored into the field exactly as typed and removed from the tab. (not built) (for STW-P5)

### Starting once

Constrained by [starting](../../../docs/product/experience/story-creation.md#starting) and [unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior).

- **STW-16** A start is sent once, and again only when the participant explicitly sends the same recorded start again (STW-81), its client key and request unchanged ([SP-16](../../domain/story-play/REQUIREMENTS.md#starting-a-story)).
  A double click, a reload or a lost response never sends it again, and it is never held back for a reconnect, queued or retried automatically. (for STW-P6)
- **STW-17** Before a start is sent, a record of it is written to the tab's storage; if the record cannot be written, nothing is sent and the participant is told. (for STW-P6)
- **STW-18** The record is checked against a schema when read.
  If it cannot be read, it is kept, nothing can be started from this tab and the participant is told. (for STW-P6)
- **STW-19** The record belongs to the session that wrote it, and holds only the client key, the maximum sent and the participant's own selection. (for STW-P9)
- **STW-75** The record is removed when the start resolves: it is refused before admission (STW-21), its response arrives, or the server's read by client key finds it.
  A read that finds nothing does not resolve it (STW-25). (for STW-P6)
- **STW-21** A refusal that [Story Play's published codes](../../domain/story-play/REQUIREMENTS.md#admitting-a-step) (SP-39) mark as made before admission removes the record, shows its reason and says that nothing was started.
  Any other failure keeps the record. (for STW-P6, STW-P7)
- **STW-76** If a start sent again is answered `not_found`, the record stays, and the start is read by its client key like a lost answer (STW-20).
  It may have been admitted before the participant lost access to its story. (for STW-P6, STW-P7)
- **STW-20** After a lost response or an unacknowledged result, the screen reads the state of that same start by its client key ([SP-18](../../domain/story-play/REQUIREMENTS.md#starting-a-story)).
  It shows the start as uncertain until that read finds it, never as started or failed. (for STW-P7)
- **STW-49** A start that is found to have arrived opens its status screen only while the participant is on New Story, also when they left it and came back; whoever is elsewhere stays there.
  Either way the story lists and the state of that start are read again, so the started story appears there. (for STW-P1, STW-P3)
- **STW-77** A participant who left New Story before a refusal came reads it on Home, on New Story, and on that start's status screen, which then no longer says that it may arrive.
  It is told until another start is sent or five minutes after they left, and not elsewhere once shown on the New Story that sent it. (for STW-P7)

### Start progress

Constrained by [starting](../../../docs/product/experience/story-creation.md#starting).

- **STW-22** The status screen shows a start as being written, with the Storyteller's activity, as failed or as ready, and offers only the actions that the server offers ([SP-18, SP-89](../../domain/story-play/REQUIREMENTS.md#reading-a-story)). (for STW-P7)
- **STW-23** A ready start shows an explicit Open for the first passage; opening is navigation. (for STW-P1)
- **STW-24** A failed start says so and offers the retry of its opening step, which continues from the preparation already made ([SP-40, SP-43](../../domain/story-play/REQUIREMENTS.md#retrying-a-step)). (for STW-P7)
- **STW-78** Only a refusal made before admission (STW-21) says that the retry was refused and nothing was started.
  Any other failed answer to it, a lost connection, a timeout and a server failure included, says that it is not yet known whether the retry was received, and the start is read again. (for STW-P7)
- **STW-79** A retry is never sent again by itself, and a press while one is on its way sends nothing.
  After an unknown answer the participant may retry, which starts it only once ([SP-41](../../domain/story-play/REQUIREMENTS.md#retrying-a-step)). (for STW-P6)
- **STW-80** When a retry is refused because the allowance or a limit is exhausted or writing is paused, the screen says which. (not built) (for STW-P7)
- **STW-25** A start is never shown as never started.
  A read by client key that finds nothing shows it as not found yet, since the lost request may still commit or may never have arrived; a read that fails shows it as uncertain. (for STW-P7)
- **STW-81** While a start is not found or uncertain, its record is kept and no other start can be sent from the tab.
  The participant can check again or, in the tab that holds the record, send the same recorded start again (STW-16), which can start it only once. (for STW-P6)
- **STW-26** While a start is moving, its status is read at bounded, backing-off intervals that begin at one second, paused in a hidden tab and stopped at a final state.
  After a retry of the opening the intervals begin again.
  Without the short beginning, a story that is written quickly would be offered late. (for STW-P7)
- **STW-82** After a failed read of a start's status, it is not read again by itself: neither once more nor at the next interval. (no reason found)
- **STW-27** The host can frame the status screen with the story once the status names it, without remounting the screen or reading again.
  Without it, the development page could not put its panels around this screen (WEB-21). (for STW-P12)

### First render

- **STW-28** The first page of the stories is read on the server and rendered with Home and My stories; the browser does not read it again while it is fresh.
  A read that failed there is left out, never answered as an empty list, and the browser reads it. (for STW-P2, STW-P12)

### Accessibility

- **STW-29** Beginning a story is a native form, operable by keyboard and screen reader, with every field labelled. (for STW-P10)
- **STW-83** A long Story Prompt stays readable and editable at 320 CSS pixels wide and with enlarged text. (demonstration) (for STW-P10)
- **STW-30** Status changes are announced politely and refusals and failures as alerts; an acknowledged start is never announced as a started story.
  A control that waits because it was pressed keeps the keyboard focus and ignores further presses. (for STW-P7, STW-P10)
- **STW-31** Controls are the design system's primitives (text area, dialog, checkbox), and a link that looks like a button is its Button Link. (inspection)
  Without it, they could miss the keyboard operation and the visible focus that the [design system](../design-system/REQUIREMENTS.md) provides. (for STW-P10)
- **STW-53** What a person or a model wrote (titles, names, descriptions, prompts) is shown and edited in the direction of its own text. (for STW-P10)

### Public surface

- **STW-39** `@offscreen/stories-web` exports at runtime exactly `HomeScreen`, `LaunchStatusScreen`, `MyStoriesScreen`, `NewStoryScreen` and `StoriesSkeleton`, and `@offscreen/stories-web/server` exactly `loadStories`.
  Without it, a page could build logic of its own on a part of the inside. (for STW-P12)

## Services

None: a web package is made of screens, components, hooks and plain modules, and has no service class.

## Files

Stories Web is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder        | Holds                                                    | May import from               |
| ------------- | -------------------------------------------------------- | ----------------------------- |
| `screens/`    | What a stories page mounts                               | `components/`, `hooks/`, `./` |
| `components/` | The parts of a stories screen                            | `hooks/`, `./`                |
| `hooks/`      | The start, its record, its retry and what the form holds | `./`                          |
| `server/`     | The server-only read a route does first                  | `./`                          |
| `./`          | The public entry, the requests and the plain modules     | `components/`, `screens/`     |

| File                                 | Its job                                                                                                                                                                                  | Must not hold                                                                                                                 |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                           | The root entry: exports exactly the four screens and `StoriesSkeleton` (STW-39).                                                                                                         | Anything but exports                                                                                                          |
| `address.ts`                         | The addresses of the pages this package links to (STW-2, STW-6, STW-20, STW-23).                                                                                                         | API paths (`queries.ts`)                                                                                                      |
| `launch-status.ts`                   | What the status screen says of a reported start, and when it offers a check (STW-22, STW-25, STW-30, STW-81).                                                                            | React, or the actions (`components/offered-actions.tsx`)                                                                      |
| `premise.ts`                         | The Story Prompt bound, read from Stories, and what is wrong with a prompt (STW-11, STW-56).                                                                                             | The field and its words (`components/premise-field.tsx`)                                                                      |
| `queries.ts`                         | The query options, cache keys and requests, with the backing-off read of a start (STW-7, STW-16, STW-20, STW-24, STW-26, STW-44, STW-48, STW-79, STW-82).                                | The policy of an ordinary read ([AW-20](../authn/REQUIREMENTS.md)), what a failure means (`refusals.ts`)                      |
| `refusals.ts`                        | Which failures are refusals made before admission, and the words for a start or a retry that did not go (STW-14, STW-17, STW-21, STW-25, STW-69, STW-76, STW-78, STW-80).                | Showing them (`components/start-problems.tsx`, `components/offered-actions.tsx`)                                              |
| `start-record.ts`                    | The tab's record of a start: its key, reading and checking it, writing it before a send and removing it once resolved (STW-16 to STW-19, STW-75).                                        | React, or when a start is sent (`hooks/use-start.ts`)                                                                         |
| `start-request.ts`                   | The start that the form's choices make, if any, and what the last one still says of the chosen mode and Storyteller (STW-11, STW-34, STW-47, STW-63, STW-69, STW-72 to STW-74).          | React, or sending the start (`hooks/use-start.ts`)                                                                            |
| `start.types.ts`                     | The record, what the participant chose and what became of a start.                                                                                                                       | Logic                                                                                                                         |
| `storyteller-choice.ts`              | Decisions about a Storyteller: whether its text was edited, which are shown, whether Select takes it, and who writes (STW-43, STW-46, STW-47, STW-59, STW-61, STW-62, STW-64 to STW-66). | React, or choosing and editing (`components/storyteller-picker.tsx`)                                                          |
| `wire.ts`                            | The answers this package parses itself: the problem body with its maximum, a command's acknowledgement and the developer capabilities (STW-24, STW-57, STW-69).                          | Schemas the owning packages export                                                                                            |
| `components/developer-options.tsx`   | The developer's checkboxes that are offered, with the note that a scripted run is not live (STW-48, STW-57).                                                                             | Reading the offers (`hooks/use-start-draft.ts`)                                                                               |
| `components/home-entry.tsx`          | The one dominant action the stories read support: Continue, My stories or Begin (STW-2).                                                                                                 | Reading stories, or when no action is offered (`screens/home-screen.tsx`)                                                     |
| `components/offered-actions.tsx`     | The actions the server offers for a start: the retry with why it did not go, Open, or the way to send the same start again (STW-22 to STW-25, STW-78 to STW-81).                         | Reading the start (`screens/launch-status-screen.tsx`)                                                                        |
| `components/picker-choices.tsx`      | A catalogue inside a picker's window: the list beside the viewed item's details with its Select, or its reading state (STW-42, STW-43, STW-45, STW-60).                                  | What the items are (`components/story-preset-picker.tsx`, `components/storyteller-picker.tsx`)                                |
| `components/picker-window.tsx`       | The window every New Story picker opens, with its button; what it holds starts afresh at each opening (STW-42 to STW-45).                                                                | What stands in it (the pickers)                                                                                               |
| `components/premise-field.tsx`       | The Story Prompt field with its size against the bound and what is wrong with it (STW-11, STW-29, STW-53, STW-56).                                                                       | The bound (`premise.ts`)                                                                                                      |
| `components/reference-catalogue.tsx` | One catalogue of collections, each attached or detached at once, with its reading states and further pages (STW-7, STW-44, STW-55, STW-60).                                              | What is attached (`components/reference-picker.tsx`)                                                                          |
| `components/reference-picker.tsx`    | The attached collections, and the window over both catalogues (STW-44, STW-67).                                                                                                          | What is sent with the start (`start-request.ts`)                                                                              |
| `components/start-control.tsx`       | The start button, its announced wait, and why it cannot be pressed yet (STW-30, STW-34, STW-70, STW-73).                                                                                 | Whether a start may be sent (`screens/new-story-screen.tsx`)                                                                  |
| `components/start-problems.tsx`      | The alert saying why the last start did not go, or that the record cannot be read (STW-14, STW-17, STW-18, STW-25, STW-30).                                                              | The words for a refusal (`refusals.ts`)                                                                                       |
| `components/stories-failure.tsx`     | Stories read before that could not be refreshed, with the retry (STW-5).                                                                                                                 | When it is shown (`screens/`)                                                                                                 |
| `components/stories-page.tsx`        | The frame of Home, My stories and a start's status, with New story in every state (STW-2).                                                                                               | Reading stories (`screens/`)                                                                                                  |
| `components/stories-skeleton.tsx`    | Loading, announced as loading (STW-1).                                                                                                                                                   | When it is shown (`screens/`)                                                                                                 |
| `components/stories-unread.tsx`      | No story to show yet: loading, or the failure that never means there is none, with the retry (STW-1, STW-5, STW-8).                                                                      | When it is shown (`screens/`)                                                                                                 |
| `components/story-list.tsx`          | One titled list of stories, each with its state, its Storyteller and Open, or nothing when it has none (STW-6, STW-9, STW-53).                                                           | Which stories belong to it (`screens/my-stories-screen.tsx`)                                                                  |
| `components/story-preset-picker.tsx` | The presets read, and their window, which only fills the Story Prompt (STW-42, STW-45, STW-53, STW-58, STW-59).                                                                          | What the field holds (`hooks/use-start-draft.ts`)                                                                             |
| `components/storyteller-picker.tsx`  | Who will write or why that one cannot, and the window that chooses a Storyteller and edits its prompt for this story (STW-43, STW-45, STW-46, STW-53, STW-59, STW-61 to STW-66).         | What is sent (`start-request.ts`)                                                                                             |
| `components/unresolved-start.tsx`    | The start not yet confirmed: check it or send it again (STW-20, STW-81).                                                                                                                 | Sending (`hooks/use-start.ts`)                                                                                                |
| `hooks/use-record-removal.ts`        | Removes the tab's record of a start once a read finds that start (STW-75, STW-81).                                                                                                       | Reading the start (`screens/launch-status-screen.tsx`)                                                                        |
| `hooks/use-retry-opening.ts`         | The retry of the opening sent once, after which the start is read again (STW-24, STW-78, STW-79).                                                                                        | What a failed retry says (`refusals.ts`)                                                                                      |
| `hooks/use-start.ts`                 | The start sent once or again, the read after a lost answer, a refusal for whoever left (STW-16, STW-20, STW-21, STW-34, STW-49, STW-75 to STW-77, STW-81).                               | The record's storage (`start-record.ts`), what a refusal means (`refusals.ts`)                                                |
| `hooks/use-start-draft.ts`           | What the New Story form holds, the start offers and developer's choices, the start they make, and what the last one says (STW-47, STW-48, STW-57, STW-63, STW-72 to STW-74, STW-77).     | Markup, the request's shape (`start-request.ts`) or sending it (`hooks/use-start.ts`)                                         |
| `hooks/use-stored-start.ts`          | This session's stored start, followed as the record changes (STW-3, STW-18, STW-19).                                                                                                     | Reading or writing storage itself (`start-record.ts`)                                                                         |
| `screens/home-screen.tsx`            | Home: reads the stories and shows their state, the unresolved start, or why one left behind was refused (STW-1, STW-3 to STW-5, STW-28, STW-54, STW-77).                                 | The dominant action (`components/home-entry.tsx`)                                                                             |
| `screens/launch-status-screen.tsx`   | The progress of one start: what the server reports, the check, or its refusal (STW-22, STW-25 to STW-27, STW-30, STW-77, STW-81).                                                        | The record's storage (`start-record.ts`), the actions (`components/`)                                                         |
| `screens/my-stories-screen.tsx`      | The list with its pages, what is still being started apart, and a verified empty state (STW-7 to STW-9, STW-28, STW-55).                                                                 | One row's markup (`components/story-list.tsx`)                                                                                |
| `screens/new-story-screen.tsx`       | New Story: the form and when it starts (STW-12, STW-29, STW-34, STW-41, STW-51, STW-52, STW-56, STW-71).                                                                                 | Sending the start (`hooks/use-start.ts`), what the form holds (`hooks/use-start-draft.ts`), a picker's window (`components/`) |
| `server/index.ts`                    | The `server` entry: exports exactly `loadStories` (STW-39).                                                                                                                              | Anything but exports                                                                                                          |
| `server/stories-loader.ts`           | `loadStories`: the first page of stories read on the server once, as the state that fills the scope's cache (STW-28).                                                                    | A retry, which is the browser's ([AW-20](../authn/REQUIREMENTS.md))                                                           |

## Owned data

| Data                                                                                        | Kept until                               | Erased by                                 | Statements                       |
| ------------------------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------- | -------------------------------- |
| The record of an unresolved start, with its Story Prompt, in the storage of the browser tab | The start resolves, or the tab is closed | This package, or the browser with the tab | STW-16 to STW-19, STW-75, STW-81 |

## Invariants

- **STW-32** Opening, listing or browsing stories never starts a story or spends anything. (inspection) (for STW-P8)
- **STW-33** No row shows a story, draft or start that the server did not return. (inspection) (for STW-P3)
- **STW-51** A New Story form shown for another session starts empty: nothing that the previous one typed or chose is shown or sent. (for STW-P9)

## Bounds

The limits of a Story Prompt and of the number of references are those of [Stories](../../domain/stories/REQUIREMENTS.md), and that of a storyteller prompt is [Storyteller's](../../domain/storyteller/REQUIREMENTS.md).

| Policy value                         | Value                                                                             | Serves |
| ------------------------------------ | --------------------------------------------------------------------------------- | ------ |
| `START_POLL_MS`, `START_POLL_MAX_MS` | After the n-th answer 0.5 s × 2ⁿ, at most 15 s, in [`queries.ts`](src/queries.ts) | STW-26 |

These reads are exceptions to the [session scope's policy](../authn/REQUIREMENTS.md) (AW-20):

- the state of a start is always read afresh (STW-26) and never retried by itself (STW-82);
- the developer capabilities are never retried, because without an answer the developer's checkbox only stays away (STW-57).

## Best effort

None: whatever these screens could not read, keep or send, they say so.

## Concerns

| Concern                   | Answer                                                                                                                      |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | STW-19, STW-51: the API decides who may see or start a story ([SP-33](../../domain/story-play/REQUIREMENTS.md)).            |
| Untrusted input           | STW-11, STW-18, STW-56, STW-64                                                                                              |
| Secrets and personal data | STW-19, STW-37, STW-51                                                                                                      |
| Concurrent calls          | STW-16, STW-49, STW-79; two tabs that each start a story make two, as two starts do.                                        |
| Repetition and retry      | STW-16, STW-79, STW-81                                                                                                      |
| A dependency fails        | STW-5, STW-7, STW-20, STW-25, STW-60, STW-70, STW-78                                                                        |
| Atomicity                 | STW-17: the record is written before the start is sent.                                                                     |
| Retention and erasure     | STW-75 and an [open question](#for-the-tech-lead-to-find-out)                                                               |
| Telemetry                 | None: the package records nothing; errors in the browser are reported by [Web](../../../apps/web/REQUIREMENTS.md) (WEB-51). |
| Paid or external calls    | STW-16, STW-32, STW-79; only the product's own API is called.                                                               |

## Not required

- Runs, tasks, presets or the Storyteller's workspace as places to visit ([stories home, not required](../../../docs/product/experience/stories-home.md#not-required)).
- A setup wizard or a generated preview to approve ([story creation, not required](../../../docs/product/experience/story-creation.md#not-required)).
- Deciding whether a developer may inspect a story: [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-141); this screen only offers it (STW-57).
- The header's links and what they ask: [Web](../../../apps/web/REQUIREMENTS.md) and the design system's [leave warning](../design-system/REQUIREMENTS.md) (DS-56).

## Open questions

### Defects to fix

- **Defect:** the Story Prompt of a start is lost when that start is sent again after a reload and then refused, for example because writing is paused. The refusal removes the record, and the form is empty. A [prompt is never lost on its way](../../../docs/product/experience/story-creation.md#invariants), and Story Play relies on the browser to keep it (SP-19). Decides: the tech lead, how. Waits: STW-P5, STW-71.
- **Defect:** when a retry of the opening is refused because the allowance is used up or writing is paused, the screen says only that the retry was refused. The [product](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much) wants the person to be told. The words exist for a start. Decides: the tech lead, when. Waits: STW-P7, STW-80.
- **Defect:** while a start is unresolved, Home shows only the way to check it, and neither Continue nor My stories, although the person has [stories to go back to](../../../docs/product/experience/stories-home.md#home). The header still leads to the list. Decides: the tech lead, when. Waits: STW-P1, STW-54.
- **Defect:** every story is listed as "Untitled story", so a person with several cannot tell them apart. It is a defect of [Stories](../../domain/stories/REQUIREMENTS.md#defects-to-fix), which asks the owner where the name comes from. Waits: STW-P3, STW-6.

### Questions for the owner

No new question was found. When a start is shown as [taking longer than expected](../../../docs/product/policies/responsiveness.md#required-behavior) is already asked there for the whole product.

### For the tech lead to find out

- **Not built yet:** drafts wait for a place to store them ([Stories](../../domain/stories/REQUIREMENTS.md), STY-33); endings, and what a story is about and where it stands, wait for Story Play, which does not report them; a prompt before signing in waits for a page that offers the field. Decides: the tech lead, when. Waits: STW-10, STW-35 to STW-38.
- **Not built yet:** looking inside a collection before attaching it. The API already serves both reads, the documents of an edition and the text of one, and nothing else calls them. Decides: the tech lead, when. Waits: STW-50, STW-68.
- **Needs clarification:** why is a start no longer followed after one failed read? The person then sees that the status could not be read, and has to press Check status, though the next read might succeed. Recommended: follow the ordinary policy of one more try, and go on at the next interval. Decides: the tech lead. Waits: STW-82.
- **Needs clarification:** how does a person see that a start is [queued](../../../docs/product/experience/story-creation.md#starting)? Story Play reports a start that no Worker has taken up yet as being written (SP-18), and the screen repeats it. Decides: the tech lead, with Story Play. Waits: STW-22.
- **Needs clarification:** does My stories also tell of a start whose outcome is not known? The [product page](../../../docs/product/experience/stories-home.md#my-stories) counts it among the stories being started, and the list shows only what the server returns (STW-33). So it can say "No stories yet" while Home offers to check a start. Recommended: the notice of Home, above the list. Decides: the tech lead. Waits: STW-9.
- **Needs clarification:** what becomes of the record when the session ends before the start is resolved? It stays in the tab until that is closed, with the Story Prompt in it. No later session reads it, not even one of the same person, who is then not told of the open start. Recommended: the scope's end removes it, and the list shows the story if it was started. Decides: the tech lead. Waits: STW-19, STW-75.
