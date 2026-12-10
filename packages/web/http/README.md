# @offscreen/web-http

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Shared native Fetch transport for web features. It is a lower-level dependency, not a feature package.

## Browser

```ts
import { ApiError, requestJson } from '@offscreen/web-http';

const home = await requestJson({
  path: '/api/stories/home',
  ownerTag,
  signal,
  schema: homeViewSchema,
  problemSchema,
});
```

`requestJson` accepts a same-origin `/api/...` path, the owner tag, `GET` / `POST` / `PUT`, an optional JSON body, an optional `AbortSignal`, an expected status (default 200), a caller-supplied response parser, the canonical Problem Details parser, and an optional quote token. It sets `X-Offscreen-Owner`, `Content-Type: application/json` when there is a body, and `X-Offscreen-Quote` only when the quote token is supplied. The owner header cannot be replaced.

The call resolves only when the HTTP status is exactly the expected status and the response parser accepts the body. GET waits 10 seconds and POST/PUT wait 15 seconds, including response-body consumption. Caller cancellation stays cancellation. A deadline becomes `ApiError` with code `timeout`.

`ApiError` carries `status` (0 when no HTTP result is usable), `code`, an optional `certainAfter`, and a fixed message. It does not include response text, cookies, tokens or URLs.

## Server

```ts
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

## Not owned here

Endpoint paths, domain schemas, query keys, cache policy, mutation and retry policy, financial recovery, session authority, feature state, SSE, and React. Features keep those. Do not add another request wrapper.
