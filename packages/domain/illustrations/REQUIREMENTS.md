# packages/domain/illustrations requirements

- **ID prefix:** `IL`
- **Kind:** server package
- **Owns:** the illustrations of a published passage: what the Storyteller offered to have drawn, and for each illustration its record and state, its price, its funded image job, what that job is answered and what its end makes of the illustration, the read of its image, its erasure, and which generator draws.
- **Does not own:** who may ask, who pays, the story's lock, what a passage says, what the Storyteller is told of pictures, the description of a scene for a picture that is asked for by passage, the refusal told to a participant, when a job is started and announced ([Story Play](../story-play/REQUIREMENTS.md#illustrations)); the image job ([Image Jobs](../../ai/image-jobs/REQUIREMENTS.md)); the generator ([Images](../../ai/images/REQUIREMENTS.md)); money ([Usage](../../commerce/usage/REQUIREMENTS.md)); a story's identity ([Stories](../stories/REQUIREMENTS.md)); screens ([Story Play Web](../../web/story-play/REQUIREMENTS.md)).

## Purpose

Illustrations gives a published passage its pictures, each paid for before it is made, so that the rules of pictures have an owner of their own and not the rules of playing.
Consumers: `@offscreen/story-play` (what a passage offers, a participant's requests and reads, the answers to the image job, erasure and recovery) and `tools/db-migrations` (`./db`).

## Promises

- **IL-P1** **One picture for one wish.** However often and from wherever a picture is asked for, there is one of it under way or shown, and one order for it. A passage has one picture today; that each picture which the Storyteller offers can be asked for by itself is not built yet.
  For: [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations), [Story Play](../story-play/REQUIREMENTS.md) (SP-208).
- **IL-P2** **No picture without its money.** A picture is ordered only when the money for it, a description that has to be written first included, is held, and what it cost is paid also when it is of no use.
  For: [charges and spending](../../../docs/product/policies/charges-and-spending.md#invariants), [financial integrity](../../../docs/system/financial-integrity.md#invariants), [Story Play](../story-play/REQUIREMENTS.md) (SP-212).
- **IL-P3** **The reader is told what is true of a picture.** It is shown only with the passage it was made for and only when it is whole and accounted for, and one that will not come is said to have failed.
  For: [states](../../../docs/product/experience/reading-and-choosing.md#states), [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations), [Story Play](../story-play/REQUIREMENTS.md) (SP-213, SP-217).
- **IL-P4** **Erasure reaches every picture.** Once a story is erased, none of its pictures is shown, made or kept, and no words of what was to be drawn.
  For: [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure), [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted).
- **IL-P5** **Only a developer's installation draws, and only invented pictures.** Where real participants play, no passage is sent to a supplier of pictures.
  For: [scripted and live are separate](../../../docs/system/financial-integrity.md#required-behavior), [privacy and data](../../../docs/product/policies/privacy-and-data.md), [Story Play](../story-play/REQUIREMENTS.md) (SP-309).
- **IL-P6** **The story decides what happens to its picture.** Whether the work may go on is asked of the story, and so is what is to be drawn where nobody wrote that with the passage. Nothing else of a story is known here.
  For: [Story Play](../story-play/REQUIREMENTS.md) (SP-214, SP-313).
- **IL-P7** **A picture that is offered badly costs no passage.** What the Storyteller offers is used as far as it can be, and what cannot be drawn is left out. That is not built yet.
  For: [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations), [Story Play](../story-play/REQUIREMENTS.md) (SP-417).

## Interface

### Offers

| Name                                                                                                | Kind     | Statements                   |
| --------------------------------------------------------------------------------------------------- | -------- | ---------------------------- |
| `.`: `createIllustrationServices`, whose `records` opens, finds, reads and erases                   | function | IL-1 to IL-6, IL-28 to IL-37 |
| `.`: `createIllustrationServices`, whose `offers` reads and saves what a passage offers (not built) | function | IL-22 to IL-27               |
| `.`: `createIllustrationJobConsumer`, from the story's answers and the describer                    | function | IL-7 to IL-10, IL-32         |
| `.`: `createIllustrationGenerators`                                                                 | function | IL-13, IL-14                 |
| `.`: `IllustratedStory`, `PassageDescriber`: what a consumer supplies                               | types    | IL-7, IL-8                   |
| `.`: `IllustrationOpening`, `IllustrationRead`: what is answered                                    | types    | IL-4, IL-6                   |
| `./db`: `storyIllustration`                                                                         | tables   | IL-15, IL-16                 |
| `./db`: `storyIllustrationOffer` (not built)                                                        | table    | IL-44                        |
| `./schemas`, safe in a browser: `illustrationSchema`, `Illustration`                                | schema   | IL-5, IL-19                  |
| `./schemas`, safe in a browser: the shape of an offered picture as it is read (not built)           | schema   | IL-33, IL-34                 |

### Errors

A refusal is a value, `{ refused }`; the last row is thrown. The two rows of an offer are not built.

| Error                                 | Means                                                       | What changed          | Statements   |
| ------------------------------------- | ----------------------------------------------------------- | --------------------- | ------------ |
| `no_generator`                        | The mode has no picture to offer                            | Nothing               | IL-2         |
| `not_funded`, with Usage's code       | Usage refused the operation                                 | The caller rolls back | IL-47        |
| `not_found` for an offer              | There is no such offer, or nobody wrote what is to be drawn | Nothing               | IL-30, IL-37 |
| `out_of_date` for an offer            | Another attempt was made than the one the reader saw last   | Nothing               | IL-29        |
| `not_found` from a read of an image   | The job has no image to give                                | Nothing: a read       | IL-6         |
| `unavailable` from a read of an image | The image cannot be read for now                            | Nothing: a read       | IL-6         |
| `unexpected operation outcome`        | Usage answered neither an opened operation nor a no         | The caller rolls back | IL-3         |

### Configuration

None: the package reads no setting; a consumer passes the database, the clock, the writer routes, Usage's operations and Image Jobs' records, and names the deployment to the generators.

## Required behavior

Constrained by [financial integrity](../../../docs/system/financial-integrity.md#required-behavior) and [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure). The generator is [Images](../../ai/images/REQUIREMENTS.md); the image job is [Image Jobs'](../../ai/image-jobs/REQUIREMENTS.md#required-behavior).

### What the Storyteller offers

An **offer** is a picture that the Storyteller proposes with a passage; it is made only when somebody asks for it.
It has these values, and each is read by itself.

| Value         | May be                                                                                                  | Anything else becomes                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `place`       | A whole number from 0, before the text, to the number of its paragraphs: the paragraph it stands behind | The nearest end; a fraction loses what follows the point; no number: the end             |
| `shape`       | `landscape`, `portrait`, `square`                                                                       | `landscape`                                                                              |
| `title`       | 1 to 120 characters                                                                                     | IL-25                                                                                    |
| `description` | 1 to 500 characters: what is to be seen, for whoever does not see it                                    | IL-25                                                                                    |
| `prompt`      | 1 to 2,000 bytes: what is to be drawn                                                                   | Fitted ([PIX-27](../../ai/images/REQUIREMENTS.md#required-behavior)); without one: IL-23 |

- **IL-22** `offers` reads anything that is given as a passage's pictures, with the number of its paragraphs, as the table says, and refuses nothing.
  What has another form than a list gives no offer, and unknown fields are left out. (not built) (for IL-P7)
- **IL-23** A picture without a prompt, or whose prompt is blank after it was fitted, is left out, because there is nothing to draw. (not built) (for IL-P7)
- **IL-24** The first eight usable pictures become offers, numbered from 1 in the order they were given; the others are left out. (not built)
  Without it, a passage could be buried under offers. (for IL-P7)
- **IL-25** A title and a description lose every NUL character; in them and in a prompt, half of a character pair becomes U+FFFD, before anything is cut.
  A title or a description that is missing or blank becomes the other, cut to its own bound; without both, each is "Picture". (not built) (for IL-P7)
- **IL-26** The offers of a passage are saved together in the caller's transaction, once, and never changed afterwards. (not built)
  Without it, a reader could order another picture than the one they read about. (for IL-P1, IL-P3)
- **IL-27** A landscape is asked for as 1,024 by 768 pixels, a portrait as 768 by 1,024 and a square as 992 by 992.
  Each counts as one megapixel, so all cost the same. (not built)
  Without it, the shape that the Storyteller chooses could double what a click costs. (for IL-P2)

### Asking for an offer

- **IL-28** An offer has at most one live illustration, whatever the other offers of its passage have.
  A request while one is pending or shown gives that one and opens nothing, whichever attempt it names. (not built) (for IL-P1)
- **IL-29** When the latest attempt at an offer is not the one that the request names (none, for a first request), the answer is `out_of_date` and nothing is opened. (not built)
  Without it, a request that arrives late or twice could pay for a second attempt after the first one failed. (for IL-P1, IL-P2)
- **IL-30** A request for an offer that the passage does not have, or that has no prompt, is answered `not_found`, and nothing is opened. (not built) (for IL-P3)
- **IL-31** For an offer, the operation holds the quote of an image of the offer's shape and nothing else, for one attempt. (not built) (for IL-P2)
- **IL-32** Where the offer of an illustration has a prompt, the generator is asked for exactly that, and no text model is called. (not built)
  Without it, the picture would show something else than its description says. (for IL-P2, IL-P3)

### Opening

- **IL-1** A passage without offers has at most one live illustration, pending or shown; asking again gives that one and opens nothing.
  A failed one is not live, and asking again makes a new one. (for IL-P1)
- **IL-2** The story's mode decides the generator and the writer route.
  A mode without a generator is answered `no_generator` with nothing opened, and no other takes its place; so is one without a description cap above zero, for a request by passage. (for IL-P2)
- **IL-3** Opening makes, in the caller's finance transaction, one funded operation with a deadline, the image job ([IMJ-1](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)) and the illustration's record. (for IL-P1, IL-P2)
- **IL-4** For a request by passage the operation has four attempts and holds the image's quote and, on the writer's route, the description cap: both or neither.
  Without it, a picture could be described and then refused money. (for IL-P2)
- **IL-47** When Usage refuses the operation, the answer is `not_funded` with its code, and no job or record is opened. (for IL-P2)
- **IL-21** Only the description is paid from its amount; what it does not use is released when the operation closes. (for IL-P2)

### What a passage shows

- **IL-5** Where the mode has a generator, the illustration of a passage without offers is answered pending, or shown with its size, and with a description cap also none or failed.
  Otherwise nothing is answered. (for IL-P3)
- **IL-6** The image that is read is that of the job of the shown illustration that was asked for, with its recorded digest.
  While it cannot be read for now ([IMJ-56](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)) the answer is `unavailable`, never `not_found`. (for IL-P3)

- **IL-33** The pictures of a passage with offers are answered in the order of the text, those of one place by their numbers: number, place, title, description, shape and state, which is offered, pending, shown or failed; also the latest attempt, and whether one can be asked for now (IL-49).
  No prompt is answered. (not built) (for IL-P3)
- **IL-49** A picture can be asked for now when the story's mode has a generator, the offer has a prompt, and none of its illustrations is pending or shown. (not built)
  Without it, a page would show a control whose request is refused. (for IL-P3)
- **IL-39** An offer without a place, a shape and words is answered behind the text, as a landscape, without a title or a description, with the state and image of its illustrations. (not built)
  Without it, C2 could not read what the migration of C3 made. (for IL-P3)
- **IL-34** A pending picture is answered with how long ago it was asked for, by the clock of the server. (not built)
  Without it, a wrong clock in the reader's device would tell a wrong wait. (for IL-P3)
- **IL-35** For the passages of a page of the journal, one read answers how many shown illustrations each passage with offers has. (not built)
  Without it, the page would need a read for each passage. (for IL-P3)

### The job

- **IL-7** When the job's record is gone, the job is told `gone` and the story is asked nothing; otherwise the job takes the story's lock and gets the story's answer whether it may go on. (for IL-P4, IL-P6)
- **IL-8** Where an illustration has no stored prompt, the generator is asked for what the story's describer gives for the passage's scene, and the call for it is admitted only while the job may go on.
  Without a scene or a description, no image is asked for and the illustration fails. (for IL-P3, IL-P6)
- **IL-9** A job that ends without an image makes its illustration failed, with the job's reason ([IMJ-50](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)); one whose submission has an unknown outcome costs its quote. (for IL-P2, IL-P3)
- **IL-10** An illustration is shown only when its story is live, Usage reports the delivery clear, and the stored image is recorded ([IMJ-44, IMJ-45](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)); otherwise it fails, and its operation is closed as failed.
  Nothing of it is written after an erasure. (for IL-P3, IL-P4)
- **IL-11** A pending job is started again under its illustration's id, oldest first, up to the caller's row limit.
  Without it, a start that was lost could not be made good. (for IL-P3)

### Erasure

- **IL-12** In the caller's transaction, erasing a story's illustrations deletes its records and hands their images over to be deleted ([IMJ-57](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)).
  A job under way ends as `gone` and closes its operation. (for IL-P2, IL-P4)

- **IL-36** Erasing a story's illustrations also deletes every offer of the story, in the same transaction and after the illustrations that name them (IL-45). (not built)
  Without it, the words of what was to be drawn would outlive the story. (for IL-P4)

### From one picture to offered ones

The offers come in four releases; each is deployed only once the one before it runs everywhere, and C3 no sooner than a job can last after that ([IMJ-89](../../ai/image-jobs/REQUIREMENTS.md#bounds)).
A release is taken back by one step at most.
Until C3, a picture is also asked for **by passage**: without an offer, from a passage that has none.
A passage **has offers** once one is stored for it, whoever stored it: the publication or the migration of C3.

| Release | Brings                                                                                           | Ends                                                                                                                                                  |
| ------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1      | Every statement on offers and on the size of an image, in whichever set, that is not named below | Nothing: the Storyteller is not told yet, so no passage has offers                                                                                    |
| C2      | SP-415, SP-416: the Storyteller is told; IL-38, SPW-128                                          | The control that asks by passage                                                                                                                      |
| C3      | IL-40, IL-41, IL-48; SP-425                                                                      | Asking by passage: IL-1, IL-2 for the description, IL-4, IL-5, IL-8, IL-21, IL-37, IL-38; SP-213, SP-313, SP-350 to SP-357; SPW-45 to SPW-47, SPW-128 |
| C4      | IL-42: a migration                                                                               | Illustrations without the number of an offer; SP-425                                                                                                  |

| Side by side  | An older page, a newer server                                                    | A newer page, an older server                                                            | A picture ordered by one, drawn by the other                                              |
| ------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Before C1, C1 | It reads and asks as before, because no passage has offers                       | It asks by passage where the story gives no list                                         | Described (IL-8)                                                                          |
| C1, C2        | It shows the list and asks by offer; a control by passage left on a screen works | It reads the same answers; only the control by passage is gone                           | With a prompt: that (IL-32). Without: described (IL-8)                                    |
| C2, C3        | A control by passage left on a screen gets `not_found`, and the page reads again | It asks only by offer, which C2 answers, and ignores a picture without an offer (SP-425) | With a prompt: that (IL-32). Without: C2 describes it (IL-8), C3 does not draw it (IL-48) |

- **IL-37** A request by passage for a passage that has offers is answered `not_found`, and nothing is opened. (not built)
  Without it, a second picture could be paid for beside one that is shown. (for IL-P1, IL-P3)
- **IL-38** From C2 to C3, a passage without offers and without an illustration is answered as having none to ask for; a pending, shown or failed one is still answered (IL-5), and a request by passage still taken. (not built)
  Without the last, a page left open would fail. (for IL-P3)
- **IL-40** The migration of C3 gives each passage with an illustration one offer, number 1, without place, shape or words, and each of its illustrations that number.
  Everything else of them, of their jobs and of their Usage records stays as it was. (not built) (for IL-P3)
- **IL-41** If more than 100,000 passages need such an offer, or an illustration names no published passage, that migration stops, changes nothing, and says the count or the ids. (not built)
  Without it, a long lock could stop everybody's pictures. (for IL-P3)
- **IL-42** The migration of C4 gives each illustration without a number the offer 1 of its passage, which it makes as IL-40 says where there is none; then the database refuses one without a number. (not built)
  Without it, a picture that C2 ordered while C3 was rolled out would never be shown. (for IL-P3)
- **IL-43** Two neighbouring releases that run at once, in a rollout or after a step back, serve each other's pages, requests and jobs as the table says, and each other's sealed proposals and executions as [SP-426 and SP-427](../story-play/REQUIREMENTS.md#the-pictures-that-a-passage-offers) say. (not built)
  Without it, a click could fail, or a paid picture be lost, during an update. (for IL-P2, IL-P3)
- **IL-48** From C3 on, an illustration without a stored prompt is not drawn: its job ends unsent, nothing is charged, and it fails ([IMJ-23](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)). (not built)
  A Worker of C1 or C2 still describes it (IL-8), also after a step back. (for IL-P2, IL-P3)

### Generators

- **IL-13** `createIllustrationGenerators` gives a generator only for the scripted mode in development, and none for the live mode. (inspection)
  Without it, a live story would show an invented picture, or send what is to be drawn to a supplier that nobody has chosen. (for IL-P5)
- **IL-14** The scripted image is complete half a second after it was asked for: long enough to pass through each state, and no wait for a developer or a test.
  It serves only them. (no reason found)

### What the package gives out

- **IL-18** The package exports exactly the names of [its entries](#offers), and nothing else. (for IL-P6)
- **IL-19** `./schemas` loads nothing but Zod.
  Without it, a browser would load what runs on the server. (for IL-P3)
- **IL-20** The package imports no code of Story Play.
  Without it, the two could not be built in order. (for IL-P6)

## Services

Three services, because their consumers differ: the writing of a passage uses the offers, a participant's request and the recovery pass the records, and the running job alone needs the story's answers ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)).

| Service                                | Responsible for                                                                                                                                | Statements                                                                                      | May call                                                                                       | Not its job                                   |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `IllustrationOfferService` (not built) | What a passage offers to have drawn: read from what the Storyteller gave, saved with the passage, its shape as pixels, its prompt, its erasure | IL-22 to IL-27, IL-36                                                                           | none                                                                                           | Money, attempts, and who may read an offer    |
| `IllustrationRecordsService`           | A passage's illustrations: open one with its funded job, list and count them with their offers, read an image, start one again, erase them     | IL-1 to IL-6, IL-11, IL-12, IL-21, IL-28 to IL-31, IL-33 to IL-35, IL-37 to IL-39, IL-47, IL-49 | `IllustrationOffer`, `openOperation` (of Usage), image jobs (of Image Jobs), the writer routes | Who may ask, who pays and what a refusal says |
| `IllustrationJobService`               | Answers the image job for an illustration                                                                                                      | IL-7 to IL-10, IL-32, IL-48                                                                     | `IllustrationOffer`; `IllustratedStory`, `PassageDescriber`: both supplied by the consumer     | What the story decides about the job          |

IL-13 to IL-20, IL-40 to IL-46 hold for the package as a whole.

## Folders

Paths are relative to `src/` ([what this section is](../../../.agents/rules/service-structure.md#the-folder-list)).

| Folder                | Holds                                                                                      | May import from                     |
| --------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------- |
| `./`                  | The main entry, the wiring and the generators                                              | `offers/`, `records/`, `jobs/`      |
| `offers/` (not built) | What a passage offers to have drawn                                                        | `db/tables/`, `schemas/`            |
| `records/`            | The illustration's record, its funded job, and the shapes and decisions the services share | `offers/`, `db/tables/`, `schemas/` |
| `jobs/`               | The answers to the image job                                                               | `offers/`, `records/`               |
| `db/tables/`          | The table and its states, the `./db` entry                                                 | none                                |
| `schemas/`            | The shape shared with browsers, the `./schemas` entry                                      | none                                |

## Owned data

The schema is [`src/db/tables/index.ts`](src/db/tables/index.ts).

| Data                                                                             | Kept until                                 | Erased by | Statements          |
| -------------------------------------------------------------------------------- | ------------------------------------------ | --------- | ------------------- |
| `story_illustration`                                                             | It fails and stays, or its story is erased | IL-12     | IL-15, IL-16, IL-45 |
| `story_illustration_offer` (not built): place, shape, title, description, prompt | Its story is erased                        | IL-36     | IL-26, IL-44        |

- **IL-15** An illustration's record holds the passage, the requester, its state, the reason of a failure and the id of its job, and neither a prompt nor a text of the passage; the database allows one live record for each passage, counting those without the number of an offer. (for IL-P1, IL-P4)
- **IL-16** The database refuses an illustration's record of a story that does not exist, and a passage number under 1.
  That the passage is published, the caller checks as it opens the record. (for IL-P3)
- **IL-44** An offer is known by its story, passage and number; the database refuses a number outside 1 to 8, a second offer of the same number and one of a story that does not exist. (not built) (for IL-P1, IL-P3)
- **IL-45** The record of an illustration of an offer names its number, and the database allows one live record for each offer and refuses an offer that does not exist. (not built)
  Without it, two requests at once could pay for one picture twice. (for IL-P1)
- **IL-46** An index serves the newest illustration of each offer of a passage, and the count of IL-35. (not built)
  Without it, a read would grow with every picture of every story. (for IL-P3)
- **IL-17** An index serves each read of illustrations: the newest of a passage, and those of a story to erase.
  Without it, a read would grow with every picture of every story. (for IL-P3, IL-P4)

## Invariants

None: what holds whatever fails is kept by the database (IL-15, IL-16) and by the image job's own rules.

## Bounds

The limits of a job are [Image Jobs'](../../ai/image-jobs/REQUIREMENTS.md#bounds).

| Policy value                                    | Value               | Serves |
| ----------------------------------------------- | ------------------- | ------ |
| Offers of a passage                             | 8                   | IL-24  |
| Title; description of an offer                  | 120 characters; 500 | IL-25  |
| Passages that the migration of C3 takes at once | 100,000             | IL-41  |

## Best effort

None: the package loses nothing by design; the notice to readers is the consumer's.

## Concerns

| Concern                   | Answer                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Authorization             | None: the consumer decides who may ask and read; IL-7 asks it while a job runs.                              |
| Untrusted input           | IL-22 to IL-25 for what a model wrote; a request arrives parsed, and the supplier's answers are Image Jobs'. |
| Secrets and personal data | IL-15, IL-33, IL-36                                                                                          |
| Concurrent calls          | IL-1, IL-15, IL-28, IL-45                                                                                    |
| Repetition and retry      | IL-1, IL-11, IL-28, IL-29                                                                                    |
| A dependency fails        | IL-4, IL-6, IL-9, IL-47                                                                                      |
| Atomicity                 | IL-3, IL-12, IL-26                                                                                           |
| Retention and erasure     | IL-12, IL-36                                                                                                 |
| Telemetry                 | None: the package records none.                                                                              |
| Paid or external calls    | IL-3, IL-4, IL-9, IL-29, IL-31, IL-32                                                                        |

## Not required

- Deciding who may ask, what a refusal says, what the Storyteller is told of pictures, what a paragraph is and when readers are told: [Story Play](../story-play/REQUIREMENTS.md#illustrations).
- Running a job, submitting, settling and storing an image: [Image Jobs](../../ai/image-jobs/REQUIREMENTS.md).
- A picture made without a request, another version of a picture that is shown, and changing what is to be drawn.
- Pictures of characters or places, and people who look the same in every picture: not asked for by the product yet.

## Open questions

- **Needs clarification:** is it worth a statement that the scripted image takes half a second? No reader and no other unit depends on it. Decides: the tech lead. Waits: IL-14.
