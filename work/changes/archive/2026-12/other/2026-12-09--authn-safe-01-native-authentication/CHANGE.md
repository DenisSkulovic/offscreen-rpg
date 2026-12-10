# AUTHN-SAFE-01 | Native authentication correctness and simplification

**State:** Done at source scope (2026-12-10). [Review](REVIEW.md): REVISE of `d6b838983`, focused ACCEPT of `48bf369ab`; closure corrections; squash join `f9f2a1ffc` on `main`. External activation stays blocked pending real GitHub OAuth and infrastructure URL-privacy qualification; public registration and exposure remain separate owner decisions.

**Kind:** implementation, compact direct Change; one agent, sequential, no child agents.
**Commission:** owner, 2026-12-09, through the ChatGPT planner, who is also the independent reviewer. The commission also authorizes:

- a minimal exact-version dependency patch for GitHub provider deadlines, if no sufficient supported native mechanism exists;
- focused provider-free PostgreSQL proof in a uniquely assigned disposable environment.

**Integration:** `main`, squash. The commission inspected `d33284482`; construction started from `6aa96e450` (adds only DC-REQ-01 documentation). Review 01 saw `d6b838983` on `edc476c39`; the accepted candidate `48bf369ab` (published as `change/authn-safe-01-r1`, because the rebased `change/authn-safe-01` could not be updated without a force-push) is also on `edc476c39`. Closure rebased onto `a9e0b20a7` (ADM-SIMP-01, MON-RUN-01): one conflict, ADM-SIMP-01 had replaced `packages/domain/admin/src/audit.ts`, so its successor `db/queries.ts` and the Admin README now name AuthN's `src/db/queries.ts`.

**Requirements:**

