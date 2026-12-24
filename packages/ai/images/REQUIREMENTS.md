# Images requirements

Component requirements of `@offscreen/images`, ID prefix `PIX`. **Owns:** one asynchronous text-to-image job with one provider: the validated request and its exact wire, its conservative quote, the single-send submission, the one-request status and result reads, the supplier's charge evidence, and the trusted acquisition and validation of the generated image; a live fal generator and a scripted generator with the same lifecycle. **Does not own:** admitting, authorizing and settling the job's spending ([Usage](../../commerce/usage/REQUIREMENTS.md), composed by its caller under [financial integrity](../../../docs/system/financial-integrity.md)); the job's durable record, polling schedule, storage key and publication (the caller, [Story Play](../../domain/story-play/REQUIREMENTS.md)); storing the bytes ([Object Storage](../../foundation/object-storage/REQUIREMENTS.md)). The source map and development notes are in the [README](README.md).

## Purpose

Turn one admitted illustration into a validated image, or into a truthful account of what is not known, sending the paid request at most once and only with the caller's permission ([dispatch](../../../docs/system/financial-integrity.md#required-behavior), [unknown outcomes are read, never repeated](../../../docs/system/durability-and-recovery.md#required-behavior)). Each call is one bounded step that a durable caller can schedule between timers: nothing here waits for a job to finish. Consumers: Story Play's illustration Activities (ILL-D01 ILL-02) and the Worker that composes the generator.

## Services

Images is one service ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). `fal` and `scripted` are two clients with one port behind it, and the permit check exists once, in the service. PIX-1, PIX-17 and PIX-19 to PIX-22 hold for the package as a whole.

| Service                 | Responsible for                                                                                                           | Statements                                | May call | Not its job                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | -------- | ----------------------------------------------------------------- |
| `ImageGeneratorService` | One provider image job: price it, send it at most once with the caller's permit, then read, cancel, delete or download it | PIX-2 to PIX-16, PIX-18, PIX-23 to PIX-27 | none     | Paying for the job, storing the image, deciding when to ask again |

## Files

Paths are relative to `src/` ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder       | Holds                                                                           | May import from                   |
| ------------ | ------------------------------------------------------------------------------- | --------------------------------- |
| `./`         | The public surface and its wiring                                               | `image-job/`, `fal/`, `scripted/` |
| `image-job/` | One image job: its service, its contract and the provider-independent decisions | none                              |
| `fal/`       | The live provider                                                               | `image-job/`                      |
| `scripted/`  | The provider that reaches no network                                            | `image-job/`                      |

