# @offscreen/web-http

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Shared native Fetch transport and event stream for web features. Its source files are listed in [Files](REQUIREMENTS.md#files). It is a lower-level dependency, not a feature package.

## Browser

```ts
import {
  ApiError,
  isOwnerRefusal,
  problemSchema,
  requestJson,
} from '@offscreen/web-http';

const home = await requestJson({
  path: '/api/stories/home',
  ownerTag,
  signal,
  schema: homeViewSchema,
  problemSchema,
});
```

`requestJson` accepts a same-origin `/api/...` path, the owner tag, `GET` / `POST` / `PUT`, an optional JSON body, an optional `AbortSignal`, an expected status (default 200), a caller-supplied response parser, `problemSchema` (or an extension of it for a refusal with its own field), and an optional quote token. It sets `Accept: application/json`, `X-Offscreen-Owner`, `Content-Type: application/json` when there is a body, and `X-Offscreen-Quote` only when the quote token is supplied. The owner header cannot be replaced.

The call resolves only when the HTTP status is exactly the expected status and the response parser accepts the body. GET waits 10 seconds and POST/PUT wait 15 seconds, including response-body consumption; a body over 4 MiB is not decoded (`response_too_large`). Caller cancellation stays cancellation. A deadline becomes `ApiError` with code `timeout`. Invalid caller input (a path outside `/api/`, a bad header value, an unserializable body, a bad origin) throws a `TypeError` before anything is sent.

`ApiError` carries `status` (0 when no response arrived; the response status once headers arrived, even if the body then failed), `code`, the refusal's `problem` document as the caller's schema validated it, and a fixed message. It does not include response text, cookies, tokens or URLs.

`keepStreamOpen` keeps one `EventSource` open until the caller's signal aborts, opening it again after a refused answer ([WH-29 to WH-31](REQUIREMENTS.md#required-behavior)). The caller listens to its events and reads the resource again.

## Server

```ts
import { problemSchema } from '@offscreen/web-http';
import { requestJson } from '@offscreen/web-http/server';

const home = await requestJson({
  origin: apiOrigin,
  cookie,
  path: '/api/stories/home',
  ownerTag,
  schema: homeViewSchema,
  problemSchema,
});
```

The server entry is `server-only`. It uses the same executor as the browser. The caller passes the internal origin and the incoming cookie. The module does not read environment, session or identity state.

## Development

`isOwnerRefusal` is the one session-end classifier (401, or 409 `web_owner_changed`). Feature packages import it from this package. `retryTransientOnce` is the one retry rule of a read, which the session scope of `@offscreen/authn-web` sets as the default.

`pnpm test:unit --filter=@offscreen/web-http` runs the specification tests, titled by the `WH` IDs they prove: each source file has its spec beside it, `test/public/` checks the exports and `test/fixtures/` holds shared data. WH-9 is proven by Web's WEB-41 telemetry test: the host's `fetch` instrumentation carries trace context.
