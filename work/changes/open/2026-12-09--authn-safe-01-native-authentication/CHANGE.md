# AUTHN-SAFE-01 | Native authentication correctness and simplification

**State:** in construction, paused (usage limit). Done: T01 dependency alignment and schema comparison; T02 auth.ts, config telemetry refusal and API problem boundary (untested); T03 patch, README and nine-case deadline test (PASS, unpatched negative FAIL as expected). Open: T02 proof, T04 cleanup, native PostgreSQL suite, docs, focused commands.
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