| File                                   | Its job                                                                                                              | Must not hold                                                                                       |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `index.ts`                             | The public surface (PIX-17), with the factory's signature                                                            | Choosing or constructing a generator, which is `images.module.ts`                                   |
| `images.module.ts`                     | `createImageGenerator`: checks the configuration's kind and connects the service to that kind's client (PIX-1)       | What a valid credential, model or price is: `fal/fal-job.rules.ts` and `image-job/request.rules.ts` |
| `image-job/image-generator.service.ts` | `ImageGeneratorService`: the caller's permit, the abort signal and the request id are checked before any client call | Anything one provider does or answers, which is its client                                          |
| `image-job/image-generator.types.ts`   | The configuration, the outcomes, the `ImageGenerator` interface and the port a provider client implements            | What one HTTP request gave, which is `fal/http.types.ts`                                            |
| `image-job/request.rules.ts`           | The bounds, the exact request bytes, the quote and the shapes of a model id and a request id                         | Checks of a returned image, which are `image-job/image-format.rules.ts`                             |
| `image-job/image-format.rules.ts`      | Whether bytes are the expected image: type, signature, dimensions and digest (PIX-14)                                | What a download's HTTP status means, which is `fal/fal-media.rules.ts`                              |
| `fal/fal-image.client.ts`              | `FalImageClient`: fal's queue, Platform, storage token and media requests, their headers and body bounds             | Reading an answer, which is the three `fal/*.rules.ts` files                                        |
| `fal/single-send.client.ts`            | `SingleSendClient`: one physical request with no redirect, the call deadline and a bounded body (PIX-7, PIX-22)      | Any fal address or header, which is `fal/fal-image.client.ts`                                       |
| `fal/http.types.ts`                    | One request and what it gave                                                                                         | Job outcomes, which are `image-job/image-generator.types.ts`                                        |
| `fal/http-body.mapper.ts`              | Response bytes as JSON, and whether that is a record                                                                 | What a field means, which is the `fal/*.rules.ts` file of that answer                               |
| `fal/fal-job.rules.ts`                 | The live configuration check, and what submit, status and result answers mean, with their charge evidence            | Cancel and dispose answers, which are `fal/fal-cleanup.rules.ts`                                    |
| `fal/fal-cleanup.rules.ts`             | What cancel and dispose answers mean (PIX-25, PIX-26)                                                                | Submit, status and result answers, which are `fal/fal-job.rules.ts`                                 |
| `fal/fal-media.rules.ts`               | Which media URL is trusted, and what the token and download answers mean (PIX-13)                                    | Validating the image's bytes, which is `image-job/image-format.rules.ts`                            |
| `scripted/scripted-image.client.ts`    | `ScriptedImageClient`: the port answered from the script, with a clock and a generated image (PIX-15)                | The answer at each step, which is `scripted/scripted-job.rules.ts`                                  |
| `scripted/scripted-job.rules.ts`       | The scripted request id and what a scripted job answers at each step                                                 | Permit or request-id checks, which are the service's                                                |
| `scripted/scripted-png.mapper.ts`      | A grey PNG of a given size                                                                                           | Validating it, which is `image-job/image-format.rules.ts`                                           |

## Required behavior

**Configuration.** The interface specification is `ImageGeneratorConfig` in [`src/image-job/image-generator.types.ts`](src/image-job/image-generator.types.ts).

- **PIX-1** `createImageGenerator(config)` returns a generator of kind `fal` or `scripted`. A configuration with another kind, an empty credential, a model that is not a fal endpoint id (`owner/alias`, optionally followed by `/path` segments of letters, digits, `.`, `_` and `-`) or names the `workflows` or `comfy` namespace, or a unit price that is not a positive safe integer of micro-USD per megapixel throws `TypeError` and sends nothing.
- **PIX-2** A generator reports its billing supplier, `fal` or `scripted`, and its configured model. Consumer: the caller's Usage route (source `image`, the supplier, the model).

