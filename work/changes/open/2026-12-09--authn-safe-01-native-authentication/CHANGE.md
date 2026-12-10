# AUTHN-SAFE-01 | Native authentication correctness and simplification

**State:** built candidate, awaiting independent review. T01–T04 complete; evidence below. Not joined.
**Kind:** implementation, compact direct Change; one agent, sequential, no child agents.
**Commission:** owner, 2026-12-09, through the ChatGPT planner, who is also the independent reviewer. The commission also authorizes:

- a minimal exact-version dependency patch for GitHub provider deadlines, if no sufficient supported native mechanism exists;
- focused provider-free PostgreSQL proof in a uniquely assigned disposable environment.

**Integration:** `main`. The commission inspected `d33284482`; the actual baseline is `6aa96e450`, which adds only DC-REQ-01 documentation. Branch `change/authn-safe-01`. Do not join before ACCEPT.

**Requirements:**

- [Authn requirement set](../../../../packages/platform/authn/README.md#requirements);
- [identity and access](../../../../docs/technical/platform/identities-and-access.md);
- [session incarnation](../../../../docs/technical/platform/http-api-and-client-contracts.md#session-incarnation);
- [foundation closure obligations](../../../../docs/technical/platform/verification-programmes.md#foundation-batch-closure-obligations-2026-12-04).

Historical mechanism evidence: AUTHN-D01 `E1-DRAFT.md` at `cfa863550`. The investigation is [AUTHN-REQ-01](../../archive/2026-12/other/2026-12-09--authn-req-01-requirements/CHANGE.md) and is not repeated.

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

Base: `origin/main` at rebase time (recorded in the review handoff). Disposable PostgreSQL `postgres:18.7-trixie` in its own container `authn-safe-01-pg` on a random loopback port; never the development stack.

| Proof                                                                                                                                         | Result                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @offscreen/authn test` (incl. nine GitHub stall cases; unpatched negative FAIL recorded at `dbc10b1ce`)                        | PASS 13/13                                                                                                                         |
| `pnpm --filter @offscreen/api test`                                                                                                           | PASS 125/125                                                                                                                       |
| `pnpm --filter @offscreen/api-integration test:integration` (incl. telemetry override refusal)                                                | PASS 12/12                                                                                                                         |
| `test:native`: real API, SDK 1.7.30 and PostgreSQL under the exact `game_runtime` role, full migration history, GitHub stand-in on `fetch`    | PASS 13/13                                                                                                                         |
| Mutation controls on the built Authn (`transaction: false`, no sign-out hook, no sign-in refusal, session refresh on, `onAPIError.throw` off) | each caught by its native case                                                                                                     |
| `check:schema`, `check:history`                                                                                                               | PASS                                                                                                                               |
| `pnpm --filter @offscreen/db test`                                                                                                            | 44/45; `validates the repository migration journal` FAILS on main too (expects 17 entries, journal has 19; package untouched here) |

Native cases: first-sign-in provisioning with an HttpOnly session cookie and encrypted provider token; same identity reaches the same user; four concurrent first callbacks leave one user and one account; an injected account-insert failure leaves no user and no session; caller OAuth fields and header-unsafe redirects refused with typed 400s before any state row or provider call, foreign callback 403, fixed scopes; session reads: no renewal even through a native read without the per-call flag, expired and forged sessions 401, unreachable store 503; sign-out revokes the row and clears the cookie; absent or stale session succeeds; injected revocation failure answers 503 `SIGN_OUT_UNAVAILABLE` with no `Set-Cookie`, the session still authenticates and a retry succeeds; foreign, `null` and missing origins with a cookie are refused 403 before any revocation; an unexpected SDK failure on the raw mount answers the sanitized Problem Details 500 with nothing printed; a stalled token exchange settles at about 5 s with an error redirect and no session, and `close` returns only after it, then closes the database.

**Removed or moved:** `src/admin-accounts.ts` → `src/db/queries.ts` (with its test); the duplicated owner-tag pattern (one owner, `schemas.ts`); the stale `updateAge` comment; the WIP `Set-Cookie`/`Location` removal in `sendProblem`, because the raw mount writes nothing before its handler settles. `deriveOwnerTag` and `deriveOwnerTagKey` stay exported: thirteen API, Authn and integration tests consume them.

**Not run / limits:** real GitHub OAuth against a registered application; the paths outside the API (infrastructure owner). No migration, public registration, live OAuth or deployment.