- [Authn requirement set](../../../../../../packages/platform/authn/README.md#requirements);
- [identity and access](../../../../../../docs/technical/platform/identities-and-access.md);
- [session incarnation](../../../../../../docs/technical/platform/http-api-and-client-contracts.md#session-incarnation);
- [foundation closure obligations](../../../../../../docs/technical/platform/verification-programmes.md#foundation-batch-closure-obligations-2026-12-04).

Historical mechanism evidence: AUTHN-D01 `E1-DRAFT.md` at `cfa863550`. The investigation is [AUTHN-REQ-01](../2026-12-09--authn-req-01-requirements/CHANGE.md) and is not repeated.

**Shared-file ownership:** `change/repo-tools-cleanup`, the only other branch changing `pnpm-lock.yaml`, landed on main as squash `7516bab4a` (2026-12-08). Its local branch is a stale leftover, so no live assignment owns the shared dependency files.

## Mechanism cards

### T01 | Dependency alignment and compatible persistence

- **Outcome:** Better Auth 1.7.30 is installed coherently, with existing identities and sessions still compatible.
- **Scope:**
  - `better-auth`, `@better-auth/drizzle-adapter` and the `auth` CLI go to 1.7.30;
  - Authn's `zod` goes to 4.6.7;
  - Drizzle stays at 0.45.2 with its transaction patch;
  - Better Call and `APIError` resolution is verified on the server path;
  - the candidate schema is generated into scratch and compared semantically.
- **Stop:** an incompatible schema migration, an identity-key change, an incompatible token or cookie representation, or loss of Drizzle transactions.
- **Proof:**
  - a dependency resolution receipt;
  - the schema comparison;
  - `check:schema` and `check:history`;
  - the `@offscreen/db` unit suite.

### T02 | Correct native authentication lifecycle

- **Outcome:**
  - atomic user and account provisioning (`transaction: true`);
  - authoritative sign-out through a before-hook using `getSession` and `revokeSession`, returning a fixed 503 on failure;
  - refusal of caller OAuth parameters and of header-unsafe redirects with a fixed 400;
  - `disableSessionRefresh` in place of `updateAge`;
  - `logger.disabled`, `onAPIError.throw` and disabled telemetry, with an unsafe environment override refused before construction;
  - unexpected errors reach the sanitized host boundary.
- **Stop:** native hook ordering contradicts the design, typed errors are lost, revocation cannot be made authoritative, provisioning can be partial, or bespoke credential management becomes necessary.

### T03 | Bounded GitHub provider settlement

- **Outcome:** each of the three native GitHub calls has a real 5 s deadline that covers both headers and body. It comes from a native option if one suffices, otherwise from an exact-version `@better-auth/core@1.7.30` pnpm patch documented in `patches/README.md`.
- **Proof:** nine stall cases (three calls, each stalled at headers, at a success body and at an error body), with settlement, no retry and no authenticated success.

### T04 | Consolidation, focused proof and publication

- **Source cleanup:**
  - `src/admin-accounts.ts` moves to `src/db/queries.ts`;
  - the owner-tag pattern has one owner, `schemas.ts`;
  - test-only barrel exports are removed where proof is kept;
  - renewal leftovers are removed.
- **Proof:** the 16 commissioned properties, using the real SDK and disposable PostgreSQL.
- **Documentation:**
  - the Authn README and cross-package owners are reconciled;
  - external activation stays blocked.

## Evidence

Disposable PostgreSQL `postgres:18.7-trixie` in its own container on a random loopback port; never the development stack. The native suite is `pnpm --filter @offscreen/api-integration test:native` (`DB_TEST_ADMIN_URL`).

### Commissioned proof properties

The commission's literal list is not in the repository; these sixteen are the T01–T04 outcomes and the Authn requirement set, as proven. The focused ACCEPT accepted this record.

| #   | Property                                                                                       | Disposition                                                                                                                                                                                                                                                                                          |
| --- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | One SDK copy on the server path (Better Auth 1.7.30, one `better-call` 1.4.6, Authn Zod 4.6.7) | PASS: frozen lockfile; resolution receipt at `dbc10b1ce`                                                                                                                                                                                                                                             |
| 2   | Existing persisted identities, accounts and sessions stay usable                               | PASS: schema generation matches except the kept `account_provider_identity_unique`; `specimens/sdk-transition.mjs` (actual 1.7.5 SDK) — 1.7.30 accepts the 1.7.5 cookie, resolves the same user, decrypts the 1.7.5 token, re-sign-in reaches the same identity and account, revokes the old session |
| 3   | Atomic provisioning                                                                            | PASS: injected account-insert failure leaves no user, no session                                                                                                                                                                                                                                     |
| 4   | Stable identity, including concurrent first sign-ins                                           | PASS: same user on re-sign-in; four racing callbacks leave one user and one account, and at least one is authenticated                                                                                                                                                                               |
| 5   | Session issuance failure after provisioning                                                    | PASS: sanitized 500, no session cookie, nothing printed; the identity stays and the next sign-in reaches it                                                                                                                                                                                          |
| 6   | Caller OAuth parameters refused before state or provider traffic; fixed scopes                 | PASS                                                                                                                                                                                                                                                                                                 |
| 7   | Header-unsafe redirect refused (typed 400); untrusted callback refused (403)                   | PASS. Better Call's Node adapter answers a refused header itself with a plain 500 and the error text, so the narrow pre-check stays; not every transport exception reaches `sendProblem`                                                                                                             |
| 8   | Database-verified session reads without renewal; store outage distinguished                    | PASS: expired and forged 401, unreachable store 503, no renewal even through a native read without the per-call flag                                                                                                                                                                                 |
| 9   | Sign-out revokes the current session and clears the cookie; absent or stale session succeeds   | PASS                                                                                                                                                                                                                                                                                                 |
| 10  | Unconfirmed revocation withholds success and keeps the credential                              | PASS for a raised deletion, a silently suppressed deletion and a failed lookup: 503 `SIGN_OUT_UNAVAILABLE`, no `Set-Cookie`, session still valid, retry succeeds                                                                                                                                     |
| 11  | Repeated and concurrent sign-out revoke only the current session                               | PASS: three racing sign-outs (each 200, or 503 without `Set-Cookie`; at least one 200), a repeat succeeds, the user's other session stays valid                                                                                                                                                      |
| 12  | Trusted-origin and CSRF admission before any revocation                                        | PASS: foreign, `null` and missing origins with a cookie are 403; the session stays                                                                                                                                                                                                                   |
| 13  | Cross-replica rate limits                                                                      | PASS: two API replicas on one database, concurrent bursts from isolated client addresses: sign-in exactly 3×200 and 5×429, sign-out 60×200 and 10×429; scopes do not bleed                                                                                                                           |
| 14  | No raw SDK error or provider text reaches a response, redirect or process output               | PASS: raw-mount 500 is the exact Problem Details body; token-error and HTTP 500 provider answers are error redirects, an unparseable profile is a sanitized 500; the sentinel appears nowhere                                                                                                        |
| 15  | Telemetry never sent                                                                           | PASS: config refuses a truthy `BETTER_AUTH_TELEMETRY`; with a live loopback endpoint configured the product instance sends nothing, while a positive control with telemetry on does; any other destination is refused, and none was attempted                                                        |
| 16  | Each provider call settles within 5 s; shutdown waits                                          | PASS: nine stall cases (unpatched negative FAIL at `dbc10b1ce`); integrated: a stalled callback settles in about 5 s with an error redirect, and `close` waits even for a disconnected client's stalled callback before closing the database                                                         |

### Review 01 corrections

- **H01:** the suite records what it created and drops only that. Negative: with a pre-existing `game_runtime` (comment sentinel) all cases refuse and the role survives with its comment; no database was created. Partial setup: `AUTH_NATIVE_FAILPOINT=after-database` fails after creating both roles and the database, and nothing remains.
- **H02:** properties 5, 10 and 11. No logout semantics changed; no defect found.
- **H03:** property 13, native limiter only.
- **H04:** property 2.
- Output capture now passes writes through; the earlier swallowing hid the test runner's own result stream.

### Closure corrections (focused ACCEPT)

- The native suite and the transition specimen refuse any fetch destination other than the GitHub stand-in and loopback, instead of forwarding it.
- The rate-limit proof asserts exact status counts (200 and 429), not only the 429 count.
- The specimen finds the repository root by `pnpm-workspace.yaml`, so it runs from the archived path. It is historical evidence. Prerequisite: better-auth 1.7.5 is not a dependency; the run used the copy left in the workspace store by the pre-Change lockfile (`node_modules/.pnpm/better-auth@1.7.5_*`). After pruning, install the pre-Change lockfile in a scratch worktree and run it there.

### Focused checks

| Check                                                                          | Previous candidate `48bf369ab` (on `edc476c39`) | Final candidate (on `a9e0b20a7`) |
| ------------------------------------------------------------------------------ | ----------------------------------------------- | -------------------------------- |
| `test:native` (disposable PostgreSQL 18.7)                                     | PASS 19/19                                      | PASS 19/19                       |
| `specimens/sdk-transition.mjs`                                                 | PASS                                            | PASS                             |
| `@offscreen/authn test` (incl. nine stall cases)                               | PASS 13/13                                      | PASS 13/13                       |
| `@offscreen/api test`                                                          | PASS 125/125 (at `d6b838983`)                   | PASS 125/125                     |
| `@offscreen/admin test` (drift: ADM-SIMP-01)                                   | —                                               | PASS 39/39                       |
| `@offscreen/authn-web` typecheck and tests (owner scope, page identity)        | PASS, 41/41                                     | PASS, 41/41                      |
| Browser incarnation in `apps/web` (`session.test.ts`, `page-identity.test.ts`) | NOT RUN                                         | PASS 30/30                       |
| `@offscreen/api-integration test:integration`                                  | PASS 12/12 (at `d6b838983`)                     | NOT RUN (unaffected)             |
| `check:schema`, `check:history`                                                | PASS                                            | NOT RUN (unaffected)             |
| `pnpm check:structure`                                                         | PASS                                            | at the join                      |
| `@offscreen/db test`                                                           | 44/45, inherited                                | NOT RUN (unaffected)             |

Browser incarnation: the native suite (added at closure) shows the `/api/me` owner tag stable within one session and different after re-login of the same identity; the Authn Web owner-scope tests and the `apps/web` page-identity and session tests show the browser drops cached owner state when the tag changes.

The inherited `@offscreen/db` failure stays with its owner: `validates the repository migration journal` asserts 17 entries and the journal has 19; `packages/foundation/db` was the identical tree on main and the candidate (`299f9b4ae`). Not repaired here.

**Removed or moved:** `src/admin-accounts.ts` → `src/db/queries.ts` (with its test); the duplicated owner-tag pattern; the stale `updateAge` comment; the WIP header removal in `sendProblem`. `deriveOwnerTag` and `deriveOwnerTagKey` stay exported for their test consumers.

**Not run / limits:** real GitHub OAuth against a registered application; the paths outside the API (infrastructure owner). No migration, public registration, live OAuth or deployment.
