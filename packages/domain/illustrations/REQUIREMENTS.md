# packages/domain/illustrations requirements

- **ID prefix:** `IL`
- **Kind:** server package
- **Owns:** the illustration of a published passage: its record and state, its price, its funded image job, what that job is answered and what its end makes of the illustration, the read of its image, its erasure, and which generator draws.
- **Does not own:** who may ask, who pays, the story's lock, what a passage says, the description of its scene, the refusal told to a participant, when a job is started and announced ([Story Play](../story-play/REQUIREMENTS.md#illustrations)); the image job ([Image Jobs](../../ai/image-jobs/REQUIREMENTS.md)); the generator ([Images](../../ai/images/REQUIREMENTS.md)); money ([Usage](../../commerce/usage/REQUIREMENTS.md)); a story's identity ([Stories](../stories/REQUIREMENTS.md)); screens ([Story Play Web](../../web/story-play/REQUIREMENTS.md)).

## Purpose

Illustrations gives a published passage one picture, paid for before it is made, so that the rules of pictures have an owner of their own and not the rules of playing.
Consumers: `@offscreen/story-play` (a participant's requests and reads, the answers to the image job, erasure and recovery) and `tools/db-migrations` (`./db`).

## Promises

- **IL-P1** **A passage has one picture at a time.** However often it is asked for, there is one picture under way or shown, and one order for it.
  For: [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations), [Story Play](../story-play/REQUIREMENTS.md) (SP-208).
- **IL-P2** **No picture without its money.** A picture is ordered only when the money for it, its description included, is held, and what it cost is paid also when it is of no use.
  For: [charges and spending](../../../docs/product/policies/charges-and-spending.md#invariants), [financial integrity](../../../docs/system/financial-integrity.md#invariants), [Story Play](../story-play/REQUIREMENTS.md) (SP-212).
- **IL-P3** **The reader is told what is true of a picture.** It is shown only with the passage it was made for and only when it is whole and accounted for, and one that will not come is said to have failed.
  For: [states](../../../docs/product/experience/reading-and-choosing.md#states), [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations), [Story Play](../story-play/REQUIREMENTS.md) (SP-213, SP-217).
- **IL-P4** **Erasure reaches every picture.** Once a story is erased, none of its pictures is shown, made or kept.
  For: [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure), [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted).
- **IL-P5** **Only a developer's installation draws, and only invented pictures.** Where real participants play, no passage is sent to a supplier of pictures.
  For: [scripted and live are separate](../../../docs/system/financial-integrity.md#required-behavior), [privacy and data](../../../docs/product/policies/privacy-and-data.md), [Story Play](../story-play/REQUIREMENTS.md) (SP-309).
- **IL-P6** **The story decides what happens to its picture.** Whether the work may go on and what is to be drawn are asked of the story, and nothing of a story is known without asking.
  For: [Story Play](../story-play/REQUIREMENTS.md) (SP-214, SP-313).

## Interface

### Offers

| Name                                                                                  | Kind     | Statements    |
| ------------------------------------------------------------------------------------- | -------- | ------------- |
| `.`: `createIllustrationServices`, whose `records` opens, finds, reads and erases     | function | IL-1 to IL-6  |
| `.`: `createIllustrationJobConsumer`, from the story's answers and the describer      | function | IL-7 to IL-10 |
| `.`: `createIllustrationGenerators`                                                   | function | IL-13, IL-14  |
| `.`: `IllustratedStory`, `PassageDescriber`: what a consumer supplies                 | types    | IL-7, IL-8    |
| `.`: `IllustrationOpening`, `IllustrationRead`, `IllustrationImage`: what is answered | types    | IL-4, IL-6    |
| `./db`: `storyIllustration`, `ILLUSTRATION_STATES`                                    | tables   | IL-15, IL-16  |
| `./schemas`, safe in a browser: `illustrationSchema`, `Illustration`                  | schema   | IL-5, IL-19   |

### Errors

A refusal is a value, `{ refused }`; the last row is thrown.

| Error                                 | Means                                               | What changed          | Statements |
| ------------------------------------- | --------------------------------------------------- | --------------------- | ---------- |
| `no_generator`                        | The mode has no picture to offer                    | Nothing               | IL-2       |
| `not_funded`, with Usage's code       | Usage refused the operation                         | The caller rolls back | IL-4       |
| `not_found` from a read of an image   | The job has no image to give                        | Nothing: a read       | IL-6       |
| `unavailable` from a read of an image | The image cannot be read for now                    | Nothing: a read       | IL-6       |
| `unexpected operation outcome`        | Usage answered neither an opened operation nor a no | The caller rolls back | IL-3       |

### Configuration

None: the package reads no setting; a consumer passes the database, the clock, the writer routes, Usage's operations and Image Jobs' records, and names the deployment to the generators.

## Required behavior

Constrained by [financial integrity](../../../docs/system/financial-integrity.md#required-behavior) and [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure). The generator is [Images](../../ai/images/REQUIREMENTS.md); the image job is [Image Jobs'](../../ai/image-jobs/REQUIREMENTS.md#required-behavior).

### Opening

- **IL-1** A passage has at most one live illustration, pending or shown; asking again gives that one and opens nothing.
  A failed one is not live, and asking again makes a new one. (for IL-P1)
- **IL-2** The story's mode decides the generator and the writer route.
  A mode without a generator, or without a description cap above zero, is answered `no_generator` with nothing opened, and no other takes its place. (for IL-P2)
- **IL-3** Opening makes, in the caller's finance transaction, one funded operation with a deadline and four attempts, the image job ([IMJ-1](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)) and the illustration's record. (for IL-P1, IL-P2)
- **IL-4** That operation holds the image's quote and, on the writer's route, the description cap: both or neither; Usage's refusal is answered with its code, and no job or record is opened.
  Without it, a picture could be described and then refused money. (for IL-P2)
- **IL-21** Only the description is paid from its amount; what it does not use is released when the operation closes. (for IL-P2)

### What a passage shows

- **IL-5** Where the mode has a generator, a passage's illustration is answered pending, or shown with its size, and with a description cap also none or failed.
  Otherwise nothing is answered. (for IL-P3)
- **IL-6** The image of a passage is that of its shown illustration's job, with its recorded digest.
  While it cannot be read for now ([IMJ-56](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)) the answer is `unavailable`, never `not_found`. (for IL-P3)

### The job

- **IL-7** When the job's record is gone, the job is told `gone` and the story is asked nothing; otherwise the job takes the story's lock and gets the story's answer whether it may go on. (for IL-P4, IL-P6)
- **IL-8** What the generator is asked is what the story's describer gives for the passage's scene, and the call for it is admitted only while the job may go on.
  Without a scene or a description, no image is asked for and the illustration fails. (for IL-P3, IL-P6)
- **IL-9** A job that ends without an image makes its illustration failed, with the job's reason ([IMJ-50](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)); one whose submission has an unknown outcome costs its quote. (for IL-P2, IL-P3)
- **IL-10** An illustration is shown only when its story is live, Usage reports the delivery clear, and the stored image is recorded ([IMJ-44, IMJ-45](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)); otherwise it fails, and its operation is closed as failed.
  Nothing of it is written after an erasure. (for IL-P3, IL-P4)
- **IL-11** A pending job is started again under its illustration's id, oldest first, up to the caller's row limit.
  Without it, a start that was lost could not be made good. (for IL-P3)

### Erasure

- **IL-12** In the caller's transaction, erasing a story's illustrations deletes its records and hands their images over to be deleted ([IMJ-57](../../ai/image-jobs/REQUIREMENTS.md#required-behavior)).
  A job under way ends as `gone` and closes its operation. (for IL-P2, IL-P4)

### Generators

- **IL-13** `createIllustrationGenerators` gives a generator only for the scripted mode in development, and none for the live mode. (inspection)
  Without it, a live story would show an invented picture, or send its passages to a supplier before that is decided. (for IL-P5)
- **IL-14** The scripted image is complete half a second after it was asked for: long enough to pass through each state, and no wait for a developer or a test.
  It serves only them. (no reason found)

### What the package gives out

- **IL-18** The package exports exactly the names of [its entries](#offers), and nothing else. (for IL-P6)
- **IL-19** `./schemas` loads nothing but Zod.
  Without it, a browser would load what runs on the server. (for IL-P3)
- **IL-20** The package imports no code of Story Play.
  Without it, the two could not be built in order. (for IL-P6)

## Services

Two services, because their consumers differ: a participant's request and the recovery pass use the records, and the running job alone needs the story's answers ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)).

| Service                      | Responsible for                                                                                          | Statements                        | May call                                                                  | Not its job                                   |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------- |
| `IllustrationRecordsService` | A passage's illustration: open it with its funded job, find it, read its image, start it again, erase it | IL-1 to IL-6, IL-11, IL-12, IL-21 | `openOperation` (of Usage), image jobs (of Image Jobs), the writer routes | Who may ask, who pays and what a refusal says |
| `IllustrationJobService`     | Answers the image job for an illustration                                                                | IL-7 to IL-10                     | `IllustratedStory`, `PassageDescriber`: both supplied by the consumer     | What the story decides about the job          |

IL-13 to IL-20 hold for the package as a whole.

## Folders

Paths are relative to `src/` ([what this section is](../../../.agents/rules/service-structure.md#the-folder-list)).

| Folder       | Holds                                                                                       | May import from          |
| ------------ | ------------------------------------------------------------------------------------------- | ------------------------ |
| `./`         | The main entry, the wiring and the generators                                               | `records/`, `jobs/`      |
| `records/`   | The illustration's record, its funded job, and the shapes and decisions both services share | `db/tables/`, `schemas/` |
| `jobs/`      | The answers to the image job                                                                | `records/`               |
| `db/tables/` | The table and its states, the `./db` entry                                                  | none                     |
| `schemas/`   | The shape shared with browsers, the `./schemas` entry                                       | none                     |

## Owned data

The schema is [`src/db/tables/index.ts`](src/db/tables/index.ts).

| Data                 | Kept until                                 | Erased by | Statements   |
| -------------------- | ------------------------------------------ | --------- | ------------ |
| `story_illustration` | It fails and stays, or its story is erased | IL-12     | IL-15, IL-16 |

- **IL-15** An illustration's record holds the passage, the requester, its state, the reason of a failure and the id of its job, and neither a prompt nor a text of the passage; the database allows one live record for each passage. (for IL-P1, IL-P4)
- **IL-16** The database refuses an illustration's record of a story that does not exist, and a passage number under 1.
  That the passage is published, the caller checks as it opens the record. (for IL-P3)
- **IL-17** An index serves each read of illustrations: the newest of a passage, and those of a story to erase.
  Without it, a read would grow with every picture of every story. (for IL-P3, IL-P4)

## Invariants

None: what holds whatever fails is kept by the database (IL-15, IL-16) and by the image job's own rules.

## Bounds

None: the limits of a job are [Image Jobs'](../../ai/image-jobs/REQUIREMENTS.md#bounds), and a read takes one record.

## Best effort

None: the package loses nothing by design; the notice to readers is the consumer's.

## Concerns

| Concern                   | Answer                                                                           |
| ------------------------- | -------------------------------------------------------------------------------- |
| Authorization             | None: the consumer decides who may ask and read; IL-7 asks it while a job runs.  |
| Untrusted input           | None: the consumer passes parsed values; the supplier's answers are Image Jobs'. |
| Secrets and personal data | IL-15                                                                            |
| Concurrent calls          | IL-1, IL-15                                                                      |
| Repetition and retry      | IL-1, IL-11                                                                      |
| A dependency fails        | IL-4, IL-6, IL-9                                                                 |
| Atomicity                 | IL-3, IL-12                                                                      |
| Retention and erasure     | IL-12                                                                            |
| Telemetry                 | None: the package records none.                                                  |
| Paid or external calls    | IL-3, IL-4, IL-9                                                                 |

## Not required

- Deciding who may ask, what a refusal says, what a passage's scene looks like and when readers are told: [Story Play](../story-play/REQUIREMENTS.md#illustrations).
- Running a job, submitting, settling and storing an image: [Image Jobs](../../ai/image-jobs/REQUIREMENTS.md).
- Pictures of characters or places: not asked for by the product yet.

## Open questions

- **Needs clarification:** is it worth a statement that the scripted image takes half a second? No reader and no other unit depends on it. Decides: the tech lead. Waits: IL-14.
