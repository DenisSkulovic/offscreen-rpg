# ADM-D01 A | Development-only staff shell, exact account finder and durable disclosure audit

**State: READY (dependency-gated), not commissioned.** Independent readiness review 2026-12-07 against main `586d07efc8428a6e0b58a1b0799eb0fd2e11bc00`: no Critical or High. Nothing in this Change exists in source. Every proof is NOT RUN. Wave V checkpoint `56c5a11a493253d9ca7e032528f8783afa67d10c` is an ancestor of this main; the migration journal tail is `0007_story_publication`. Activation and native lab proof still need the DEV launcher Change, which was re-checked and still does not exist. This review does not commission ADM. [SOURCE-MAP](SOURCE-MAP.md), [TASKS](TASKS.md), [PROOF](PROOF.md).

## Authority

- Owner ratification of ADM-D01 **A** on 2026-12-06 against `0b05212e5d1ebff1f022e643f665f74e2ae41801`: [E1-DRAFT](../../../designs/open/administration/E1-DRAFT.md) §7 (physical target, native staff admission, owner read contracts, durable audit), §9 (counterpart conditions, D3), §10 (proof). D3 keeps the final native session recheck; M3 is not reopened.
- **Not authorized here:** B1 (Stories seam preserved, not ratified for construction), B2, C, any finance access, any production staff activation, any real grant, deployment, live data, paid call or migration number reservation.
- Commission, a worktree and a target branch do not exist; the coordinator creates them at commission.

## Outcome

In a disposable development lab started through the DEV launcher, a verified staff principal holding two exact, expiring, process-immutable development grants can open `/control`, type an exact local user reference and see exactly `{userId, createdAt, observedAt}` for that account. Every disclosure is preceded by an acknowledged INSERT into an INSERT-only audit table. Everything else answers without disclosure. The ordinary API and web, the release `main.js` and every other player route are unchanged.

| # | Capability | Done when |
|---|---|---|
| 1 | Shell and self | `GET /api/admin/me` returns the actor's own unexpired action names; `/control` renders a shell only when it succeeds. |
| 2 | Exact account finder and summary | `GET /api/admin/accounts/:userId` per the order below; native HTML form navigates to an opaque ID; no list, search or count. |
| 3 | Immutable grants | Config validated once at start; closed A action set; whole-tuple matching; no union. |
| 4 | AuthN-owned projection | New narrow AuthN read returns only `user.id` and `user.createdAt`. |
| 5 | Durable audit | `admin.access_audit`, INSERT-only for `game_runtime`, one acknowledged insert per disclosure or designated denial, before release. |
| 6 | Release and custody boundary | Ordinary entry never registers Admin; the dev entry refuses without the launcher-supplied activation and a matching environment identity. |

Out of A: Stories membership (B1), attempts (B2), finance (C), audit UI or export, case tracker, dashboards, writes, impersonation, a Better Auth Admin plugin, a separate session or token system, a grant table or grant UI, a generic policy engine, a new database pool, a Worker and a new deployable.

## Dependencies

