# Reading and choosing

**Type:** experience specification. **Owns:** the screen inside a story: the current passage, its options, what the participant sees while the Storyteller works, and every state of continuing the story. **Does not own:** what holds when a story continues ([options and choices](../story/options-and-choices.md)), what rules decide ([mechanics](../story/mechanics.md)), people, places and threads shown for context ([story context](story-context.md)), history ([journal and return](journal-and-return.md)), or the visual language (`packages/web/design-system/`).

## Purpose

Inside a story, the participant reads what the Storyteller has written and steers it. The screen centers the current passage and the options actually available now; it is a story, not a console ([vision](../foundations/vision.md#the-experience-is-a-story-not-a-console)).

## Required behavior

### The current passage

- The screen shows the current published passage in full, in order, with its title if it has one, and the options that follow it, if any.
- Every current option appears exactly once, in one group the participant can reach without hunting: never hidden behind decoration, clipped by a fixed-height frame or trapped in a nested scroll. A long passage or enlarged text makes the page grow and scroll naturally.
- The participant never needs a map, character sheet, party or protagonist to understand the story, and the screen never invents one.
- Earlier passages and contextual details are reachable without competing with the current passage.

### Choosing

- An option's label names what is attempted, not a promised result. What the participant's side already knows about its cost and risk is shown with that option, without revealing what it does not know ([options and choices](../story/options-and-choices.md#options)).
- Choosing shows at once that the choice was received. The chosen option, and the others, stop looking choosable while the next passage is being written.
- Options carry no internal syntax or identifiers. There is no "Use item" or "Other…" box that sends free text into the story.
- Where a rules family is enabled, the participant can open the record of each check ([mechanics](../story/mechanics.md#what-participants-see)). Several quiet checks may be grouped for display without losing any of them.

### While the Storyteller works

- While the next passage is being written, the participant sees what the Storyteller is actually doing, such as researching the story's history, reading, drafting or revising, not a bare spinner.
- The last published passage stays readable throughout.
- Nothing is shown as happening that is not happening: no invented progress, events or fiction.

### A new passage

- When the next passage is published, the passage and its options change together.
- If the participant is reading elsewhere on the page, a discreet **Read new passage** notice appears. It never steals focus or scrolls the page by itself.

### States

These stay distinct, each with its own wording:

| State                       | What the participant sees                                                                                                                                                                                                               |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Received                    | The choice was received and the next passage is being written. It is not yet a consequence.                                                                                                                                             |
| Not accepted                | The choice was refused, for example because it is no longer allowed. Nothing changed in the story.                                                                                                                                      |
| Failed                      | Writing the next passage failed. The story is unchanged, and the participant can try the same choice again. They are told that anything the attempt used counts against their allowance.                                                                                                                             |
| Taking longer than expected | Writing is still under way past the usual time. It is not presented as failure or success.                                                                                                                                              |
| Allowance used up           | The participant's allowance, shared across all their stories, is used up (not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631)); until then, it cannot pay for the next passage. The choice is not shown as accepted; a one-time allowance is never presented as one that renews ([charges and spending](../policies/charges-and-spending.md)). |
| Writing paused              | Writing is paused for now. The story is unchanged and the participant can try the same choice again later. It says nothing about money. |
| Already writing             | Three passages of the participant are being written, so this one is not started; they wait until one is finished. It says nothing about money. (not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631)) |
| Offline                     | The connection is lost. It is not a new outcome in the story.                                                                                                                                                                           |
| Ended                       | The story has concluded with its last passage. Nothing can be chosen or read on, and the screen says the story has ended; history and the archive stay open. |
| Out of date                 | The options shown belong to a passage the story has already moved past. Choosing one does nothing; the participant is shown the current passage.                                                                                        |

- After a lost connection or an uncertain submission, the screen learns the outcome of that same choice. It never submits it again by itself, and an uncertain outcome is never shown as success.

### Presentation

- Storyhand is one stable reading and choosing surface whose atmosphere may change with the story. Whatever the world (a harbor, a cave, a ship, a galaxy), the participant recognizes the same reading roles, controls, statuses and navigation. This is judged by showing the same passage and options in five atmospheres: an ordinary life, a dark cave, a spacecraft, an abstract nonhuman story, and no art.
- Illustration, ambience and scene styling may give the story atmosphere, but never block reading or choosing. A story with no art is complete and readable.
- Media arriving late or failing never blocks the story. A late image attaches only to the passage it was made for. Media from a private story is never exposed at a public address.
- The look of a scene is the light and the colors around the page. It never changes how system status, focus or an option looks, or what they mean, and never makes words harder to read. System status is never disguised as part of the fiction.
- A story has no look of its own, because nobody knows at its start what it will become. The page has the look of its latest scene, and is neutral before the first one. A scene goes on over the passages that follow until the Storyteller gives another one or ends it; a quiet scene may have no look. (not built)
- The look belongs to its passage. The page takes it on when the reader comes to the new passage, not when that passage arrives, and an earlier passage comes back in its own. (not built)
- The Storyteller may dress an option: in one of a few colors, with a glow and with a small sign. Without such a wish an option is plain. What an option says and means, its place among the others and whether it can be chosen never depend on it, and its words alone say everything there is to know. (not built)
- A look that the Storyteller gets wrong never costs the participant the passage. What cannot be used is replaced or left out. (not built)
- The participant's own display and accessibility preferences ([settings](settings.md)) outrank the platform's look, which outranks what a passage brings: the look of its scene and of its options.
- The Storyteller never authors HTML, layout or commands: it describes a scene and never a part of the screen. A dramatic scene does not bring huge headers or a HUD, and only an option may glow; a few intentional details beat everything competing for attention.

### Illustrations

- The Storyteller may offer illustrations at places in a passage, eight at most. It writes what is to be seen together with the passage, because it knows the scene then. Most passages need none or one. (not built)
- A participant who can steer the story may ask for each offered illustration by itself. No other one is ordered with it, and none is ever made without a request. The request is refused for the same reasons a step is (allowance used up, writing paused, writing not available). (not built) A fourth picture while three of the participant's are being drawn is refused too, in words of its own. (not built, [issue 631](https://github.com/DenisSkulovic/offscreen-rpg/issues/631))
- An illustration can be asked for only where the Storyteller offered one. A passage from before keeps the one it has and cannot get a new one, because nobody wrote what is to be drawn. (not built)
- Until that is built, a passage has at most one illustration, asked for below its options, and what is to be seen is written after the request, at a cost that is part of the picture's.
- An offer is one quiet line with its title at its place in the text. Pressing it opens a frame there in the shape of the picture. That is the only thing that moves, and the reader caused it: nothing moves when a picture arrives or fails, also when it was asked for in another window. (not built)
- Asking again while an illustration is pending or shown shows that one and costs nothing. After a failure it can be asked for again, and each new try is a new press.
- While an illustration is being made, the passage says so quietly, and at the place of an offer since when, without a percentage; when it fails, it says that too, with the option to ask again where that is possible. Neither covers the passage text or the options, and neither is announced as a story event.
- An illustration that was made and could not be loaded says so and can be loaded again, which orders nothing. (not built)
- An illustration shows the place, the people and the moment of its passage, and somebody the story describes looks as described. An offer that the Storyteller gets wrong never costs the participant the passage.
- The participant's allowance bears what an illustration cost, shown or failed ([charges and spending](../policies/charges-and-spending.md#invariants)).
- An illustration is shown only to the story's current participants, and never for another passage, even if it arrives after the story has moved on. Assistive technology is told what it shows, in the Storyteller's words where there are any, and otherwise which passage it belongs to.

### Accessibility

- At narrow widths down to 320 pixels, with enlarged text, by keyboard and with reduced motion, every paragraph of the current passage and every current option is reachable, and none is clipped or omitted.
- Received, pending and settled are distinguished in what assistive technology announces. Updates are announced politely, without announcing every small change.

## Invariants

- **Reading is not steering.** Scrolling, opening contextual details or history, changing settings and moving around never continue the story, write anything or spend anything.
- **Only current options are choosable.** An option from an earlier passage is never accepted as a choice, and never appears again among current options.
- **No false success.** The screen never shows an outcome the story has not published.

## Not required

- A chat log or command console.
- A fixed number of options, or one fixed layout such as a book.
- A terminal client. It is a possible later mode; the first iteration is the web product.

> **Needs clarification:** whether participants will be able to use a terminal client, and when.
