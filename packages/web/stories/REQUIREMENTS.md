# Stories screens requirements

Component requirements of `@offscreen/stories-web`, ID prefix `STW`. **Owns:** the stories home, the list of a participant's stories, beginning a story by either path, and the progress of a story being started, including the browser record that keeps a start from being sent twice. **Does not own:** what a story's configuration is and its bounds ([Stories](../../domain/stories/REQUIREMENTS.md)); launch admission, quotes, consent and launch status ([Story Play](../../domain/story-play/REQUIREMENTS.md)); reading a started story ([story-play-web](../story-play/REQUIREMENTS.md)); the session fence ([AW-15 to AW-26](../authn/REQUIREMENTS.md)); the transport ([web-http](../http/REQUIREMENTS.md)). The source map and development notes are in the [README](README.md).

## Purpose

Get a signed-in participant back into the right story, or into a new one, with one obvious next step, and start a story exactly once however the connection behaves ([stories home](../../../docs/product/experience/stories-home.md#purpose), [story creation](../../../docs/product/experience/story-creation.md#purpose)). Consumers: the home, stories, new-story and launch pages of `apps/web`, and its development story host.

## Required behavior

**Home.** Constrained by [home](../../../docs/product/experience/stories-home.md#home) and [states](../../../docs/product/experience/stories-home.md#states).

- **STW-1** While the home view is read, Home shows that it is loading and offers no begin action and no empty state.
- **STW-2** When the read succeeds, Home offers one dominant action: Continue into the story when there is exactly one, My stories when there are several, and Begin a story when there are none.
- **STW-3** While a start is unresolved, Home offers to check that start instead of offering Begin.
- **STW-4** Home never enters a story by itself and never claims which story was played last unless the read records it.
- **STW-5** If the read fails for any reason, Home says the stories are unavailable and offers a retry, never an empty state or Begin.

**My stories.** Constrained by [my stories](../../../docs/product/experience/stories-home.md#my-stories).

- **STW-6** My stories lists each story by title, with the name of the Storyteller profile that writes it where it has one, and an explicit Open.
- **STW-7** The list pages with the server's cursor; when a later page fails, the rows already shown stay and the failure offers a retry.
- **STW-8** The list claims to be empty only after a complete, successful read.
- **STW-9** Stories still being started are listed apart from playable ones.
- **STW-38** An ended story is listed as ended, apart from stories that can be continued, and opens for reading. (not built: Story Play has no ending in the first increment, [SP-192](../../domain/story-play/REQUIREMENTS.md#bounds); held with it)
- **STW-10** Each story shows its premise, its current situation, whether it waits on the participant and when they last took part. (not built: Story Play's story summary has no premise, situation, waiting state or last participation)

**Beginning a story.** Constrained by [beginning](../../../docs/product/experience/story-creation.md#beginning) and [configuration bounds](../../../docs/product/story/configuration.md#bounds).

- **STW-11** The Story Prompt field accepts up to the Stories prompt bound, counted in UTF-16 code units, keeps the text exactly as typed, and says when the text is over the bound; the bound is read from Stories, not restated.
- **STW-12** Beginning has one way in, the Story Prompt, and never asks for a title, character, profession, rules family, Storyteller profile, mode, review or creative settings before starting; a participant may choose a profile, but never has to. The developer's checkboxes (STW-48 and inspection) are offers to a developer, never questions.
- **STW-42** Pick a story preset opens a dialog that lists the presets beside the title, summary and full Story Prompt of the one being viewed; the first is viewed on opening unless the field holds another's text. Select fills the field with the viewed preset's text, which stays freely editable, and closes the dialog; it is disabled when the preset has no text or the field already holds exactly that text, and the dialog says when Select would replace text that is not a preset's. With presets still loading, unreadable or none, the dialog says so.
- **STW-43** Choose a storyteller opens a dialog that lists the Storyteller profiles beside the name, description and instructions of the one being viewed; the chosen one, else the default, else the first is viewed on opening. Select chooses the viewed profile for the start and closes the dialog, and is disabled when it is already chosen with the same text. The form names the Storyteller that will write: the chosen one or the default. A choice is kept, and sent with the start, even when a later read no longer lists the profile, so the server refuses it rather than another Storyteller writing. With no default available it says one must be chosen.
- **STW-46** The viewed Storyteller's instructions stand in a text area named Storyteller prompt, where they can be edited freely; Select takes the text as it stands. The dialog states the text's size against its bound, disables Select while the text is blank or beyond it, and offers to restore the Storyteller's own text once it differs. Edits to one Storyteller survive viewing another while the dialog is open. The form says when the text was edited, and reopening the dialog shows the edited text. The dialog says when Select would replace an edited text with another Storyteller's. A Storyteller with an edited text stays listed and viewable, though a later read no longer lists it, while that text is the choice or the dialog that edited it is open.
- **STW-47** The start sends the storyteller prompt exactly as it stands, with the profile revision that filled it, only when it differs from that revision's own text; otherwise it sends none.
- **STW-44** Add collections opens a dialog that lists the participant's own collections and those shared with them, where each is attached or detached at once, up to the Stories reference bound; the form lists the attached ones, each with a control that removes it and moves the focus to Add collections.
- **STW-45** Opening the preset or the storyteller dialog, viewing its items and closing it without Select, by its Close control or Escape, changes nothing in the form.
- **STW-14** A refusal before admission names its reason, distinct from a failure: another reason the start cannot be admitted, an exhausted allowance or limit, live writing not held, and the day's steps used up with when the participant can continue. (not built: only some reasons are named; the API publishes no refusal code for the day's steps with the time the participant can continue)
- **STW-34** Starting is one action: submitting the Story Prompt sends the start with the maximum the start offer reports ([SP-32](../../domain/story-play/REQUIREMENTS.md#admitting-a-step)); there is no separate cost step, and no amount is shown ([participant screens show no amounts](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much)). A `maximum_changed` refusal starts nothing, says the start could not be taken because something changed, and leaves the form as it was so the participant can begin again.
- **STW-48** Where the start offer for the scripted mode is answered, which Story Play does only in a development deployment with a scripted transport ([SP-122, SP-200](../../domain/story-play/REQUIREMENTS.md#execution-modes)), New Story offers a Scripted run (developer) checkbox, unticked; elsewhere there is none. A start is scripted while it is ticked and live otherwise, and nothing else, the address included, chooses the mode. The start carries the maximum offered for the mode now chosen: Begin waits for that offer, and a maximum the server reported for the other mode is never sent. A refusal of a start made with Begin is shown only while the mode it refused is chosen. Sending a recorded start again never changes the checkbox, and what comes of it, a refusal included, is shown whatever is ticked, because it speaks of that earlier start. While it is ticked the form says the built-in scripted model writes.
- **STW-41** Where the start is refused, the Story Prompt and selection stay in the form exactly as typed, because the server keeps nothing from a refused start ([SP-19](../../domain/story-play/REQUIREMENTS.md#starting-a-story)) ([charges and spending](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much)).

**Drafts.** Constrained by [drafts](../../../docs/product/experience/story-creation.md#drafts), [home](../../../docs/product/experience/stories-home.md#home) and [signing in](../../../docs/product/experience/first-contact.md#signing-in); stored by [Stories](../../domain/stories/REQUIREMENTS.md).

- **STW-35** A participant can leave an unfinished Story Prompt and find it again as a draft of their account; saving it is a convenience, never a required step, and its outcome is shown as saved, not saved or not confirmed. (not built: Stories has no draft store or route)
- **STW-36** With no story and a draft, Home's dominant action is Resume the draft; My stories lists drafts apart from stories. (not built: Stories has no draft store or route)
- **STW-37** A Story Prompt typed before signing in is kept in that tab, and only there, until sign-in completes, then restored into the field exactly as typed and removed from the tab. (not built: no Story Prompt field exists before sign-in; every stories page is behind sign-in)

**Starting once.** Constrained by [starting](../../../docs/product/experience/story-creation.md#starting), its [invariants](../../../docs/product/experience/story-creation.md#invariants) and [durability and recovery](../../../docs/system/durability-and-recovery.md#required-behavior).

- **STW-16** A start is sent once, and sent again only when the participant explicitly sends the same recorded start again (STW-25), with its client key and request unchanged, so the server replays it or admits it once ([SP-16](../../domain/story-play/REQUIREMENTS.md#starting-a-story)): a double click, a reload or a lost response never sends it again, and the command is never paused for a reconnect, queued or retried automatically.
- **STW-17** Before a start is sent, a record of it is written to the tab's storage; if the record cannot be written, nothing is sent and the participant is told.
- **STW-18** The record is parsed with a schema when read. If it cannot be read, it is kept, nothing can be started from this tab and the participant is told.
- **STW-19** The record holds only the client key, the maximum sent and the participant's own selection, belongs to the session incarnation that wrote it, and is removed when the start resolves: it is refused before admission (STW-21), its response arrives, or the server's read by client key finds it. A read that finds nothing does not resolve it (STW-25).
- **STW-20** After a lost response or an unacknowledged result, the screen reads the state of that same start by its client key ([SP-18](../../domain/story-play/REQUIREMENTS.md#starting-a-story)) and shows it as uncertain until that read finds it, never as started or failed.
- **STW-21** A refusal that the API's published refusal codes mark as made before admission removes the record and shows its reason; any other failure keeps it.

**Start progress.** Constrained by [starting](../../../docs/product/experience/story-creation.md#starting) and Story Play's [start state](../../domain/story-play/REQUIREMENTS.md#starting-a-story).

- **STW-22** The status screen shows a start as being written (with the Storyteller's activity), charge uncertain, failed or ready, and offers only the actions the server offers ([SP-18, SP-89](../../domain/story-play/REQUIREMENTS.md#reading-a-story)).
- **STW-23** A ready start shows an explicit Open for the first passage; opening is navigation.
- **STW-24** A failed start says so and offers the retry of its opening step, which continues from the preparation already made ([SP-40, SP-43](../../domain/story-play/REQUIREMENTS.md#retrying-a-step)).
- **STW-25** A start is never shown as never started. A read by client key that finds nothing shows it as not found yet, since the lost request may still commit or may never have arrived; a read that fails shows it as uncertain. In both, the record is kept, no other start can be sent from the tab, and the participant can check again or send the same recorded start again (STW-16), which can start it only once ([SP-18](../../domain/story-play/REQUIREMENTS.md#starting-a-story)).
- **STW-26** While a start is moving, its status is read at bounded, backing-off intervals, paused in a hidden tab and stopped at a final state or a failed read.
- **STW-27** The host can frame the status screen with the story once the status names it, without remounting the screen or reading again.

**First render.** Constrained by the [stack's route files](../../../.agents/rules/stack-web.md#route-files-appswebapp).

- **STW-28** The server entries read the first view for the page, or answer "not read" for any failure, so the screen reads it again in the browser; they never answer an empty view.

**Accessibility.** Constrained by [story creation, accessibility](../../../docs/product/experience/story-creation.md#accessibility) and [accessibility](../../../docs/product/policies/accessibility.md#required-behavior).

- **STW-29** Beginning a story is a native form, operable by keyboard and screen reader, with every field labelled; a long Story Prompt stays readable and editable at 320 CSS pixels wide and with enlarged text. (unverified: the 320 CSS pixel and enlarged-text layout is not checked in a browser)
- **STW-30** Status changes are announced politely and refusals and failures as alerts; an acknowledged start is never announced as a started story. (unverified: not checked with a screen reader)
- **STW-31** Controls are the design system's primitives (text area, dialog, checkbox) and a link styled as a button is the design system's button rendered as a link. (inspection) (not built: the design system offers no link form of its button; its Button rendered as a link takes the button role)

**Public surface.** The package exports TypeScript source through its export map; consumers import only these entries.

- **STW-39** `@offscreen/stories-web` exports at runtime exactly `HomeScreen`, `LaunchStatusScreen`, `MyStoriesScreen`, `NewStoryScreen` and `StoriesSkeleton`, and nothing else.
- **STW-40** `@offscreen/stories-web/server` exports at runtime exactly `fetchStoryPage` and `loadFirstStoryPage`, and nothing else.

## Invariants

- **STW-32** Opening, listing or browsing stories never starts a story or spends anything ([opening is navigation](../../../docs/product/experience/stories-home.md#invariants)).
- **STW-33** No row shows a story, draft or start that the server did not return.

## Bounds

- **Policy:** after the n-th answer, the start state is read again in 2 s × 2ⁿ, at most 15 s: `START_POLL_MS` and `START_POLL_MAX_MS` in [`src/queries.ts`](src/queries.ts). Ordinary reads use a 30 s stale time and one retry of a transient failure ([stack web](../../../.agents/rules/stack-web.md#state-and-data)).

> **Needs clarification:** how long a start may take before it is shown as taking longer than expected ([responsiveness](../../../docs/product/policies/responsiveness.md#required-behavior)).

## Not required

- Runs, tasks, presets or the Storyteller's workspace as places to visit ([stories home, not required](../../../docs/product/experience/stories-home.md#not-required)).
- A setup wizard or a generated preview to approve ([story creation, not required](../../../docs/product/experience/story-creation.md#not-required)).
- The development inspection and hold options' authority: [Story Play](../../domain/story-play/REQUIREMENTS.md#starting-a-story); this screen only offers them where the server reports the capability.
