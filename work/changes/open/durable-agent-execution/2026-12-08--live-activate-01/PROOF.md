# LIVE-ACTIVATE-01 | Proof

## Operator commands (T01)

```bash
# After provision-live and GitHub sign-in:
pnpm dev:play activate-live-lane
# Approve printed digest or: OFFSCREEN_LIVE_ACTIVATE_APPROVE=<digest> pnpm dev:play activate-live-lane

pnpm dev:play mission-digest begin <launch-selection.json>
pnpm dev:play grant-mission-permission begin <launch-selection.json> [--expires <iso-utc>]
# Approve at prompt or: OFFSCREEN_LIVE_PERMISSION_APPROVE=1 pnpm dev:play grant-mission-permission …
```

Private receipts: `.env.play.live-bootstrap.json`, `.env.play.live-activation.json`, `.env.play.authorization.json` (mode `0600`).

## Qualification layers (distinct)

| Layer | Meaning | This Change |
| --- | --- | --- |
| T0 admission | Sponsored lifetime `0` → `insufficient_allowance` / HTTP 402; funded begin binds `live_permission_*` on `usage_operation`; no `usage_attempt` until reserve | PASS Story Play integration (zero allowance, mismatch, concurrency, T0 row) |
| T1/T2 dispatch | One deterministic reserve + `authorizeDispatch` through live `storyPlayTrustedContext`; bounded `boundMicrousd`; duplicate T2 `not_reserved`; `dispatch_committed` without final observation (supplier finality not qualified) | PASS Story Play integration (`T1/T2 provider-free dispatch…`) |
| Paid diagnostic readiness | Real OpenRouter send + receipt finality | NOT RUN; not claimed |

Short-lived permission refusal at launch surfaces as `authority_refused` because Usage `openIn` maps trusted-composer refusals to that deny reason; the composer still evaluates permission lifetime before open.

Initialization clearance before opening reuse: Usage `live-permission.integration.ts` (`live_permission_opening_unavailable`).

## Native proof commands

From the change worktree (no owner `DATABASE_URL`; provisions its own PostgreSQL 18):

```bash
bash scripts/run-live-activate-qualification.sh
```

Disposable database: `infra/development/disposable-postgres-18.mjs` (`docker run postgres:18.7-trixie`).

Supporting checks:

```bash
pnpm --filter @offscreen/usage build
pnpm --filter @offscreen/usage test -- build/test/unit/lane-transport.test.js
pnpm --filter @offscreen/story-play build
node --test --test-name-pattern='short-lived permission' \
  packages/domain/story-play/dist/test/unit/local-live-funding.test.js
node --test infra/development/live-funding.test.mjs
```

## Live authority (fence removed)

The temporary `liveSpendingAuthorityReady()` gate and `live_spending_authority_missing` refusal are **deleted**. Live lanes are admitted when lane transport, mode, route approval and permission association checks pass. No `USAGE_TEST_LIVE_FENCE_OPEN` or other env financial bypass in production source.

## Qualification transcript (2026-12-08)

```
=== Usage live-bootstrap integration ===
ℹ pass 2 / fail 0
=== Usage live-permission integration ===
ℹ pass 2 / fail 0
=== Story Play live-activate qualification ===
ℹ pass 8 / fail 0
LIVE-ACTIVATE-01 qualification PASS
```

## Candidate SHA

`51764ca4cdee5b47a7e8ec5ec5b9a8d76f791f12` on branch `change/live-activate-01`. Not merged to `main` until reviewed.