| Dependency | Gates | Status |
|---|---|---|
| Wave V on the target | T03 and T07 | Satisfied on this main. Journal tail `0007_story_publication`; `registry/index.ts` exports stories and story-play. The audit migration still takes the next free index at dispatch. No number is reserved. |
| DEV launcher opt-in Change | Activation and native lab proof, not source construction | **Requested, not commissioned, does not exist.** Re-checked 2026-12-07: `scripts/dev-actions.sh` `api-start` still runs only `node dist/src/main.js`. The request in [dossier §9](../../../designs/open/administration/E1-DRAFT.md#counterpart-planning-requests-2026-12-06) is unchanged. A's source proof does not substitute for DEV qualification. |
| Stories reads (`readMembershipForPair`, `readStoryRootSummary`) | B1 only | Still absent from `packages/domain/stories`. The §9 request stands. A has no Stories import. |
| MONO-D01-04 script cleanup | New package scripts and test layout | Joined on this main. New packages use its Family A target. |

## Physical shape (placement per dossier §9; checked against `packages/README.md` and the architecture laws)

```text
packages/platform/authn/src/accounts/      NEW  AuthN-owned exact grant predicate + id/createdAt read
packages/domain/admin/                     NEW  @offscreen/admin  (./ , ./schemas , ./db)
  src/index.ts  src/access/  src/accounts/  src/audit/  src/schemas/  src/db/tables.ts  src/db/queries.ts
packages/web/admin/                        NEW  @offscreen/admin-web  (screens only)
apps/api/src/modules/admin/                NEW  module, controller, admission guard (thin)
apps/api/src/admin-dev-main.ts             NEW  explicit development composition entry
apps/api/src/{app.module,app,server}.ts    EDIT optional extra-module list; no flag, no env read
apps/web/app/(control)/control/...         NEW  thin routes;  apps/web/src/server/admin.ts  NEW server fetch
tools/db-migrations/src/registry/admin.ts  NEW  + index export, baseline, identity test (serialized)
packages/foundation/db/migrations/<next>_admin_access_audit.sql  NEW (number: first free after Wave V)
```

Edges: `@offscreen/admin` -> `@offscreen/authn` (public) and `@offscreen/db`; `@offscreen/authn` -> `@offscreen/db` (type only, new); `@offscreen/admin-web` -> design-system and `@offscreen/admin/schemas`; `apps/api` -> `@offscreen/admin`; `apps/web` -> `@offscreen/admin-web`, `@offscreen/admin/schemas`. AuthN never imports Admin. No Nest, app, web or provider import inside `packages/domain/admin`. Estimate: 28–38 source/test/config files excluding generated SQL metadata and lockfile (dossier §7: 20–35).

## Security contract (the exact behavior; PROOF asserts each line)

### Grant tuple and configuration

Document, strict JSON, read once at process start, frozen:

```json
{ "version": 1, "environment": "<checkout project name>", "grants": [
  { "designationId": "d-001", "actorUserId": "<AuthN user.id>", "action": "control.enter",
    "resource": null, "purpose": "development-fixture-diagnostic", "expiresAt": "2026-12-20T00:00:00.000Z" },
  { "designationId": "d-002", "actorUserId": "<AuthN user.id>", "action": "account.summary.read",
    "resource": { "kind": "account", "id": "<AuthN user.id>" }, "purpose": "development-fixture-diagnostic",
    "expiresAt": "2026-12-20T00:00:00.000Z" } ] }
```

- **Closed action table (A):** `control.enter` (resource must be `null`; disclosure none) and `account.summary.read` (resource kind `account`, disclosure class M, body-free). Any other action, including `account.story.summary.read`, `story.attempt.summary.read` and `finance.*`, is **unknown and rejects the whole file**.
- **Tuple** `(designationId, actorUserId, action, resourceKind, resourceId, environment, purpose, disclosure, expiresAt)` is checked **as one unit**; there is no cross-product, role, wildcard, email, empty-array or "any" form. Duplicate `designationId`, duplicate `(actorUserId, action, resourceId)`, extra keys, non-string or oversize values, unknown purpose, a non-`Z` or non-millisecond ISO timestamp, an `expiresAt` not strictly after load time, more than 200 grants, a file over 64 KiB, and an `environment` different from the launcher-supplied one all **reject the file and the dev entry exits non-zero before listening**. No truncation, no partial acceptance.
- `actorUserId` and `resource.id`: 1–256 characters, no NUL or other control character. `designationId`: 1–64 of `[A-Za-z0-9._-]`. Purpose is the single constant `development-fixture-diagnostic`.
- A grant is an **actor-bound authority only for its own tuple**: `account.summary.read` for the pair (actor, target) does not imply `control.enter`, and `control.enter` implies no read.
- Local removal or change takes effect only by restarting the isolated host. No dynamic revocation is claimed.

### Expiry cutoff

Validity is `nowMs < expiresAtMs` (an instant equal to `expiresAt` is **expired**). `nowMs` comes from one injected clock (default `Date.now`, host wall clock; the lab is one process). The clock is sampled and applied at **three points**: admission (`control.enter`), inside the AuthN read (`account.summary.read`), and the final boundary (both grants, sampled **after** the final session resolution returns). Cutoff is conservative, not atomic: no claim that SQL commit, send and expiry are one instant, and bytes already delivered cannot be recalled.

### Request order for `GET /api/admin/accounts/:userId` (each step fails closed; the first failure ends the request)

| Step | Check | Failure result | Audit |
|---|---|---|---|
| 1 | `AuthGuard` (cookie header only; no other header reaches the SDK) | 401 unauthenticated; 503 identity backend unavailable | none (request log only) |
| 2 | Admission: actor holds unexpired `control.enter` | 403 `{code:"forbidden"}` | none (ordinary players cannot drive durable rows) |
| 3 | Reference validation: 1–256 chars, no control character | 400 `{code:"invalid_reference"}` | none |
| 4 | In-flight slot (max 4 concurrent admin reads) | 503 `{code:"busy"}` + `Retry-After` | none |
| 5 | **Owner read:** AuthN `readAccountSummary({actorUserId, targetUserId})` evaluates the exact unexpired grant, then selects only `user.id`, `user.created_at`, `now()` where `id = target` | `unavailable` -> 503 `{code:"unavailable"}` (no audit) | none |
| 6a | `not-visible` (no grant, expired grant, absent or foreign user: indistinguishable) | after step 7 insert -> 404 `{code:"not_found"}` | row `denied`, subject NULL |
| 6b | `ok` | continue | row `disclosure-authorized`, subject set |
| 7 | **Audit insert, awaited to acknowledged commit** (plain `insert().values()`, no `RETURNING`, no `ON CONFLICT`); 5 s deadline | any rejection, timeout or unknown acknowledgement -> 503; owner data discarded; nothing released | row may or may not exist |
| 8 | **Final native session resolution:** `resolveSession` with the same single cookie header, through `AuthOperations`; require `authenticated` and `userId` equal to the step-1 actor | `unavailable` -> 503; `unauthenticated` or different user -> 401 | the step-7 row remains (attempted disclosure) |
| 9 | **Final expiry:** sample the clock; both grants valid | expired -> 404 `{code:"not_found"}` (same concealed body as 6a) | step-7 row remains |
| 10 | Release `200 {userId, createdAt, observedAt}` (strict schema, `no-store`) | | |

- 6a writes the `denied` row **after** the read and before the 404; a failed `denied` insert still returns 503, never a different existence signal. Unauthenticated and undesignated callers (steps 1–2) never reach durable audit. Malformed input, abuse and unavailable-backend events go to the existing metadata request log only.
- `GET /api/admin/me` (cookie-only `AuthGuard`, then admission) returns `{environment, actions}` with the actor's own unexpired action names and nothing from any grant (no ID, subject or expiry). It is **not audited** (it discloses no subject data); this is a planner resolution for readiness review (PROOF R3).
- Same-user re-login: step 8 compares `userId` only. What the original cookie resolves to after logout and re-login is native Better Auth behavior; the design asserts nothing either way. PROOF N4 compares the HTTP outcome with an oracle (a direct native `resolveSession` of the same cookie). Distinguishing session incarnations needs the unimplemented AuthN incarnation lane and is **not** claimed. No atomic revocation, no recall of delivered bytes.
- Duplicate or ambiguous cookies: the guard and the final check use one cookie string, so both apply the same native parse. PROOF N2 records the observed rule; it must never release data for a user other than the one the guard resolved.

### Audit table and INSERT-only custody

`admin.access_audit` in schema `admin`, owned by `game_migrate`: `id uuid PK` (application-generated), `occurred_at timestamptz NOT NULL DEFAULT now()`, `actor_user_id text NOT NULL` (A never writes an unauthenticated actor; tightened from the draft's "nullable"), `environment text NOT NULL`, `action text NOT NULL CHECK (action IN ('account.summary.read'))`, `purpose text NOT NULL CHECK (purpose = 'development-fixture-diagnostic')`, `outcome text NOT NULL CHECK (outcome IN ('disclosure-authorized','denied'))`, `designation_id text` , `subject_user_id text`, `coverage text CHECK (coverage = 'exact')`, `correlation_id uuid NOT NULL`; CHECKs: `disclosure-authorized` requires designation, subject and coverage; `denied` requires subject NULL. No foreign key, JSON, email, session ID, name, credential or financial copy. Indexes: `(occurred_at)` and `(actor_user_id, occurred_at)`. Envelope: one body-free row of about 200 bytes per disclosure or designated denial; sustained 10 reads/s is under 1M rows/day. No retention, partition, audit UI or runtime read is added (dossier §9 disposition).

Migration tail (hand-appended after the generated `CREATE SCHEMA`/`CREATE TABLE`/`CREATE INDEX`): `REVOKE ALL` on schema and table from PUBLIC; `GRANT USAGE` on the schema and table-level `GRANT INSERT` to `game_runtime` only; one `DO` assertion block, in the same migration transaction, failing the migration unless **all** hold: roles are ordinary and without membership; schema and table owned by `game_migrate`; schema ACL has no PUBLIC entry and runtime holds `USAGE` and not `CREATE`; table ACL contains only the owner and runtime `INSERT` (not grantable); runtime has none of SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN on the table and no SELECT/UPDATE/REFERENCES on any column; no non-owner column ACL; the schema contains only the table and its indexes (no sequence, view or function); no `SECURITY DEFINER` function in `admin` or `public`; no `pg_default_acl` row with namespace `admin` or global that names runtime or PUBLIC; runtime is not a member of `game_migrate` and owns neither database nor schema. The runtime-role integration test (PROOF D-series) proves SELECT, UPDATE, DELETE and TRUNCATE (and `RETURNING`, `ON CONFLICT DO UPDATE`, DDL, `SET ROLE game_migrate`) fail with `42501`, INSERT succeeds, and a negative control (temporary `GRANT SELECT` by the migrator) makes the denial test fail. This is application-runtime append-only, not tamper-proof against the database owner or a compromised privileged credential (dossier §7).

### Release, activation and custody

- `buildAppModule`, `createApp`, `server.ts` and `main.ts` read **no** Admin flag or variable. They accept an optional list of extra modules (default empty). Ordinary startup, with any `OFFSCREEN_ADMIN*` variable set, returns 404 for `/api/admin/*` (PROOF R1).
- `admin-dev-main.ts` is the only code that registers Admin. It starts only when launched with exactly `--environment <name> --grants <absolute path>` (names fixed here; the DEV Change owns how the launcher validates and passes them), the name equals `BETTER_AUTH_COOKIE_PREFIX` and the file's `environment`, `API_HOST` is loopback, `NODE_ENV` is not `production`, the file is a regular non-symlink file of at most 64 KiB and validates. Environment variables alone never activate it. Any failure exits non-zero before the server listens (PROOF R2, forged-activation negatives).
- The entry cannot prove the data is synthetic; the operator declaration and DEV launcher custody are an explicit trust assumption. It does not defend against the host OS owner. The ordinary image can carry compiled Admin source; the claimed boundary is runtime entry and module registration, not package presence.
- Dev data custody: synthetic or disposable only; audit rows live and are disposed of with the disposable database; there is no runtime DELETE, no cleanup command, no production import.

## Custody and serialization

- **Migration custody (serialized, owner-controlled).** T03 runs alone while the coordinator holds the migration lock. Wave V is already on main, tail `0007_story_publication`. T03 reads the target's `_journal.json` and takes the next free index. **No number is reserved**, including 0008. If another migration joined first, regenerate on the new tail.
- **Shared files** (lockfile, `apps/api/package.json`, `apps/web/package.json`, `eslint.config.mjs`, registry files): see [SOURCE-MAP collisions](SOURCE-MAP.md#concurrent-custody-collisions). Rebase onto the other result; never overwrite.
- **Never edited:** `scripts/dev-actions.sh`, `scripts/dev.sh`, `infra/development/**`, `postgres-init.sh`, existing migration SQL and journal entries, Usage, Stories, Story Play, DWB, Temporal.

## Execution

Proposed target: the current integration branch; branch `change/adm-d01-a` in a linked worktree; one coordinator on Sonnet per [model policy](../../../../.claude/MODEL-POLICY.md). T01, T02, T05 (against stub ports) and T06 may overlap; T04 joins T01+T02; T03 holds the migration lock; T07 runs after T03. Native steps stay NOT RUN until the DEV Change and resource authority exist. This packet is not commissioned by the 2026-12-07 readiness review.

Delegated worker: one card plus [SOURCE-MAP](SOURCE-MAP.md) rows and the [PROOF](PROOF.md) sections it names. No paid calls, provider calls, secrets, real grants, network beyond the assigned frozen install, destructive operations outside owned generated output, or unrelated edits.

## Closure

Join at source scope requires PROOF U (unit), W (web), M (migration generation checks) and the lint/graph checks green or recorded NOT RUN with the owner. Native proof D, N, the R2 process-spawn cases and L (disposable PostgreSQL, real Better Auth, launcher lab) belong to a separately authorized qualification and stay NOT RUN at join. On join T08 reconciles the package READMEs, `packages/README.md`, `apps/api/README.md` and the dossier status in place; the planner updates the [ADM dossier](../../../designs/open/administration/E1-DRAFT.md) milestone and the Changes catalog.