**Request.** Constrained by [the amount held derives from the exact final request](../../../docs/system/financial-integrity.md#required-behavior).

- **PIX-3** `prepare({ prompt, width, height })` returns the job's exact request bytes, their SHA-256 and the quote. The request asks for one image of exactly that width and height, four inference steps, JPEG output, the provider's safety checker on and the queued (not synchronous) mode. The same request gives the same bytes.
- **PIX-4** The quote is the configured unit price times the image's area in megapixels rounded up to a whole megapixel, in micro-USD.
- **PIX-5** A prompt that is empty, longer than the prompt bound or contains a control character other than a line feed, or a width or height outside the dimension bounds or not a multiple of 16, throws `RangeError` and returns nothing.
- **PIX-27** `fitPrompt(text)` returns the text made valid for `prepare`: every control character other than a line feed replaced by a space, then cut to the prompt bound (PIX-20) at a character boundary, never inside a UTF-8 sequence. It owns the bound for consumers that build a prompt from text they do not control; text that is already valid is returned unchanged, and a text of no characters returns no characters (which `prepare` refuses, PIX-5).

**Submission.** Constrained by [each physical send is authorized individually and at most once](../../../docs/system/financial-integrity.md#required-behavior). Interface: `SubmitOutcome` in [`src/image-job/image-generator.types.ts`](src/image-job/image-generator.types.ts).

- **PIX-6** `submit(prepared, { permit, signal })` passes the exact request bytes to the caller's synchronous permit before any I/O. If the permit does not return `true` or the signal is already aborted, nothing is sent and the outcome is `not_sent`. The bytes sent are exactly the bytes the permit saw.
- **PIX-7** A submission makes at most one physical request, whatever its response: no retry, no other host and no redirect followed. Status, result and acquisition reads make one request each in the same way.
- **PIX-23** A live submission goes to the configured model's queue endpoint on `queue.fal.run` with the credential only in the `Authorization` header and asks the provider not to retry it (`X-Fal-No-Retry: 1`), not to fall back to another endpoint (`x-app-fal-disable-fallback: true`), not to keep the request payload (`X-Fal-Store-IO: 0`) and to expire its output files after one hour and keep them private to the account (`X-Fal-Object-Lifecycle-Preference` with `initial_acl` default `forbid`).
- **PIX-8** A successful response carrying a request id gives `accepted` with that id. Any other end after the request may have been sent (a transport failure, the call deadline, an abort during the request, an error status or a malformed body) gives `unknown`, with the request id when the response carried one, and is never `not_sent`.

**Status and result.** Constrained by: a provider job reporting completion is not by itself success. Interfaces: `StatusOutcome` and `ResultOutcome` in [`src/image-job/image-generator.types.ts`](src/image-job/image-generator.types.ts).

- **PIX-9** `status(requestId)` makes one read: `queued`, `running`, `completed`, or `failed` with the provider's error type when the provider reports the job completed with an error. The provider's answer that the request does not exist gives `not_found`; any other failure gives `unavailable`. It never sends a job.
- **PIX-10** `result(requestId)` makes one read. A response with exactly one image, an `https:` URL and no other image gives `succeeded` with the image's URL, its declared type and dimensions, and whether the safety checker flagged it. A response that is not that shape gives `invalid`; the provider's answer that the result does not exist (expired or unknown) gives `expired`; any other failure gives `unavailable`.
- **PIX-11** Every `succeeded`, `invalid` and `failed` outcome carries the charge evidence of its job: a live job's evidence is `unresolved` with the request id as the effect identity and the provider's billable units when it reported them, because fal reports no per-request billed amount; a scripted job's is `exact` with the request id, at its scripted cost for a result and at zero for a failure.
- **PIX-12** A request id given to `status`, `result`, `cancel` or `dispose` that is not 1 to 128 letters, digits and `-` throws `TypeError` and sends nothing.

**Cancellation and disposal.** Constrained by [erasure reaches every copy](../../../docs/system/privacy-and-data-lifecycle.md#erasure). Interfaces: `CancelOutcome` and `DisposeOutcome` in [`src/image-job/image-generator.types.ts`](src/image-job/image-generator.types.ts).

- **PIX-25** `cancel(requestId)` makes one request asking the provider to stop the job (live: `PUT` on the job's `cancel` URL under its model's owner and app on `queue.fal.run`). It gives `cancelled` when the provider removed the queued job, `cancel_requested` when the job was running and may still complete, `finished` when it had already completed, `not_found` when the provider knows no such job, and `unavailable` otherwise. No outcome is evidence of what the job was charged.
- **PIX-26** `dispose(requestId)` makes one request asking the provider to delete the job's stored request and output data, including its generated images (live: `DELETE https://api.fal.ai/v1/models/requests/<id>/payloads`). It gives `disposed` only when the provider confirms every output file deleted, `not_finished` when the job is still in progress, `not_found` when the provider knows no such job, and `unavailable` otherwise, including a deletion the provider reports as partial. A repeated call is safe.

> **Needs clarification:** whether fal honors what a live job asks for (private output with `initial_acl` `forbid`, the one-hour expiry, and deletion of every output file, including what an empty deletion report means), and whether a cancelled queued job is billed. fal documents none of these fully; one live call qualifies them.

**Acquisition.** Constrained by [untrusted input](../../../docs/system/security-boundaries.md) and [bounded reads](../../../docs/system/performance-and-capacity.md#required-behavior). Interface: `AcquireOutcome` in [`src/image-job/image-generator.types.ts`](src/image-job/image-generator.types.ts).

- **PIX-13** `acquire(image, expected, { signal })` fetches a live image only from an `https:` URL whose host is `fal.media` or one of its subdomains, without following a redirect; any other URL gives `refused` and sends nothing. Because the output is private (PIX-23), it first exchanges the credential for a storage read token of at most five minutes and sends only that token with the download; an exchange that gives no token gives `unavailable` and downloads nothing, its reason saying what happened: the request's failure (`transport`, `deadline`, `aborted`, or `malformed` past its bound), `http_status` for an answer other than 200, or `malformed` for a 200 answer with no usable token.
- **PIX-14** The image is `acquired` with its bytes, SHA-256, content type and dimensions only when the response is successful, its declared type is `image/jpeg` or `image/png`, its bytes begin with that format's signature, its encoded dimensions equal the expected width and height, and it is at most the image bound. A larger body is abandoned when the bound is passed. Any other body gives `invalid`; the provider's answer that the file does not exist gives `expired`; any other failure gives `unavailable`.

**Scripted generator.** Consumer: Story Play's durable specification tests and provider-free development.

- **PIX-15** A scripted generator reaches no network and runs the same lifecycle from its script: the submission is accepted or its response is lost (with or without a request id); the job reports `queued`, then `running`, then completes after the scripted delay from its submission, measured from the submission time carried in its request id, so any process answers it the same; the result succeeds, succeeds flagged by the safety checker, fails or has expired; and the image is valid or invalid. Its image is a PNG of the requested dimensions, acquired through the same validation as a live one. Its `cancel` and `dispose` answer from the script, `cancelled` and `disposed` by default.

**Failures.** Constrained by [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants).

- **PIX-16** An outcome's reason is a fixed label. No outcome reason, error or thrown message carries the prompt, the credential or a provider response body.
- **PIX-24** A `succeeded` outcome carries the provider's image URL unchanged, because acquisition needs it whole. It is a short-lived link to private generated content: the caller passes it to `acquire` and does not log it, record it in durable execution history or keep it after the job.

**Public surface.**

- **PIX-17** `@offscreen/images` exports at runtime exactly `createImageGenerator` and `fitPrompt`, and the types `ChargeEvidence`, `ImageGenerator`, `ImageGeneratorConfig` and `PreparedImageJob`; the outcome types are reachable through `ImageGenerator`'s method signatures. Nothing else is exported.

## Invariants

- **PIX-18** A generator never sends a job except from `submit`, with its caller's permit. (inspection)
- **PIX-19** The package holds no module-level state and makes no call to Usage, a database or Temporal; each generator belongs to the code that created it. (inspection)

## Bounds

- **PIX-20** **Limit:** a prompt is 1 to 2,000 UTF-8 bytes; width and height are 256 to 1,024 pixels; one image per job. Policy: `PROMPT_MAX_BYTES`, `DIMENSION_MIN` and `DIMENSION_MAX` in [`src/image-job/request.rules.ts`](src/image-job/request.rules.ts).
- **PIX-21** **Limit:** an acquired image is at most 8 MiB; a provider response body is at most 256 KiB. Policy: `IMAGE_MAX_BYTES` in [`src/fal/fal-image.client.ts`](src/fal/fal-image.client.ts), `RESPONSE_MAX_BYTES` in the same file.
- **PIX-22** **Limit:** every request ends within the call deadline of 30 s. Policy: `CALL_DEADLINE_MS` in [`src/fal/single-send.client.ts`](src/fal/single-send.client.ts). (inspection)

## Not required

- Waiting for a job, the polling schedule and the job deadline: the image job in [Model Execution](../model-execution/REQUIREMENTS.md#image-jobs) (MEX-35 to MEX-39), sequenced by its consumer's Workflow.
- Webhooks, streaming status and cancellation: production-hardening gaps of ILL-D01.
- Other providers, models, image editing, several images per job and a model choice by the participant.
- Settling the job's charge: the caller reports this evidence to Usage.
