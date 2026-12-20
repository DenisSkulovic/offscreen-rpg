# ILL-D01 | Participant-requested passage illustrations

**State:** Exploring

**Type:** architecturally significant design proposal (rigor level 3: a new external provider, provider spend, durable binary assets). The owner selected the initiative directly on 2026-12-20, with its scope, provider, model and constraints, and asked that gates stay proportionate. **Standing:** ILL-01 (the provider capability) is under construction on `change/img-01-image-provider`, authorized by the selection as independent source work. The Story Play, API and browser increment (ILL-02 to ILL-04) waits for the baseline decisions in [owner decisions](#owner-decisions) and for USG-D02-02.

## Problem

The product already allows illustrations that never block reading or choosing, and requires a late image to attach only to the passage it was made for ([presentation](../../../docs/product/experience/reading-and-choosing.md#presentation)). Nothing generates one. The initiative is primarily an engineering example of an asynchronous external-provider job: submission, polling, unknown outcomes, financial reconciliation and durable binary storage, built as one complete, small vertical slice.

## Provider facts (read 2026-12-20)

Sources: fal's [queue](https://fal.ai/docs/documentation/model-apis/inference/queue), [inference API](https://fal.ai/docs/api-reference/inference-api), [pricing](https://fal.ai/docs/documentation/model-apis/pricing), [media expiration](https://fal.ai/docs/documentation/model-apis/media-expiration), [usage](https://fal.ai/docs/platform-apis/v1/models/usage.md) and [requests by endpoint](https://fal.ai/docs/platform-apis/v1/models/requests/by-endpoint.md) pages, the [FLUX.1 schnell API](https://fal.ai/models/fal-ai/flux/schnell/api), and the source of `@fal-ai/client` 1.11.0.

| Fact                                                                                                                                                                                                                                                                                       | Consequence                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Submit is `POST https://queue.fal.run/fal-ai/flux/schnell`; it returns `request_id`, `status_url`, `response_url`. Status is `IN_QUEUE`, `IN_PROGRESS` or `COMPLETED`; a failed or cancelled request is also `COMPLETED`, with `error` and `error_type`.                                   | `COMPLETED` is never success. The result is fetched and validated.                                                                                                                                                                                                                                     |
| There is no idempotency key and no deduplication.                                                                                                                                                                                                                                          | A submit that may have reached fal is never repeated.                                                                                                                                                                                                                                                  |
| The SDK's `queue.submit` passes its own retry policy (3 retries on 429, 502, 503, 504 and transport errors) that `config.retry` cannot override, and `fetchWithBackupDomain` resends to `queue.falrun.com` on a connection failure.                                                        | The SDK is given a guarded `fetch` that permits exactly one request per call and stops every SDK retry and host fallback.                                                                                                                                                                              |
| fal's queue retries a request up to 10 times on 503, 504 and connection errors; `X-Fal-No-Retry: 1` disables it. Model fallback is on by default and reroutes to another endpoint at that endpoint's price; `x-app-fal-disable-fallback: true` disables it.                                | Every submit sends both headers.                                                                                                                                                                                                                                                                       |
| Billing is per successful output: FLUX.1 schnell is USD 0.003 per megapixel (rounding not stated). Server errors are never billed; 4xx billing is not stated. The pricing estimate "does not lock the price" and "can differ" from the bill.                                               | The reservation is a conservative maximum: whole megapixels rounded up, at the configured unit price.                                                                                                                                                                                                  |
| **No API returns the billed amount of one request.** The usage API aggregates by endpoint and time bucket; requests-by-endpoint gives status and duration without cost. `X-Fal-Billable-Units` counts units, not dollars.                                                                  | A live job cannot be settled `charged` with exact supplier evidence. It is settled `unknown` with its request id, so its whole reservation stays held ([USG-24](../../../packages/commerce/usage/REQUIREMENTS.md#required-behavior)) and its image is never published. Live generation stays disabled. |
| The queue keeps a result for 1 hour after completion (6 minutes for a result of 10 KB or more). Output files live forever and publicly readable unless `X-Fal-Object-Lifecycle-Preference` sets an expiry; `X-Fal-Store-IO: 0` stops fal storing the request payload (90 days by default). | The result is fetched and the image acquired within minutes of completion. Every submit asks fal to expire its output after 1 hour and not to keep the payload, which carries story text.                                                                                                              |
| Output images are served from `fal.media` and its subdomains (`v3.fal.media`, `v3b.fal.media`). The safety checker returns a black image and `has_nsfw_concepts: true`.                                                                                                                    | Acquisition fetches only `https:` URLs on `fal.media` or a subdomain, follows no redirect and discards a flagged image.                                                                                                                                                                                |

## Owner decisions

The owner's brief settles the provider, the model, the vertical slice and the financial stance. These remain for the baseline (ILL-02 onward); ILL-01 depends on none of them.

- **OD-1 Who may request, and how often.** Proposed: a participant with play capability may request one illustration of any published passage of the story; a second request for that passage returns the existing illustration, and a new one is admitted only after the earlier one ended in a failure with every outcome known.
- **OD-2 Who pays.** Proposed: the participant's account, through Usage, exactly like a step: the request carries the maximum shown to the participant, the account bears the cost only when the illustration is published, and a failure is borne by the platform ([failures are free](../../../docs/product/policies/charges-and-spending.md#invariants)). An illustration does not count as a daily step.
- **OD-3 Live settlement.** Proposed: as above, a live job settles `unknown`, holds its reservation and never publishes until an operator resolves it with evidence (USG-31). Live generation is off by configuration until fal offers per-request billed amounts or the owner approves another evidence rule, and needs separate spend permission and a privacy review.
- **OD-4 Erasure.** Proposed: erasing a story fails its pending illustrations, removes their asset references and keeps their financial records; deleting the stored bytes needs a delete operation that object storage does not have (OBJ-28), recorded as a gap until erasure has a caller.

## Design

### Units

| Unit                                                          | Change                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@offscreen/images` (new, `packages/ai/images`, prefix `PIX`) | One image job with one provider: validated request, exact wire, guarded single-send submit, one-request status and result reads, trusted acquisition and image validation. A live fal generator and a scripted generator with the same lifecycle. No Usage, database or Temporal dependency. |
| `@offscreen/story-play`                                       | The illustration: admission with its Usage operation, the illustration record, its Workflow and Activities, attachment to its passage, the authorized asset read, the story view's illustration state, erasure.                                                                              |
| `apps/api`, `apps/worker`                                     | Routes for request and image read; Worker registration and composition of the generator and object storage.                                                                                                                                                                                  |
| `@offscreen/web-story-play`                                   | The illustration in the passage, with pending and failed states and a request control.                                                                                                                                                                                                       |
| Object storage platform (`OS`)                                | No expiry rule covers the `illustrations/` key prefix.                                                                                                                                                                                                                                       |

Usage and object storage need no change: Usage is already source-agnostic (route `image` / `fal` / `fal-ai/flux/schnell`), and write-once `putIfAbsent` with bounded `get` covers the asset.

### The job lifecycle

Each fact is committed separately in Story Play's illustration record, and each step reads it before it acts:

1. **Admitted.** The request command, inside `financeTransaction`, checks play capability on the published passage, opens a Usage operation (task key `story-play:illustration:<id>`, one allocation of the configured maximum on route `image`/`fal`/model), reserves its one attempt and inserts the illustration (`admitted`). The prompt is derived here from the passage's published text, bounded (PIX-20), and stored on the record.
2. **Authorized.** An Activity authorizes the attempt (USG-19) and records `authorized` in the same transaction. Only the call that made that change submits; a restart that finds `authorized` without a request id does not submit again: it ends `submit_unknown`.
3. **Submitted.** The generator's `submit` sends once with the permit. `accepted` records the request id (`submitted`). `not_sent` releases the attempt with proof (USG-21) and fails the illustration. `unknown` settles the attempt `unknown` (with the request id when an error response carried one) and records `submit_unknown`: held, never resubmitted, resolved only by an operator.
4. **Completed.** The Workflow polls `status` through a short Activity (one request, no SDK retry) and waits between polls on a durable timer with backoff (2 s doubling to 30 s), up to the job deadline (10 minutes). Past the deadline the illustration is `timed_out`: the attempt is settled `unknown` with its request id. The provider's image URL (PIX-24) is passed straight from the result Activity's record to acquisition and never enters Workflow history.
5. **Retrieved.** `COMPLETED` with an error, or a result that is missing, expired or invalid, ends the job `failed` and settles the attempt with the generator's charge evidence. A valid result moves on at once.
6. **Settled.** Scripted: `charged` at the script's exact cost with the request id as effect identity. Live: `unknown` with the request id and the billable units as measurements (OD-3).
7. **Acquired.** An Activity downloads the image from its trusted URL, validates format, size and dimensions, and writes it with `putIfAbsent` under `illustrations/<illustration id>`. `already-exists` or `unavailable` is settled by reading the key back and comparing its SHA-256; only matching bytes count as stored. The record then holds the key, digest, size, type and dimensions (`acquired`). A provider URL is never stored as the asset.
8. **Published.** Under Story Play's lock, the illustration publishes only when the story still exists, the requester is still a participant with play capability, the passage is still the one it was made for, and Usage reports the operation deliverable; publication closes the operation as delivered. A blocked publication ends `withheld` with its financial records kept and its image unpublished.

The Workflow is keyed by the illustration id (`illustration/<id>`), so a duplicate start is refused by Temporal and every Activity is idempotent by the record's state. Its arguments are the illustration id only: no prompt, URL or bytes enter Temporal history.

### Serving the asset

`GET /stories/:storyId/illustrations/:illustrationId` checks, on every request, that the reader is a current participant of an unerased story and the illustration is published, then streams the stored bytes with `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` and the stored content type. Acquisition checks the format's header and dimensions, not the whole image, so the browser must never sniff the bytes as anything else. The key is never shown to the browser and is not authorization.

## Alternatives

- **fal webhooks instead of polling.** Rejected for the first slice: it needs a public authenticated endpoint and signature verification, and still needs polling for a lost webhook. Polling with durable timers is the learning target.
- **Raw `fetch` instead of the SDK.** Simpler to bound, but the owner chose the official SDK; the guarded `fetch` keeps the SDK and removes its retries and fallback.
- **Settle live jobs from the pricing estimate or unit price × billable units.** Rejected: an estimate is not a charge ([distinct quantities](../../../docs/system/financial-integrity.md#invariants)) and account discounts make the product inexact.
- **Store images through Temporal Payloads.** Rejected: payloads expire with history retention (OS-8); assets must not.

## Plan

| Issue  | Outcome                                                                                                                                                                             | Depends on                                                                                                                     |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| ILL-01 | `@offscreen/images`: requirements, specification tests, fal and scripted generators, acquisition and validation, provider configuration guide                                       | nothing                                                                                                                        |
| ILL-02 | Story Play: product and component requirements, illustration record and migration, admission, Workflow and Activities, publication, asset read, erasure; scripted durable scenarios | baseline (OD-1 to OD-4); USG-D02-02 (allocations) on the branch it builds on; migration number coordinated with TP and USG-D02 |
| ILL-03 | API routes and Worker composition; scripted generator in development                                                                                                                | ILL-02                                                                                                                         |
| ILL-04 | Browser: illustration, pending and failed states, request control                                                                                                                   | ILL-03                                                                                                                         |

## Verification

| Scenario                                                                                         | Level                                                            | Issue  |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- | ------ |
| Submit sends once; SDK retries and backup host never send again; permit refused sends nothing    | unit, stubbed fetch                                              | ILL-01 |
| Lost submit response is `unknown`, with the request id when one arrived                          | unit                                                             | ILL-01 |
| `COMPLETED` with an error, an invalid result, an expired result and a flagged image are failures | unit                                                             | ILL-01 |
| Acquisition refuses untrusted hosts, redirects, wrong type, oversize and dimension mismatch      | unit                                                             | ILL-01 |
| Successful scripted submission, polling, storage and attachment                                  | durable, Temporal test server, PostgreSQL, memory object storage | ILL-02 |
| Duplicate request and interrupted execution do not submit again                                  | integration and durable                                          | ILL-02 |
| Delayed completion past the deadline, provider failure and expired result end safely             | durable                                                          | ILL-02 |
| Unknown financial outcome keeps the hold and the image unpublished                               | integration                                                      | ILL-02 |
| Unauthorized asset read is refused                                                               | API integration                                                  | ILL-03 |
| Pending or failed artwork never blocks reading or choosing                                       | browser                                                          | ILL-04 |

## Production-hardening gaps

- Live settlement evidence (OD-3): fal exposes no per-request cost.
- Cancelling a job at its deadline (`PUT …/cancel`) to stop a queued job being billed.
- Physical deletion of erased images (OD-4).
- Content moderation beyond fal's safety checker, and a privacy review of sending passage text to fal.
- An `unknown` submission without a request id (a lost response before any header) cannot be looked up at fal; its hold needs an operator rule (manual review against fal's aggregate usage, or a written-off liability), decided before live activation.
- Concurrency limits for live jobs beyond Usage's live restriction (USG-50).
