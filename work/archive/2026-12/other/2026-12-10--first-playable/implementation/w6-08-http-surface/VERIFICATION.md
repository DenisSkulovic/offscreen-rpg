# W6-08 | Proof

All NOT RUN at planning.

- Native gates use a disposable PostgreSQL 18 behind `DB_TEST_ADMIN_URL`, a disposable Redis, and a local Temporal dev server (CLI 1.10.1 / server 1.32.2).
- Unset means NOT RUN, never PASS.
- The provider is the W6-05 scripted transport only.

| Gate             | Before        | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G01 source       | Join          | Build, typecheck and unit tests of `@offscreen/authn`, `@offscreen/stories`, `@offscreen/story-play`, `@offscreen/cache` and `@offscreen/api`. `pnpm build`, `pnpm lint:deps` (JSON report `summary.error` 0), `pnpm lint:deps:test` and ESLint on the touched packages. `domain-no-nestjs` (runtime edges) and ESLint (type imports too) refuse a domain package importing `@nestjs/*`. A closure test over the built `./schemas` entries shows no server module is reachable; the direct-edge `sql-free` and warning-severity `schemas-pure` rules do not prove this |
| G02 native (T07) | Join          | The cases below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Browser journey  | W6-09 / W6-11 | FSX §10 last row                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

## G02 cases

**Guard and identity:**

- Missing, malformed, duplicate and unequal `X-Offscreen-Owner` give 428, 400, 400 and 409, and the package spy shows zero calls.
- Re-login changes the tag. An old-tag request after re-login gets 409.
- Account A's tag with account B's cookie gets 409.

**Body bound:**

- The maximal valid body parses on both launch routes.
- One premise unit over the limit gives 422.
- An unpaired surrogate gives 422, with no admission row.
- A 300 KiB body gives 413.
- A gzip body is refused.
- A 65 KiB body on `PUT /decisions/:id` gives 413.

**Launch round trip (scripted):**

- quote → PUT → 202 → GET status → foundation → opening → `openFirstScene`;
- an identical PUT replay returns the same receipt;
- the same id with a different body → 409 `operation_conflict`;
- an expired quote → 409 `quote_expired`, with no rows;
- a forced `commitUnknown` (test hook) → 503 `outcome_unknown`, and the status GET answers from durable state;
- a missing or foreign launch → identical 404 `launch_unknown` bodies;
- `X-Offscreen-Quote` past `certainAfter` → 404 `launch_not_admitted`.

**Reads:**

- Home rule cases.
- A foreign story gives the same 404 body as a missing one.
- No DTO field outside FSX §4 (schema round trip).
- `Cache-Control: no-store` on every GET.
- The Journal excludes the foundation.
- An erased or corrupt head body gives 503 `content_unavailable`; a `busy` body gives 503 with `Retry-After`.
- Every refusal code the packages export maps to a non-500 status (type-level `satisfies` plus a table test).
- A launch whose start fails still answers 202, and the reconciler starts the pending attempt.

**Stream:**

- `ready` comes first.
- The phase changes without a hint (heartbeat path) and with one.
- A Redis restart is followed by a reconcile.
- The third stream for one user and story gets 429.
- A revoked member is closed within 15 s.
- `?owner=` is redacted in logs.

**Paid-work independence:** a dropped subscriber or broker never changes the scripted attempt's outcome or creates a dispatch (LWP §13).

## Construction receipt, T01 (2026-12-06; Change open for T02–T07)

Source: `change/w6-08-http-surface` (base `implementation/wave-vi-first-playable` `0ab0ed888`). Not joined; the Change joins once T02–T07, which wait for W6-06/07 and Wave V, are done.

- **Tests:** `@offscreen/authn` 8/8 and `@offscreen/api` 27/27. `owner-tag.test.mjs` covers:
  - 428 when the header is missing;
  - 400 for malformed, comma-joined and two-line values;
  - 409 for an unequal tag, and 200 for a matching one;
  - an old tag refused after re-login;
  - the native session id never returned.
- **Other checks:** typecheck passes for authn, api and web. Prettier was applied.
- **Baseline noise:** `no-undef fetch` in the `.mjs` tests also occurs on the unmodified `auth-me-http.test.mjs`.
- **Independent diff review:** ACCEPT WITH DEFERRED.
  - The key is derived in `createAuth`; the card has been reconciled to say so.
  - Files touched outside the card list, each minimal and needed: `authn/src/auth.ts`, `authn/src/index.ts`, and three test fixtures.
- **Deferred:**
  - T02's Problem Details filter must keep `code` when mapping the guard's `HttpException({code}, status)`.
  - T04 and T05 own the `?owner=` SSE query path.
  - The owner-tag test should use a static `node:http` import.
- **NOT RUN:** the apps/web test suite and the database-backed integration tests.
