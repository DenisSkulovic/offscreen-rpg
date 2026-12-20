# `@offscreen/images`: one asynchronous image job

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md). Design: [ILL-D01](../../../work/open/image-generation/PROPOSAL.md).

One text-to-image job through fal's queue, by way of the official client (`@fal-ai/client` 1.11.0), or through a scripted generator with the same lifecycle. Each call is one bounded step (prepare, submit, status, result, acquire); the caller's durable workflow waits between them on timers and records every outcome. Admission, dispatch authorization and settlement belong to the caller and Usage.

## Source map

```text
packages/ai/images/
  src/
    index.ts          # createImageGenerator: the one public entry
    types.ts          # configuration, outcomes and the ImageGenerator interface
    request.ts        # prepare: bounds, the exact request bytes, the quote; id and model checks
    fal.ts            # the live generator over the fal client, each call through one guard
    guarded-fetch.ts  # one request per call, permit first, deadline and response bound, no client retry
    acquire.ts        # credential-free download from fal's media host, bounded
    image-format.ts   # JPEG and PNG signature and dimension checks, digest
    bounded-body.ts   # bounded body read and the call signal
    scripted.ts       # the scripted lifecycle and its generated PNG
  test/unit/          # offline specification tests; stub-fetch.mjs stands in for fal
  test/public/        # the export map, after build
```

## How it works

The fal client is given a guarded `fetch` for each call. The guard allows one request to one URL with one method. For a submission it checks that the client sends exactly the prepared bytes, then asks the caller's permit, then sends. Any response that the client would retry (429, 5xx, a redirect) and any transport failure ends the call with an error named `AbortError`, which the client neither retries nor resends to its backup host `queue.falrun.com`. This matters because `queue.submit` hard-codes its own retry policy (three retries) that `config.retry` cannot override, and fal has no idempotency key. The guard's record says whether the request was sent, what status came back and the `x-fal-request-id` and `x-fal-billable-units` headers.

A live job's charge evidence is always `unresolved`. fal publishes no per-request billed amount (its usage API aggregates by endpoint and time; requests-by-endpoint has no cost), so the caller settles a live job `unknown` with the request id and keeps its reservation held ([ILL-D01 OD-3](../../../work/open/image-generation/PROPOSAL.md#owner-decisions)). A scripted job reports its scripted cost exactly.

The scripted generator encodes the submission time and the size in its request id (`scripted-<ms>-<w>x<h>-<uuid>`), so a status read in another Worker process, after a restart, answers the same way. Its image is a grey PNG generated in memory and passed through the same validation as a downloaded one.

## Provider configuration

Live generation is **disabled** until the owner grants provider-spend permission, a privacy review of sending passage text to fal is done, and the live settlement evidence of OD-3 is decided. Nothing in this package reads the environment; the Worker composition root reads it and passes a configuration.

1. Create a fal API key for model calls. It is a secret: keep it in the Worker's secret store, never in a committed file, a log or the browser. An operator who resolves a held job looks it up with fal's [requests by endpoint](https://fal.ai/docs/platform-apis/v1/models/requests/by-endpoint.md) API (`models:requests:read`), and its spend in the [usage](https://fal.ai/docs/platform-apis/v1/models/usage.md) API (`billing:usage:read`); give those scopes to a separate operator key, not to the Worker's.
2. In fal's account settings, set the default media expiry; the generator also asks for one hour per request (`X-Fal-Object-Lifecycle-Preference`), because fal's default keeps generated files forever and publicly readable.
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
pnpm --filter @offscreen/images test:run
```

The tests are offline: the live generator gets a stub `fetch` that throws on any unexpected request.

## Known gaps

- No per-request billed amount from fal (OD-3); live settlement stays held.
- No cancellation of a queued job at its deadline (`PUT …/cancel`).
- Webhooks and streaming status are not used.
