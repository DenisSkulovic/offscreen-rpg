# packages/ai/images requirements

- **ID prefix:** `PIX`
- **Kind:** server package
- **Owns:** one text-to-image job at one supplier: the checked request and its exact message, its quote, the single submission, the reads of its progress and result, what is known of its cost, the fetching and checking of the finished image, and asking the supplier to stop a job or to delete what it holds of it; a live fal generator and a scripted one.
- **Does not own:** the job's lifecycle, record, polling, deadline, money and storage key ([Model Execution](../model-execution/REQUIREMENTS.md#image-jobs)), deciding who may spend ([Usage](../../commerce/usage/REQUIREMENTS.md)), what is drawn and for whom ([Story Play](../../domain/story-play/REQUIREMENTS.md#illustrations)), or storing the image ([Object Storage](../../foundation/object-storage/REQUIREMENTS.md)).

## Purpose

Images turns one admitted request into a checked image or a truthful account of what is not known.
Each call is one bounded step between which a durable caller can wait: nothing here waits for a job to finish.
Consumers: `@offscreen/model-execution` (runs each image job) and `@offscreen/story-play` (creates the generator that the API and the Worker use, and fits a passage into a prompt). Only the scripted generator is in use; [live illustrations](../../../docs/system/privacy-and-data-lifecycle.md#erasure) stay disabled.

## Promises

- **PIX-P1** **Ordered at most once, and only with leave.** Each time the caller orders an image, at most one order reaches the supplier, and only after the caller has said yes to exactly that message. Nothing is ordered again by itself, and the supplier is asked not to repeat it either.
  For: [dispatch](../../../docs/system/financial-integrity.md#required-behavior), [never charged twice](../../../docs/product/policies/charges-and-spending.md#invariants), [Model Execution](../model-execution/REQUIREMENTS.md) (MEX-35).
- **PIX-P2** **The caller knows how much to hold.** Before anything is sent, the caller learns the amount to hold for exactly that image, rounded up. It covers the cost as long as the supplier charges by the size of the image, at the price that was set up.
  For: [the amount held for a send](../../../docs/system/financial-integrity.md#required-behavior), [never beyond the limit](../../../docs/product/policies/charges-and-spending.md#invariants), [Model Execution](../model-execution/REQUIREMENTS.md) (MEX-163, MEX-164).
- **PIX-P3** **The image that was asked for, or none.** One image is asked for, of one size. What is handed on comes from the supplier's own address, is a picture of that size, and is marked when the supplier's own check found it unsafe. An image without a readable check is not handed on.
  For: [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations), [untrusted input is checked](../../../docs/system/security-boundaries.md#trust-boundaries), [Model Execution](../model-execution/REQUIREMENTS.md) (MEX-41, MEX-155).
- **PIX-P4** **It never passes a guess for a fact.** The caller learns whether it is certain that no order was sent. An order that may have been sent, an answer that did not come and a cost that nobody stated are each said to be unknown. The caller is given the number that the supplier states for an order: without it nobody can find that image again.
  For: [an unknown outcome is never made a known one](../../../docs/system/durability-and-recovery.md#invariants), [unknown is never zero](../../../docs/system/financial-integrity.md#invariants), [Model Execution](../model-execution/REQUIREMENTS.md) (MEX-36, MEX-132, MEX-146).
- **PIX-P5** **Private words, pictures and the key are guarded.** The key goes to the supplier alone, and no message or reason holds the words of a request. The supplier is asked not to keep the words, to keep the picture private and for one hour only, and, when the caller wants it, to delete both. Whether it does so is out of our hands.
  For: [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [erasure reaches every copy](../../../docs/system/privacy-and-data-lifecycle.md#erasure), [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials).
- **PIX-P6** **No call without end.** Every call has a limit on its time and on what it sends and reads, and ends when the caller gives it up. The supplier can be asked to stop an image that nobody waits for.
  For: [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [cancellation reaches running work](../../../docs/system/durability-and-recovery.md#required-behavior), [Model Execution](../model-execution/REQUIREMENTS.md) (MEX-39, MEX-156).
- **PIX-P7** **Test images cost no real money and take the same steps.** A scripted supplier can stand in for the real one. It reaches no network, is booked under its own name, and can play a job that succeeds, fails or gets lost.
  For: [scripted and live spending are separate](../../../docs/system/financial-integrity.md#required-behavior), [automated checks are provider-free](../../../docs/system/engineering-environment.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-211).
- **PIX-P8** **One small way to an image.** Any server-side package can price, order, follow, fetch and delete an image through the same few operations, from any text. A wrong setup is refused at the start, and nothing here decides about anybody's money.
  For: [every provider call goes through the guarded path](../../../docs/system/financial-integrity.md#required-behavior), [Usage is the sole authority over expense](../../../docs/system/financial-integrity.md#purpose), [Model Execution](../model-execution/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-216).

## Interface

The interface specification is [`image-generator.types.ts`](src/image-job/image-generator.types.ts).

### Offers

The one entry is `@offscreen/images`.

| Name                   | Kind     | Statements                                       |
| ---------------------- | -------- | ------------------------------------------------ |
| `createImageGenerator` | function | PIX-1, PIX-28                                    |
| `fitPrompt`            | function | PIX-27                                           |
| `supplier`, `model`    | values   | PIX-2                                            |
| `prepare`              | method   | PIX-3 to PIX-5, PIX-29 to PIX-34, PIX-60         |
| `submit`               | method   | PIX-6 to PIX-8, PIX-23, PIX-35, PIX-37 to PIX-42 |
| `status`               | method   | PIX-9, PIX-43, PIX-45                            |
| `result`               | method   | PIX-10, PIX-11, PIX-43 to PIX-45, PIX-49, PIX-59 |
| `cancel`               | method   | PIX-25, PIX-50                                   |
| `dispose`              | method   | PIX-26, PIX-43, PIX-51                           |
| `acquire`              | method   | PIX-13, PIX-14, PIX-43, PIX-52                   |
| `ImageGenerator`       | type     | PIX-17                                           |
| `ImageGeneratorConfig` | type     | PIX-1, PIX-28                                    |
| `PreparedImageJob`     | type     | PIX-4, PIX-32, PIX-33                            |
| `ChargeEvidence`       | type     | PIX-11, PIX-48, PIX-49                           |

### Errors

Only a wrong setup or a wrong argument throws. Every other refusal and failure is an outcome with a `kind`.

| Error                                             | Means                                                                     | What changed                                           | Statements             |
| ------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------ | ---------------------- |
| `TypeError` from `createImageGenerator`           | The configuration cannot be used                                          | Nothing; no generator is made                          | PIX-1, PIX-28          |
| `RangeError` from `prepare`                       | The prompt or the size is out of bounds                                   | Nothing                                                | PIX-5, PIX-34          |
| `TypeError` from the calls that take a request id | The request id is malformed                                               | Nothing is sent                                        | PIX-12                 |
| `not_sent` from `submit`                          | The caller refused the send or had given up                               | Nothing is sent                                        | PIX-35                 |
| `unknown` from `submit`                           | What became of the order cannot be told                                   | Possibly one job at the supplier                       | PIX-8, PIX-42          |
| `failed` from `status`                            | The supplier says that the job ended with an error                        | The job is over                                        | PIX-9, PIX-46          |
| `invalid` from `result`                           | The result is not exactly one image, or is not checked                    | The job is over                                        | PIX-10, PIX-59         |
| `not_found`, `expired`                            | The supplier no longer has, or never had, the job, its result or its file | Nothing                                                | PIX-43                 |
| `unavailable`                                     | The call got no usable answer                                             | Nothing for a read; unknown for `cancel` and `dispose` | PIX-45, PIX-47, PIX-51 |
| `not_finished` from `dispose`                     | The job is still running                                                  | Nothing is deleted                                     | PIX-51                 |
| `refused` from `acquire`                          | The image is at an address that is not trusted                            | Nothing is sent                                        | PIX-13                 |
| `invalid` from `acquire`                          | The bytes are not the image that was asked for                            | Nothing; the bytes are dropped                         | PIX-14, PIX-21         |

### Configuration

The package reads no environment. These are the members of `ImageGeneratorConfig`.

| Setting             | Required          | Checked by             | Statements                     |
| ------------------- | ----------------- | ---------------------- | ------------------------------ |
| `kind`              | Yes               | `createImageGenerator` | PIX-1, PIX-2                   |
| `credentials`       | Live only         | `requireFalConfig`     | PIX-1, PIX-37                  |
| `model`             | Yes               | `checkModelAndPrice`   | PIX-2, PIX-23, PIX-28          |
| `unitPriceMicrousd` | Yes               | `checkModelAndPrice`   | PIX-1, PIX-4                   |
| `fetch`             | No, live only     | Nothing                | PIX-7                          |
| `script`            | Scripted only     | Nothing                | PIX-49, PIX-53, PIX-55, PIX-56 |
| `clock`             | No, scripted only | Nothing                | PIX-54                         |

## Required behavior

### Setup

- **PIX-1** If the kind is neither `fal` nor `scripted`, a live credential is empty, or the unit price is not a positive safe integer of micro-USD per megapixel, `createImageGenerator` throws a `TypeError`.
  Nothing is sent. (for PIX-P8)
- **PIX-28** If the model is not a fal endpoint id (`owner/alias` and optional further segments, of letters, digits, `.`, `_` and `-`), or its owner is `workflows` or `comfy`, `createImageGenerator` throws a `TypeError`.
  Those two keep a job's progress at another address, so an image that was paid for could never be found. (for PIX-P8)
- **PIX-2** A generator reports its billing supplier, `fal` or `scripted`, and its configured model.
  Without it, real spending could be booked as scripted, or the other way round. (for PIX-P7, PIX-P8)

### Request

Constrained by [the amount held derives from the exact final request](../../../docs/system/financial-integrity.md#required-behavior).

- **PIX-3** The request asks for one image of exactly the requested width and height.
  Without it, more could be charged than was held, or an image be paid for and then refused for its size. (for PIX-P2, PIX-P3)
- **PIX-29** The request turns the supplier's safety checker on. (for PIX-P3)
- **PIX-30** The request asks for an image that is fetched later, not for one inside the answer.
  Without it, the answer would hold the image itself, which PIX-10 refuses after it was paid for. (for PIX-P3)
- **PIX-60** The request asks for the image as a JPEG. (no reason found)
- **PIX-31** The request asks for four inference steps. (no reason found)
- **PIX-32** `prepare` sends nothing and returns the exact message that `submit` sends for that job, with its quote.
  Without it, money could be held for another message than the one that is sent. (for PIX-P2)
- **PIX-33** The same request gives the same bytes, and `prepare` returns their SHA-256. (no reason found)
- **PIX-4** The quote is the unit price times the image's area in megapixels, rounded up to a whole megapixel, in micro-USD. (for PIX-P2)
- **PIX-5** If the prompt or the size is outside its bounds (PIX-20, PIX-58), `prepare` throws a `RangeError` and returns nothing. (for PIX-P3, PIX-P6)
- **PIX-34** If the prompt holds a control character (U+0000 to U+001F, or U+007F) other than a line feed, `prepare` throws a `RangeError` and returns nothing. (no reason found)
- **PIX-27** `fitPrompt(text)` replaces each character that PIX-34 refuses by a space, cuts the text to the prompt bound without splitting a character, and changes nothing else.
  `prepare` accepts the result, unless the text has no characters.
  Without it, no image could be made from a long text. (for PIX-P8)

### Submission

Constrained by [each physical send is authorized individually and at most once](../../../docs/system/financial-integrity.md#required-behavior).

- **PIX-6** Before any I/O, `submit` passes the exact message to the caller's synchronous permit.
  The bytes sent are exactly the bytes the permit saw. (for PIX-P1)
- **PIX-35** If the permit returns anything but the value `true`, or the caller's signal has already aborted, nothing is sent and the outcome is `not_sent`.
  Without it, a caller that is still deciding would count as one that said yes. (for PIX-P1, PIX-P4)
- **PIX-7** An operation sends each of its requests at most once, whatever the answer: no retry and no other host. (for PIX-P1, PIX-P6)
- **PIX-36** A redirect is never followed.
  Without it, the private words and the key could go to an address that an answer names. (for PIX-P5)
- **PIX-23** A live submission goes to the configured model's queue at fal.
  Without it, another model would draw the image, at a price that nobody held money for. (for PIX-P2)
- **PIX-37** The credential is sent only to fal's own services, and only in the `Authorization` header. (for PIX-P5)
- **PIX-38** A live submission asks the supplier not to run it again after a failure.
  Without it, one order could be run, and charged, more than once. (for PIX-P1)
- **PIX-39** A live submission asks the supplier not to pass it on to another endpoint.
  Without it, a model that nobody chose could draw the image at its own price. (for PIX-P2)
- **PIX-40** A live submission asks the supplier not to store the request, and to delete the finished files after one hour. (for PIX-P5)
- **PIX-41** A live submission asks the supplier to keep the finished files private to the account.
  Without it, anybody who has the address could see the picture. (for PIX-P5)
- **PIX-8** Once a request may have been sent, the outcome is `accepted` only when a successful response carries a usable request id.
  Every other end is `unknown`, never `not_sent`: a lost connection, the deadline, an abort, an error status or a malformed answer. (for PIX-P4)
- **PIX-42** An `unknown` outcome carries the request id whenever the response named a usable one, in its header or its body, also when the body is damaged, too large or breaks off `(not built)`.
  Without it, an image that was made and paid for could be neither found nor deleted. (for PIX-P4, PIX-P5)

### Progress and result

Constrained by [unknown outcomes are read, never repeated](../../../docs/system/durability-and-recovery.md#required-behavior).

- **PIX-9** `status(requestId)` answers what the supplier reports of the job: `queued`, `running`, `completed`, or `failed` when it completed with an error.
  Without the difference, a job that failed would pass for a finished image. (for PIX-P4, PIX-P8)
- **PIX-10** `result(requestId)` answers `succeeded`, with the image's address unchanged, only when the response holds exactly one image with an `https:` address.
  Any other successful response is `invalid`. (for PIX-P3)
- **PIX-44** A `succeeded` outcome says whether the supplier's safety checker flagged the image. (for PIX-P3)
- **PIX-59** If the response does not hold one readable result of the safety check, `true` or `false`, for its one image, `result` answers `invalid` `(not built)`.
  Without it, a picture that nobody checked would be shown as safe. (for PIX-P3)
- **PIX-43** When the supplier answers that it has no such job, result or file, the outcome says so: `not_found` for a job, `expired` for a result or a file.
  Without it, a caller would go on asking for what will never come. (for PIX-P4, PIX-P6)
- **PIX-45** If `status`, `result`, `cancel`, `dispose` or `acquire` gets no usable answer, the outcome is `unavailable`; only an image over its bound (PIX-21) is `invalid`.
  Without it, a lost answer would pass for a lost image. (for PIX-P4)
- **PIX-46** A `failed` outcome names the supplier's error type, or `unrecognized`, and a `succeeded` one the type and the size that the supplier states, where it states them. (no reason found)
- **PIX-47** A `not_sent`, `unknown`, `unavailable` or `invalid` outcome of a submission, a call or a download names its reason, one of a fixed list. (no reason found)
- **PIX-12** If the request id given to `status`, `result`, `cancel` or `dispose` is not 1 to 128 letters, digits and `-`, the call throws a `TypeError` and sends nothing.
  Without it, an id that holds a `/` could lead to another job, whose picture, perhaps somebody else's, would then be read, stopped or deleted. (for PIX-P3, PIX-P5)

### Cost

Constrained by [unknown is never zero](../../../docs/system/financial-integrity.md#invariants).

- **PIX-11** Every `succeeded`, `invalid` and `failed` outcome of a live job says that its cost is unresolved, and names the request id under which the supplier knows the job.
  Without it, our own guess would be booked as the supplier's figure. (for PIX-P4)
- **PIX-48** The cost of a live result carries the units that the supplier says it billed, when it states them as a decimal number. (no reason found)
- **PIX-49** A scripted job states its exact cost with its request id: the script's figure for a result, zero for a failure.
  Without it, a test could not show what happens to a stated cost. (for PIX-P7)

### Stopping and deleting

Constrained by [erasure reaches every copy](../../../docs/system/privacy-and-data-lifecycle.md#erasure).

- **PIX-25** `cancel(requestId)` asks the supplier to stop the job.
  Its answer states no cost: a stopped job may still be charged. (for PIX-P4, PIX-P6)
- **PIX-50** The answer of `cancel` tells apart a job removed from the queue (`cancelled`), a running one that may still complete (`cancel_requested`), one already completed (`finished`) and one the supplier does not know (`not_found`).
  Without it, a job that may still be made and charged would pass for a stopped one. (for PIX-P4)
- **PIX-26** `dispose(requestId)` asks the supplier to delete the stored request and result of the job, its images included.
  It may be called again for the same job. (for PIX-P5)
- **PIX-51** `dispose` answers `disposed` only when the supplier confirms every output file deleted; a deletion reported as partial is `unavailable`, and a job still in progress is `not_finished`.
  Without it, a person would be told that a picture is gone while the supplier still has it. (for PIX-P4, PIX-P5)

### Fetching the image

Constrained by [input is validated at every untrusted boundary](../../../docs/system/security-boundaries.md#trust-boundaries).

- **PIX-13** If a live image's address is not `https:` at `fal.media` or one of its subdomains, or names a user, a password or a port, `acquire` answers `refused` and sends nothing. (for PIX-P3, PIX-P5)
- **PIX-52** A live download carries only a storage read token of at most five minutes, for which `acquire` first exchanges the credential.
  If the exchange gives no token, nothing is downloaded.
  Without the token, a private file could not be read, or the key itself would go to the media host. (for PIX-P3, PIX-P5)
- **PIX-14** An image is `acquired`, with its bytes, SHA-256, type and size, only when the response is successful, declares JPEG or PNG, begins with that format's signature and has the expected width and height encoded in it.
  Any other body is `invalid`. (for PIX-P3)

### Scripted generator

- **PIX-15** A scripted generator reaches no network. (for PIX-P7)
- **PIX-53** A scripted job is `queued`, then `running`, and completes when the scripted delay after its submission has passed. (for PIX-P7)
- **PIX-54** Any process with the same script answers for a scripted job the same, from its request id alone.
  Without it, a test image that was begun before a restart would be lost. (for PIX-P7)
- **PIX-55** The script decides how a job goes: accepted, or its answer lost with or without a request id; a result, a flagged one, a failure or an expired one; a valid or an invalid image; and what `cancel` and `dispose` answer, `cancelled` and `disposed` unless it says otherwise. (for PIX-P7)
- **PIX-56** A scripted image is a PNG of the requested size, and passes the same check as a live one (PIX-14). (for PIX-P7)

### Public surface

- **PIX-17** `@offscreen/images` exports at runtime exactly `createImageGenerator` and `fitPrompt`, and the types `ChargeEvidence`, `ImageGenerator`, `ImageGeneratorConfig` and `PreparedImageJob`. (for PIX-P8)

## Services

Images is one service ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). `fal` and `scripted` are two clients with one port behind it, and the permit check exists once, in the service.

| Service                 | Responsible for                                                                                                           | Statements                                                                        | May call | Not its job                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------- |
| `ImageGeneratorService` | One provider image job: price it, send it at most once with the caller's permit, then read, cancel, delete or download it | PIX-2 to PIX-15, PIX-18, PIX-23, PIX-25, PIX-26, PIX-29 to PIX-56, PIX-59, PIX-60 | none     | Paying for the job, storing the image, deciding when to ask again |

Whole package: PIX-1, PIX-16, PIX-17, PIX-19 to PIX-22, PIX-27, PIX-28, PIX-57 and PIX-58.

## Files

Paths are relative to `src/` ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder       | Holds                                                                           | May import from                   |
| ------------ | ------------------------------------------------------------------------------- | --------------------------------- |
| `./`         | The public surface and its wiring                                               | `image-job/`, `fal/`, `scripted/` |
| `image-job/` | One image job: its service, its contract and the provider-independent decisions | none                              |
| `fal/`       | The live provider                                                               | `image-job/`                      |
| `scripted/`  | The provider that reaches no network                                            | `image-job/`                      |

| File                                   | Its job                                                                                                                         | Must not hold                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `index.ts`                             | The public surface (PIX-17), with the factory's signature                                                                       | Choosing or constructing a generator, which is `images.module.ts`                                   |
| `images.module.ts`                     | `createImageGenerator`: checks the configuration's kind and connects the service to that kind's client (PIX-1, PIX-2)           | What a valid credential, model or price is: `fal/fal-job.rules.ts` and `image-job/request.rules.ts` |
| `image-job/image-generator.service.ts` | `ImageGeneratorService`: the caller's permit, the abort signal and the request id are checked before any client call            | Anything one provider does or answers, which is its client                                          |
| `image-job/image-generator.types.ts`   | The configuration, the outcomes, the `ImageGenerator` interface and the port a provider client implements                       | What one HTTP request gave, which is `fal/http.types.ts`                                            |
| `image-job/request.rules.ts`           | The bounds, the exact request bytes, the quote and the shapes of a model id and a request id                                    | Checks of a returned image, which are `image-job/image-format.rules.ts`                             |
| `image-job/image-format.rules.ts`      | Whether bytes are the expected image: type, signature, dimensions and digest (PIX-14)                                           | What a download's HTTP status means, which is `fal/fal-media.rules.ts`                              |
| `fal/fal-image.client.ts`              | `FalImageClient`: fal's queue, Platform, storage token and media requests, their headers and body bounds                        | Reading an answer, which is the three `fal/*.rules.ts` files                                        |
| `fal/single-send.client.ts`            | `SingleSendClient`: one physical request with no redirect, the call deadline and a bounded body (PIX-7, PIX-21, PIX-22, PIX-36) | Any fal address or header, which is `fal/fal-image.client.ts`                                       |
| `fal/http.types.ts`                    | One request and what it gave                                                                                                    | Job outcomes, which are `image-job/image-generator.types.ts`                                        |
| `fal/http-body.mapper.ts`              | Response bytes as JSON, and whether that is a record                                                                            | What a field means, which is the `fal/*.rules.ts` file of that answer                               |
| `fal/fal-job.rules.ts`                 | The live configuration check, and what submit, status and result answers mean, with their charge evidence                       | Cancel and dispose answers, which are `fal/fal-cleanup.rules.ts`                                    |
| `fal/fal-cleanup.rules.ts`             | What cancel and dispose answers mean (PIX-50, PIX-51)                                                                           | Submit, status and result answers, which are `fal/fal-job.rules.ts`                                 |
| `fal/fal-media.rules.ts`               | Which media URL is trusted, and what the token and download answers mean (PIX-13)                                               | Validating the image's bytes, which is `image-job/image-format.rules.ts`                            |
| `scripted/scripted-image.client.ts`    | `ScriptedImageClient`: the port answered from the script, with a clock and a generated image (PIX-15, PIX-54)                   | The answer at each step, which is `scripted/scripted-job.rules.ts`                                  |
| `scripted/scripted-job.rules.ts`       | The scripted request id and what a scripted job answers at each step                                                            | Permit or request-id checks, which are the service's                                                |
| `scripted/scripted-png.mapper.ts`      | A grey PNG of a given size                                                                                                      | Validating it, which is `image-job/image-format.rules.ts`                                           |

## Owned data

None: the package stores nothing; its caller keeps what it answers.

## Invariants

- **PIX-16** No outcome, error or thrown message carries the prompt, the credential or the body of a supplier's answer. (for PIX-P5)
- **PIX-18** Only `submit` orders an image; no other operation does. (inspection)
  Without it, looking after an image could buy another one. (for PIX-P1)
- **PIX-19** The package makes no call to Usage, a database or Temporal. (inspection)
  Without it, two packages would decide about money. (for PIX-P8)
- **PIX-57** Generators share no state: each holds its own credential, model and price. (inspection)
  Without it, one could order with another's key, or quote another's price. (for PIX-P2, PIX-P5)

## Bounds

- **PIX-20** **Limit:** a prompt is 1 to 2,000 UTF-8 bytes.
  Without it, a picture of nothing could be paid for, or a text of any length be sent. (for PIX-P3, PIX-P6)
- **PIX-58** **Limit:** the width and the height of an image are each 256 to 1,024 pixels and a multiple of 16. (no reason found)
- **PIX-21** **Limit:** no more than 8 MiB of an image, 16 KiB of a token answer and 256 KiB of any other answer are read.
  A larger answer is abandoned as soon as its bound is passed, and is not used. (for PIX-P6)
- **PIX-22** **Limit:** every request ends within 30 s, or when the caller's signal aborts, whichever comes first. (for PIX-P6)

| Policy value                                                           | Value                                                    | Serves                 |
| ---------------------------------------------------------------------- | -------------------------------------------------------- | ---------------------- |
| `PROMPT_MAX_BYTES`, `DIMENSION_MIN`, `DIMENSION_MAX`, `DIMENSION_STEP` | [`request.rules.ts`](src/image-job/request.rules.ts)     | PIX-20, PIX-27, PIX-58 |
| `IMAGE_MAX_BYTES`, `RESPONSE_MAX_BYTES`, `TOKEN_MAX_BYTES`             | [`fal-image.client.ts`](src/fal/fal-image.client.ts)     | PIX-21                 |
| `TOKEN_SECONDS`, `OUTPUT_EXPIRY_SECONDS`                               | [`fal-image.client.ts`](src/fal/fal-image.client.ts)     | PIX-40, PIX-52         |
| `CALL_DEADLINE_MS`                                                     | [`single-send.client.ts`](src/fal/single-send.client.ts) | PIX-22                 |

## Best effort

None: every call answers its caller, and nothing is done beside it.

## Concerns

| Concern                   | Answer                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Authorization             | PIX-6, PIX-35: the package knows no user; who may order is decided by the caller's permit.                               |
| Untrusted input           | PIX-5, PIX-10, PIX-12 to PIX-14, PIX-21, PIX-36, PIX-44, PIX-59                                                          |
| Secrets and personal data | PIX-16, PIX-36, PIX-37, PIX-40, PIX-41, PIX-52                                                                           |
| Concurrent calls          | PIX-57: every call stands alone; that a job is submitted once is the caller's to see to ([Not required](#not-required)). |
| Repetition and retry      | PIX-7, PIX-18, PIX-26, PIX-38                                                                                            |
| A dependency fails        | PIX-8, PIX-42, PIX-43, PIX-45, PIX-51                                                                                    |
| Atomicity                 | None: nothing is written.                                                                                                |
| Retention and erasure     | None: nothing is stored here; for the supplier's copies PIX-26, PIX-40 and PIX-51.                                       |
| Telemetry                 | None: the package writes no log and no trace; PIX-16 holds for what it answers.                                          |
| Paid or external calls    | PIX-6, PIX-7, PIX-18, PIX-35, PIX-38, PIX-39                                                                             |

## Not required

- Submitting a job once however often its work is restarted, waiting for it, its polling and its deadline: [Model Execution](../model-execution/REQUIREMENTS.md#image-jobs) (MEX-35, MEX-38, MEX-173).
- Settling what a job cost: [Model Execution](../model-execution/REQUIREMENTS.md#image-jobs) (MEX-40, MEX-132) with [Usage](../../commerce/usage/REQUIREMENTS.md).
- Keeping an image's address out of logs, records and the steps of a job: [Model Execution](../model-execution/REQUIREMENTS.md#image-jobs) (MEX-177).
- Deciding when the supplier's copies are deleted, and asking until it confirms: [Model Execution](../model-execution/REQUIREMENTS.md#image-jobs) (MEX-47, MEX-160).
- Judging whether an image is harmless beyond the supplier's own check: [open for the whole system](../../../docs/system/privacy-and-data-lifecycle.md#erasure).
- Pictures as input, editing an image, several images for one job, other suppliers, and a choice of model by the person who gets the image.
- Being called back by the supplier, and streaming the progress of a job.

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open. No live image can be made today, so nobody is affected yet.

- **Defect:** an image whose answer lacks the result of the safety check counts as safe. fal describes that result as part of every answer, so one without it cannot be trusted, and a [boundary that cannot check refuses](../../../docs/system/security-boundaries.md#invariants). Decides: the tech lead, how. Waits: PIX-P3, PIX-59.
- **Defect:** the supplier's number for an order is lost when its answer names it in the header, but is successful with a damaged body, is too large or breaks off while it is read. Decides: the tech lead, how. Waits: PIX-P4, PIX-P5, PIX-42.
- **Defect:** what a live image cost stays an estimate for good, although fal [states the cost of each request](https://fal.ai/docs/platform-apis/v1/models/billing-events.md) in its billing records. The [system](../../../docs/system/financial-integrity.md#required-behavior) corrects an estimate when the supplier's figure can be read. Target: Images can read that record, as [Models](../models/REQUIREMENTS.md) does for a text (MOD-22), and Model Execution corrects the cost with it. It needs a key with the right to read billing. Decides: the tech lead, how. Waits: PIX-P4, PIX-11.
- **Defect:** one lost answer while a finished image is fetched throws the image away ([Model Execution](../model-execution/REQUIREMENTS.md#defects-to-fix)). For this set it means that `unavailable` tells a lasting refusal from a passing one. Waits: PIX-45.
- **Defect:** an image that fal could not make because of its own fault counts at the full amount held ([Model Execution](../model-execution/REQUIREMENTS.md#defects-to-fix)). For this set it means only that a `failed` outcome tells a server error (5xx) from any other failure. Waits: PIX-9, PIX-11.

### Questions for the owner

No new question was found. Two that decide about live illustrations are already open [for the whole system](../../../docs/system/privacy-and-data-lifecycle.md#erasure): whether the text of a passage may be sent to an image supplier at all, and whether its pictures need more than the supplier's own safety check.

### For the tech lead to find out

- **Needs clarification:** does fal do what it is asked? Its documentation does not say in full whether a shared model keeps to the private files and the hour, what a deletion that lists no files means (PIX-51 takes it as confirmed), and whether a job cancelled in the queue is charged. Recommended: one permitted live call that checks each before live illustrations are enabled. Decides: the tech lead; the owner permits the call. Waits: PIX-P5, PIX-25, PIX-40, PIX-41, PIX-51.
- **Needs clarification:** who notices that the price or the model no longer fits? The price is typed in by hand and compared with nothing, and any model is accepted, although the quote and the request suit only one that charges by the megapixel, such as `fal-ai/flux/schnell`. With another, more could be charged than was held. Recommended: accept only that model, and compare the price with fal's list when live illustrations are enabled. Decides: the tech lead. Waits: PIX-P2, PIX-4, PIX-28.
- **Needs clarification:** what goes wrong without these eight? The size limits of an image and their steps of 16, for which fal names no such rule; JPEG as the format; the number of inference steps, which is also what the supplier takes by itself; the same bytes and their SHA-256; the refusal of control characters; the supplier's error type and its own statement of type and size; the reason beside an outcome; and the billed units. Nobody was found who reads any of the last four. Recommended: log the reasons and the error type, so that an operator can see why an image failed, compare the billed units with the quote, keep a largest size, and drop the rest. Decides: the tech lead. Waits: PIX-31, PIX-33, PIX-34, PIX-46, PIX-47, PIX-48, PIX-58, PIX-60.
