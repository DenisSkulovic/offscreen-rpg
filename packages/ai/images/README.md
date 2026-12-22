# `@offscreen/images`: one asynchronous image job

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md). Live activation: [live illustrations](../../../work/backlog/live-illustrations/PROPOSAL.md).

One text-to-image job through fal's documented queue HTTP API, or through a scripted generator with the same lifecycle. Each call is one bounded step (prepare, submit, status, result, acquire, cancel, dispose); the caller's durable workflow waits between them on timers and records every outcome. Admission, dispatch authorization and settlement belong to the caller and Usage.

## Source map

```text
packages/ai/images/
  src/
    index.ts          # createImageGenerator: the one public entry
    types.ts          # configuration, outcomes and the ImageGenerator interface
    request.ts        # prepare: bounds, the exact request bytes, the quote; id and model checks
    fal.ts            # the live generator: submit, status and result over fal's queue HTTP API
    fal-cleanup.ts    # the live cancel and dispose requests
    http.ts           # sendOnce: one request, no redirect, deadline and bounded body
    acquire.ts        # storage-token download from fal's media host, bounded
    image-format.ts   # JPEG and PNG signature and dimension checks, digest
    scripted.ts       # the scripted lifecycle and its generated PNG
  test/unit/          # offline specification tests; stub-fetch.mjs stands in for fal
  test/public/        # the export map, after build
```

## How it works

Every call is one `fetch` through `sendOnce`: no retry, no redirect followed, a 30 s deadline and a bounded body. The submission asks the caller's permit with the exact prepared bytes first, and any end after the request may have left (a transport failure, an error status, a malformed body) is `unknown`, never retried: fal has no idempotency key. Status and result are read under the app path (`owner/alias`), as fal documents; the error response's `x-fal-request-id` and the result's `x-fal-billable-units` are kept as evidence.

`cancel` is a `PUT` on the job's `cancel` URL under the app path (the full endpoint path answers 405); `dispose` is a `DELETE` on the Platform API's `requests/<id>/payloads`, and counts as `disposed` only when every `cdn_delete_results` entry has no exception. The caller retries `dispose` until it is `disposed` or `not_found`; a job still in progress is `not_finished`.

fal's official client was tried first and replaced: its `queue.submit` hard-codes three retries on 429, 502, 503, 504 and transport errors that `config.retry` cannot override, and it resends to a backup host on a connection failure. Preventing that took a guard around its `fetch`; three plain requests are simpler.

Output files are private: every submission sets `initial_acl` default `forbid` with a one-hour expiry. A private file cannot be read with the key itself, so acquisition exchanges the key for a storage read token of five minutes (`POST https://rest.fal.ai/storage/auth/token?storage_type=fal-cdn-v3`) and sends only that token to the media host.

A live job's charge evidence is always `unresolved`. fal publishes no per-request billed amount (its usage API aggregates by endpoint and time; requests-by-endpoint has no cost), so the caller settles a live job `unknown` with the request id and keeps its reservation held ([live illustrations](../../../work/backlog/live-illustrations/PROPOSAL.md)). A scripted job reports its scripted cost exactly.

The scripted generator encodes the submission time and the size in its request id (`scripted-<ms>-<w>x<h>-<uuid>`), so a status read in another Worker process, after a restart, answers the same way. Its image is a grey PNG generated in memory and passed through the same validation as a downloaded one.

## Provider configuration

Live generation is **disabled** until the owner grants provider-spend permission, a privacy review of sending passage text to fal is done, and the live settlement evidence of OD-3 is decided. Nothing in this package reads the environment; the Worker composition root reads it and passes a configuration.

1. Create a fal API key for model calls. It is a secret: keep it in the Worker's secret store, never in a committed file, a log or the browser. An operator who resolves a held job looks it up with fal's [requests by endpoint](https://fal.ai/docs/platform-apis/v1/models/requests/by-endpoint.md) API (`models:requests:read`), and its spend in the [usage](https://fal.ai/docs/platform-apis/v1/models/usage.md) API (`billing:usage:read`); give those scopes to a separate operator key, not to the Worker's. The Worker's key also needs `models:requests:write` (`dispose`) and `assets:write`, which fal requires to delete a request's payloads and CDN files.
2. The generator asks fal for private output that expires after one hour on every request (`X-Fal-Object-Lifecycle-Preference` with `initial_acl` default `forbid`), because fal's default keeps generated files forever and publicly readable. Whether fal honors the ACL on shared model endpoints is implied by its documentation, not stated; confirm it on the first authorized live run (a second, unauthenticated read of the image URL must be refused) before enabling live generation.
3. Configure the generator:

   ```ts
   createImageGenerator({
     kind: 'fal',
     credentials: falKey, // the secret, from the Worker's environment
     model: 'fal-ai/flux/schnell', // the one supported model
     unitPriceMicrousd: 3000, // USD 0.003 per megapixel, fal's list price on 2026-12-20
   });
   ```

   Check the price on the model's [pricing page](https://fal.ai/models/fal-ai/flux/schnell) before enabling; the quote is the reservation's conservative maximum, not a charge.

4. For development and tests use `kind: 'scripted'` with a script; it reaches no network and spends nothing.

Every live submission sends `X-Fal-No-Retry: 1`, `x-app-fal-disable-fallback: true` and `X-Fal-Store-IO: 0`. Results must be read soon after completion: fal's queue keeps a result for an hour (six minutes for a large one), and the output file expires after the hour this package asks for.

## Development

```sh
pnpm --filter @offscreen/images build
pnpm test:unit --filter=@offscreen/images
```

The tests are offline: the live generator gets a stub `fetch` that throws on any unexpected request.

## Known gaps

- No per-request billed amount from fal (OD-3); live settlement stays held.
- No cancellation of a queued job at its deadline (`PUT …/cancel`).
- Webhooks and streaming status are not used.
