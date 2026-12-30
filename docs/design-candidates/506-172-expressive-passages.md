# Scenes with a look, options with a tone, and pictures the Storyteller offers

**Design candidate** for [#506](https://github.com/DenisSkulovic/offscreen-rpg/issues/506) and [#172](https://github.com/DenisSkulovic/offscreen-rpg/issues/172), with #391 and #393. Baseline: `f73d5ad0674a9d7d7bc9f83372c155828a89026d`. It is no requirement until the owner approves it; then its statements go into the requirement sets of section 9 and this file is not merged. Nothing here permits spending.

## 1. What the owner wants

- The page takes on the scene of the passage: a cave, a snowfield and a kitchen feel different. An earlier passage comes back in its own look.
- **A story has no look of its own.** Nobody knows at its start what it will become. It wears the look of its latest scene, and is neutral before the first one.
- **The Storyteller may dress an option:** red and menacing, warm, calm, glowing. Without a wish of its own, an option is a plain button. The product rules that forbid this change.
- The Storyteller offers pictures at places in the text and writes what is to be drawn. Each is made only when somebody asks for it.
- **The system is not brittle.** What a model sends is tidied and used. Only a fault that leaves no usable passage is given back to the model to correct.
- Changes reach a running system as if people and their data were in it.

Storyhand keeps its reading order, controls, focus and system messages in every scene. The Storyteller describes a scene and never a part of our screen.

## 2. Three increments

| | Increment | Needs | Value by itself |
| --- | --- | --- | --- |
| A | Words are tidied, not refused | nothing | Fewer lost and repeated passages, today |
| B | The look of scenes and options (#506) | A | The story page stops being a grey form |
| C | Pictures (#172, #391, #393) | A, B, and the package `@offscreen/illustrations` of #192 | Several pictures at their places, without a second text call |

B does not wait for #192. C uses the page of B.

## 3. Increment A: tidy, use, and refuse only what cannot be used

**The fault today.** `unstorableText` refuses a passage because its title holds a NUL character. Half of a broken character pair passes that check, and then PostgreSQL refuses the seal (`invalid input syntax for type json`, tried on 18). Chinese, Hebrew or emoji are ordinary text and were never a problem.

| What arrives | What happens |
| --- | --- |
| NUL in a title, an option or the passage given as text | Removed |
| Half of a character pair there | Replaced by U+FFFD, as `String.toWellFormed` does |
| A title longer than its bound | Cut at a character, after the two rows above |
| A title that is blank after that | The passage has no title |
| Such characters in a path of a file or document | Refused as today: a path is an address, and a changed one names another document |
| An empty passage, no or too many options, an empty or too long option, a wrong Library change | Refused as today, naming each problem, and the model corrects it |

Tidying is one pure step before every other check. What is sealed is what was checked, so publication never meets such a character. A file of the workspace is checked when it is written, as today.

## 4. Increment B: the look

### What the Storyteller may say

Two optional fields of the passage's `submit`; a setup has neither.

```json
{
  "options": [
    { "label": "Draw your blade", "style": { "tone": "red", "glow": true, "symbol": "combat" } },
    { "label": "Step back and listen" }
  ],
  "scene": { "base": "#18232c", "second": "#49535c", "light": "#c79b62", "direction": "above", "spread": "focused", "haze": "faint", "texture": "rough" }
}
```

| Field | Values | Drawn as |
| --- | --- | --- |
| `scene` | left out: the last scene goes on. `"neutral"`: no scene. An object: a new one | |
| `base`, `second` | `#RRGGBB` | The two colors of the surroundings |
| `light`, `direction`, `spread` | `#RRGGBB`; above, below, left, right, around; soft, focused | The color of a light, where it comes from, how wide it falls |
| `haze` | none, faint, dense | A veil over the surroundings |
| `texture` | smooth, grainy, rough, organic | A still pattern over them |
| `tone` | plain, red, amber, green, teal, blue, violet | The color of the option's border, surface and symbol |
| `glow` | true, false | A soft light around the option |
| `symbol` | none, combat, talk, trade, travel, search, mystery, rest, craft | A small sign before its words |

Every value has one visible effect. Brightness and saturation are not separate values, because the colors carry both and could contradict them.

### How a wrong value is taken

The model is told the exact shape, and anything is accepted in its place (the [experiment](#8-experiment)). An unknown field in an option is dropped, so a `tone` written beside the label costs the tone and not the passage. Each value is then read by itself: an unknown word becomes the first of its list, a missing color takes the `base`, a missing `base` takes another given color. A scene without one usable color changes nothing, so the last one goes on. The number of values that were replaced is recorded on the attempt's trace, without the values, so that a Storyteller that keeps getting it wrong is seen.

### What is kept

- `story_passage.scene`, a nullable JSON value with a format number, written in the publishing transaction. It holds the **resolved** look: what the passage changed, or a copy of the passage before it. So a passage is drawn from its own row. Null is neutral, and so is every passage written before.
- An option's `style` stands in the option, in `story_passage.options`. Nothing points from a list of styles to an option, so none can point at the wrong one.
- The sealed proposal holds what was asked for: keep, neutral or a scene. Resolving it happens under the story's lock, where the passage before is known.
- A stored scene or style that a reader does not know is drawn as neutral or plain, never as a failure.
- The briefing of the next passage names the current scene in one line, so that the Storyteller can keep it or change it. Its size is fixed and counted with the briefing's own words (SP-231).
- An erasure empties the scene with the title and the options, and the database guard of migration 0055 is widened to it.

### How it is drawn

- **The surroundings.** The page of the story lies on a stage. Only the stage takes the scene, through the ambience tokens of DS-15, which no component reads. **The words, the options and every message stand on the page's own opaque surface, so no scene can make them unreadable.** That holds by construction and not by judging colors.
- **The options.** The design system gets named tones and a glow for a button. Each tone is our own set of colors for light, dark and high contrast, tested for contrast. The Storyteller picks a name, never a color of a control. The focus ring, the disabled and the waiting state stay the platform's, and a tone never marks a status, an error or a danger to money or data. The symbol is hidden from assistive technology, because the words say everything.
- **What a person needs wins.** Forced colors and no-art show plain options and no surroundings. High contrast keeps the tone's border and drops the glow. The change between scenes fades for 400 ms, only in the surroundings; with reduced motion it is immediate. Nothing else moves by itself.
- **Which look.** The current page shows the look of the latest passage and changes when the reader opens the new one, not when it arrives. A past passage shows its own, its options with their tones but not as buttons. While a passage is written, the last look stays.

The look of the story in focus on My stories stays in #506 as a later part.

## 5. Increment C: pictures

### What the Storyteller may say

```json
"pictures": [{ "afterParagraph": 1, "title": "The gates at dawn", "description": "Stone gates open before a waiting army.", "prompt": "Wide view of weathered stone gates opening at dawn, cold mist, slate blue and amber light, no lettering.", "shape": "landscape" }]
```

The field is offered only where the story's mode has a picture generator. So a live story spends no words on pictures before #392. At most eight are kept; the model is told that most passages need none or one, and that a prompt is one to three sentences.

| What arrives | What happens |
| --- | --- |
| No usable `prompt` | That picture is left out; there is nothing to draw |
| A `prompt` over 2,000 bytes, or with control characters | Fitted by `fitPrompt` of Images, which exists (PIX-27) |
| No title, or no description | Each stands in for the other; without both, "Picture" |
| A title or description over its bound (120, 500) | Cut at a character |
| A place that is no number or lies outside the text | The nearest end of the text |
| An unknown shape | Landscape |
| More than eight | The first eight usable ones |

Eight prompts at their bound are about 5,000 tokens, of 200,000 for an attempt (SP-197) and of what the route allows for one answer: 65,536 on the scripted route, but 8,192 on the live route set up for local use. An answer cut off there ends the attempt (a recorded defect of SP-46), so that limit is raised before live stories get the field in #392.

A paragraph is what the page draws as one: today's `paragraphsOf` moves from the web package into the shared schemas of Story Play, so that both count alike.

### What is kept

| Table of `@offscreen/illustrations` | Change |
| --- | --- |
| `story_illustration_offer`, new | Story, passage and number 1 to 8 (the key), place, shape, title, description, prompt. Written once with its passage. A picture from before has a row without place, shape and prompt: it stands after the text and cannot be asked for again |
| `story_illustration` | Gets the number of its offer. One attempt per offer may be pending or shown, held by a unique index and the story's lock |

The words stand in the row and go with it: an erasure already deletes the story's illustration rows, and now the offers too. A second store for them would add a dependency and protect nothing more.

`model_image_job` gets the width and height that were asked for, with 1024 by 768 as the value of all rows until now.

### Asking for a picture

`{ storyId, passage, offer, lastAttempt, maximum }`. `lastAttempt` is the attempt the reader saw, or null. It is the only guard, and it is enough. In the one transaction, under the payer's and then the story's lock, as today:

1. The story is live, the actor may play, the passage is published, the offer exists and has a prompt. Else `not_found`.
2. An attempt that is pending or shown is the answer, and nothing is opened. This is also what a repeated request gets.
3. The latest attempt is not `lastAttempt`: `out_of_date`, a refusal that exists and proves that nothing was started, and the page reads the story again. This stops a late or repeated request from paying for a second try.
4. The price is checked, and the Usage operation, the job and the attempt are opened together, or none of them.

An answer that was lost needs no record in the browser: the next read of the story shows whether the attempt exists. A new try after a failure is always a new click. An attempt whose sending is unknown costs its quote and has failed (SP-215); it is never sent again by itself.

### Drawing it

- The image job asks for its words as today (IMJ-21), outside any transaction, and gets the stored prompt. **The text call that described a scene, its price and its settings go away.** The job stores no prompt (IMJ-22).
- Shapes: landscape 1024x768, portrait 768x1024, square 992x992. Each counts as one megapixel in today's price rule, so all cost the same. 1024x1024 would count as two.
- Authorization is asked again before the send, as today. The terms of 2026-12-28 stay: only a supplier's host that keeps nothing.

### Reading and showing it

- A passage's view lists its pictures in the order of the text: number, place, title, description, shape, state, the attempt last seen, and for somebody who may ask, the maximum. Never the prompt. Somebody who may only read gets the pictures that are pending or shown.
- The state is one of offered, pending, shown, failed, as the attempt's row has it today. A pending picture says how long ago it was asked for, from the server's time. There is no percentage and no "queued" or "drawing", because no supplier gives the first and Image Jobs tells no consumer the others. When a supplier is chosen that reports real progress, Image Jobs can offer it (#261).
- **An offer is one quiet line with its title at its place.** Pressing it opens a frame of the picture's shape there. That is the only movement, and the reader caused it. Whatever happens later stays inside the frame.
- When the picture was asked for elsewhere, the line only changes its words ("being drawn", "ready") and keeps its height. The frame opens when the reader presses it, or at the next visit.
- A picture that failed says so in its frame and can be asked for again, unless it is one from before without a prompt. A picture that did not load can be loaded again, which orders nothing.
- The journal says how many pictures a passage has. It loads none.
- With no-art, offers and pictures are not shown. A job that runs goes on.
- The image is read at an address with the number of its offer. The checks, the tag and the 304 answer of API-79, API-87 and API-111 to API-113 stay.

## 6. Who owns what

| Responsibility | Owner | Covered by | Not placed in, and why |
| --- | --- | --- | --- |
| Tidying the words of a proposal | Story Play | Owns what may be published | Agents: it would change what a tool of any product is given |
| The words of a scene and of an option's style, reading and resolving them | Story Play | Facts of a passage and its options | Design system: it knows no story. A package of its own: one consumer |
| Drawing a scene on the stage | Story Play Web | Owns the story's page | Design system: it only offers the ambience tokens |
| Tones and glow of a button, with their contrast | Design system | Owns colors and controls | Story Play Web: a second place for colors of controls |
| What a paragraph is | Story Play, shared schemas | The text of a passage | Illustrations: it only receives a count |
| What a usable picture offer is, and keeping it | Illustrations | Owns a passage's illustrations (#192) | Story Play: it would keep two owners of one thing |
| The shape of an offer as pixels | Illustrations | the same | Image Jobs: it knows sizes, not shapes |
| Bounds of a prompt | Images | PIX-20, PIX-27, PIX-34, unchanged | |
| The size and price of a job | Image Jobs | IMJ-1, IMJ-4, IMJ-86 | Illustrations: the next consumer would copy it |

**Dependencies.** Story Play uses Illustrations, never the reverse. As approved in #192 on 2026-12-28, an illustration refers to the story by a foreign key, and Story Play checks the passage under the story's lock. Illustrations needs no new package.

**Services.**

| Package | Service | Change |
| --- | --- | --- |
| Story Play | `SubmissionCheckService` | Tidies first; reads scene and styles; asks Illustrations to read the offers |
| | `PublishedPassageService`, new, `writing/publication/` | What a publication writes and what is read of it: a passage's text, row, look and offers, a setup's row, and the passage that a tool reads. It refuses an erased story first. Dependencies: `records`, `texts`, `offers`, `access` |
| | `PublicationService` | Publishes what was sealed: `attempts`, `records` (the sealed attempt), `submission`, `changes`, `access`, `passages`. That is six as today: `texts` goes and `passages` comes |
| | `BriefingService`, `StoryReadingService` | Name and give out the look |
| | `IllustrationService` | The request names the offer and the last attempt |
| | `IllustrationDescriptionService` | Deleted |
| Illustrations | `IllustrationOfferService`, new, `offers/` | Reads what the model offered, saves it with the passage, lists it, gives the prompt |
| | `IllustrationRecordsService`, `IllustrationJobService` | By offer in place of by passage |

No other folder is added on the server. In `packages/web/story-play` the stage and the pictures are components of the existing folder.

**What reaches outside a package, for the owner's approval:** the fields of `submit`; the fields of a passage's view; the address and the request of a picture; the new table and columns; the tones of the design system; the size in Image Jobs.

## 7. Reaching a running system

Old and new pods run side by side during a rollout (WL-3), and a Temporal run stays on the Worker version that began it. So each increment teaches every version to read before one writes. A release is taken back by one step at most.

| Release | Holds | Taking it back |
| --- | --- | --- |
| A | Tidying. A sealed proposal keeps its form | Free |
| B1 | The nullable column and the wider guard. Server and browser read, write and show a scene and a style, also of a sealed proposal. **Only the Storyteller is not told yet** | Free: nothing used it |
| B2 | The Storyteller is told | To B1, which shows and publishes all looks. With nothing new said, the last look goes on |
| C1 | Everything of section 5 beside what there is today, **except that the Storyteller is not told**: the offers table, the nullable offer number with its unique index, the size of a job with its default, the list of pictures in a view, the request and the address by offer, and the stored prompt. A passage without written offers is served as today; the request by passage is refused with `not_found` where offers were written | Free: nothing used it |
| C2 | The Storyteller is told. The unique index of one picture per passage now binds only attempts without an offer number. A passage without written offers no longer offers a picture | To C1, which serves all pictures and requests by offer. New passages have no offers |
| C3 | A migration gives each picture from before its offer row and number. The description call with its settings, statements and tests goes, and so do the request and the address by passage | To C2, which shows such a picture from its offer row |
| C4 | A migration only: gives what C2 still wrote while C3 rolled out its offer row and number, by the rule of C3, and makes the number required | To C3 |

**Two neighbours side by side,** in a rollout or after a step back:

| | A page of the older with a server of the newer | A page of the newer with a server of the older | A picture ordered by one and drawn by the other |
| --- | --- | --- | --- |
| before C1, C1 | The view and the request are today's, because no passage has written offers | The same: the page asks by passage where the view has no list | Described, as today |
| C1, C2 | The page shows the list and asks by offer; a button by passage that is still on a screen is answered as today | The same page code and the same view | An offer with a prompt: the prompt is sent. Without a number: described |
| C2, C3 | A button by passage has not been offered since C2; one left on a screen for that long gets `not_found`, and the page reads again | The page asks only by offer, which C2 serves | With a prompt: sent. Without one: C3 releases the job unsent, nothing is charged and the picture shows as failed (IMJ-23). It can no longer be asked for |

- **B2, C2, C3 and C4 are deployed only after the release before them runs everywhere,** and C3 at least 20 minutes after C2, which is the longest life of a job (IMJ-89). Their pull requests say so.
- **The amount follows the way it was asked for:** by offer it is the image's, by passage the image's and the description's, until C3.
- A browser page opened before B1 or C1 and still open cannot read a passage with a look or a list. It says that something went wrong, and loading it again helps.
- **What is lost for good:** a passage without a written offer cannot get a picture after C2. That is every passage from before, unless it has one.
- **The backfill** of C3 makes one row for each passage that had a picture, and leaves attempts, jobs, digests, dates and Usage records as they are but for the new number. It runs in the migration's transaction when there are at most 100,000, and stops with the count when there are more, because then it has to be done in bounded steps. An attempt without its story or passage stops it as well, naming ids only.
- Before C3 is deployed anywhere, the counts of that database are read and written into the pull request. The local database was not running when this was written, so its counts are not known.
- Temporal: no call is added, removed or reordered in a Workflow. What the Activities `submit` and `attemptToolCall` return keeps its form.

## 8. Experiment

[`art-prototype.spec.ts.txt`](art-prototype.spec.ts.txt), run on 2026-12-30 as a unit spec in `packages/domain/story-play/src/writing/publication/`: 13 of 13 passed. No provider was called. It is a sketch to answer one question, not code to copy.

- **Told exactly.** A field declared as `z.unknown()` with the JSON Schema of the strict shape as its metadata reaches the provider's request with every list of values. It was read from the bytes that Models prepares. The fields are not required.
- **Taken loosely.** Through the real tool binding, a passage was sealed with a number for the scene, null, unknown words, extra and misplaced fields, one color, no usable color, NUL and half characters, Chinese, a title of 5,000 characters, forty pictures and a prompt of 15,000 bytes.
- **Still strict where it matters.** Without a usable list of options the submission was refused as correctable.
- **Its limit.** An unknown field at the top of the submission is still refused, because Agents takes only strict objects there, for every tool. So is an answer that is no JSON at all or is over 256 KiB. The model is told and tries again, as today, and that try is paid for. The sketch seals into memory; PostgreSQL's refusal of both kinds of character was tried apart from it. Whether real models fill the fields well is not known; it needs paid calls, which are not permitted.

## 9. Requirements that change

New numbers are given when the statements are written.

| Set | Change |
| --- | --- |
| [Reading and choosing](https://github.com/DenisSkulovic/offscreen-rpg/blob/main/docs/product/experience/reading-and-choosing.md#presentation), presentation | "Scene styling never changes how ... options look": the scene does not, the Storyteller may style an option, and its meaning, order and availability never depend on it. "A story's look is persistent": becomes "a story has no look of its own; the page has the look of its latest scene". The order of precedence loses the story's look. "Glowing borders" are no longer forbidden for an option; huge headers and a HUD are |
| The same page, illustrations | Several pictures in a passage, at places the Storyteller chose; each asked for by itself; written with the passage and not afterwards; where they stand and what may move. **"Any published passage" ends:** a picture can be asked for where the Storyteller offered one, and a passage from before keeps what it has. Who may ask, what bears the cost and who sees them: unchanged |
| [Journal](https://github.com/DenisSkulovic/offscreen-rpg/blob/main/docs/product/experience/journal-and-return.md#the-journal) | A past passage in its own look; the number of its pictures |
| [Settings](https://github.com/DenisSkulovic/offscreen-rpg/blob/main/docs/product/experience/settings.md#personal-settings) | No-art also means plain options and no offers |
| [Privacy](https://github.com/DenisSkulovic/offscreen-rpg/blob/main/docs/system/privacy-and-data-lifecycle.md#erasure) | Erasure reaches scenes and offers in place of descriptions. The open question about sending to a supplier is answered by the decisions of 2026-12-28 |
| Story Play | SP-61, SP-62, SP-292, SP-193 (tidying, new fields); SP-53, SP-231 (briefing); SP-80 to SP-84, SP-95 (publishing, reading); SP-318, SP-345 (erasure); the table of refusals (`out_of_date` also for a picture). SP-208 to SP-219, SP-240, SP-309 to SP-313, SP-338, SP-339, SP-347, SP-349: by offer, most of them moving with #192. **SP-350 to SP-357 are deleted** |
| Illustrations (made by #192) | Offers, the guard of a request, shapes, the state of a picture, the backfill |
| Image Jobs | IMJ-1, IMJ-4, IMJ-86: the size is the consumer's, within PIX-58. IMJ-21 to IMJ-23 stay |
| Story Play Web | SPW-39, SPW-57 (look), SPW-45 to SPW-48, SPW-54, SPW-74 to SPW-76, SPW-84 (pictures), SPW-P8 ("any published passage"), the options, the journal |
| Design system | DS-P4 and DS-15: a control changes its look only by a named tone. DS-12: a control that only orders art may be left out with it. New: the tones and their contrast |
| API | API-31 (what identifies a picture's request), API-32 (a repeat after the picture failed answers `out_of_date`, no longer a new one), API-79, API-87, API-111 to API-113 (its address), `openapi.json` |
| Worker | The settings of the description go |
| [Information view](https://github.com/DenisSkulovic/offscreen-rpg/blob/main/docs/architecture/information.md) | The new table and its owner |

Unchanged and still binding: charges and spending, financial integrity, accessibility, security boundaries, and what #307 gave. The defects of #233 to #235 are open in Image Jobs and Images and are repaired before #392.

## 10. How it is proven

Whoever builds a part writes and owns its tests, first, and they pass in the CI of its pull request. All run without a provider, on the existing test setups. The scripted generator can already lose an answer, fail, be flagged, take any time and give a broken image (`ScriptedImageScript`).

| Claim | Level and place | Also shown to fail or be refused |
| --- | --- | --- |
| Tidying | unit, Story Play; integration: a sealed and published passage with broken characters | a broken path; an empty passage |
| The model is told each value | unit, from the request's bytes (`model-tools.ts`) | a setup has no such field; no generator, no `pictures` |
| Wrong values never cost a passage | unit, the cases of the experiment | options missing: refused |
| Keep, neutral and change; an old passage comes back in its look | unit; integration on PostgreSQL | a repeated publication; an unknown stored format |
| Look, text, Library and offers are published together | integration, with a fault after each write | nothing is left |
| No scene or tone hurts reading | unit: contrast of every tone in each scheme. Browser: 320 px, text at 200%, forced colors, reduced motion, keyboard, right to left, with the extremes of the scene | |
| One payment for each click | integration: two requests at once, the same one again, a late first request after a failure, an old `lastAttempt`, two offers side by side | allowance used up, price changed, no right to play, erased story, foreign story: nothing opened |
| Size and price | unit and integration, Image Jobs: three shapes from quote to send | a size outside PIX-58 |
| States, frame, reload | component tests with the states given; the browser journey with the scripted generator; its failures in integration, by its script | a failed load orders nothing |
| Who may see what | integration through the API: number of another passage, story or account, a removed member, 304 after losing access | never a prompt in a view, a log or a trace |
| Migrations | migration tests with rows: shown, failed several times, pending, erased, none | an attempt without its passage stops it, and nothing has changed |
| Each release beside the one before | integration, each row of the table in section 7: rows, sealed proposals, views and jobs as the neighbour leaves them. Owner: whoever builds the later release | a view of the later release in the page code of the earlier one |
| It feels right | the owner looks at a cave, a snowfield, a kitchen and a quiet scene, with scripted stories | NOT RUN until B2 |

## 11. Alternatives, and what could change

- **Named moods in place of colors** ("cave", "storm"): simpler, and safe. Rejected, because every story outside the list would look alike.
- **The same picture description written later, as today:** cheaper for passages where nobody wants a picture. Rejected by the owner; the Storyteller knows the scene while writing it, and a click then costs only the picture.
- **A key made by the browser for each request:** rejected, because under the story's lock the last attempt already stops every second payment.
- **One envelope for all art with a list of styles by option number:** rejected, because a number can point at no option.
- **What if** the page is redesigned? Stored looks name no part of it. **What if** a scene is to have weather or sound? One more optional value; older readers ignore it. **What if** a picture is to follow the look of the page? The Storyteller writes both in the same answer. **What if** a supplier reports real progress? One more state in Image Jobs.
- **Size,** estimated: A about 60 lines of code. B about 700 on top of 3,700 in the story's web package, 4,600 in the design system and 12,200 in Story Play. C about 900 new, and about 350 deleted with the description. Tests about twice that. Growth comes from new behavior; nothing is kept beside what it replaces after C3.
- **Watch for:** tones used so often that they mean nothing, which is a matter of the Storyteller's instructions; and scenes that change with every passage. Both are looked at in B2 before more is built.

## 12. Self-review

Checked: one owner for each responsibility; each replaced rule named with its new meaning; the order tidy, check, seal; two requests at once, a repeat and a late first request; a page, a server and a job of each pair of neighbouring releases; an erasure before, during and after publication. Reviews DR1 to DR3 stand on #172, and their findings are settled in the text above.

Not verified: that the releases run beside each other, the counts of any real database, how real models use the fields, and how it looks. No Critical or High finding is known to be open.
