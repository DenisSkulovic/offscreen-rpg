# NEXT-E1-22 | Guarded admission and native qualification harness correction

**State:** Done (source) 2026-11-30 on `implementation/nextjs-foundation`; unit and compile checks PASS; native qualification NOT RUN. **Base:** `c873dbfe5e795b6ac8595aab8bf283656087be58`. Target `implementation/nextjs-foundation`; worktree `change/next-e1-22-guarded-admission-qualification-correction`. [Group](../../../../../designs/archive/nextjs-foundation/implementation-record/README.md). Owner-assigned correction after the native diagnostic; no new architecture. No Docker/Kubernetes, DB reset, native qualification, paid call, install or main merge.

## Owner diagnostic (input)

28/28 build tasks cached; A1 HTTP 200 without owner tag; A2 PASS; A3 HTTP 200 without owner tag; B1 refresh 400 instead of 200; B2 ECONNRESET; fixture removed; earlier full run hung in C browser races.

## Scope

1. `IdentityService.requireUser()` checks `getWebV1Context(headers)` first and returns `requireGuardedPlayer(headers)` for a v1 request; both unversioned branches (legacy resolver, native) are unchanged. No admission duplicated in controllers; tag validation untouched.
2. `apps/api/test/web-v1-player-admission.test.mjs`: public `requireUser` and `IdentityController.me` coverage (bootstrap and tag, observational flags, same-user replacement and different-user 409 with zero downstream callback, absent session 401, fixed-identity match/mismatch, legacy resolver ignored for v1 without the fixed flag, unversioned unchanged).
3. `web-e1-qualification.integration.ts`: C/D/E nested `t.test` pass their own child `TestContext`; B1 asserts a non-empty bootstrap tag before refresh.
4. Same-file `v1` HTTP helper sends `Connection: close` (test-only transport isolation between sequential fixture server incarnations; not a proven explanation of B2; no retries, no swallowed errors, no production networking change). `rawV1` is unchanged.
