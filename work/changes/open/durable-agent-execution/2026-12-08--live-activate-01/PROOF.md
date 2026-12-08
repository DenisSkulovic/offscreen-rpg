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
| Zero-allowance | Sponsored lifetime `0`; Story Play `insufficient_allowance`; API `REFUSAL_STATUS.insufficient_allowance` → HTTP 402 | PASS integrated qualification (below) |
| Provider-free dispatch | Live transport admit binds `live_permission_id` on `usage_operation`; no `usage_attempt` until a physical send | PASS `funded admit…` case (supplier network not used) |
| Paid diagnostic readiness | Real OpenRouter send + receipt finality | NOT RUN; not claimed |

Short-lived permission refusal at launch surfaces as `authority_refused` because Usage `openIn` maps trusted-composer refusals to that deny reason; the composer still evaluates permission lifetime before open.

## Native proof commands

From the change worktree (no owner `DATABASE_URL`; provisions its own PostgreSQL 18):

```bash
bash scripts/run-live-activate-qualification.sh
```

Disposable database: `infra/development/disposable-postgres-18.mjs` (`docker run postgres:18.7-trixie`).

Supporting unit check (expiry cap independence):

```bash
pnpm --filter @offscreen/story-play build
node --test --test-name-pattern='short-lived permission' \
  packages/domain/story-play/dist/test/unit/local-live-funding.test.js
node --test infra/development/live-funding.test.mjs
```

## Fence (T04)

`packages/commerce/usage/src/live-admission.ts` retires the fence on this branch (`liveSpendingAuthorityReady()` always `true`). No `USAGE_TEST_LIVE_FENCE_OPEN` or other env financial bypass in production source.

## Qualification transcript (2026-12-08)

```
=== Usage live-bootstrap integration ===
ℹ pass 3 / fail 0
=== Usage live-permission integration ===
ℹ pass 3 / fail 0
=== Story Play live-activate qualification ===
ℹ pass 7 / fail 0
LIVE-ACTIVATE-01 qualification PASS
```

Integrated cases: zero allowance without custody; HTTP 402 mapping; permission mismatch without consumption; short-lived permission refusal; concurrent single permission; initialization clearance (`live_permission_opening_unavailable` in Usage live-permission suite); funded live admit without `usage_attempt`; exact launch replay without second operation for the same permission.

## Candidate SHA

Branch `change/live-activate-01` (tip tracks on GitHub). Qualification implementation commit: `fb9ee95dd5cbe29f72d0e53895fd64b04a54a92a`. Not merged to `main` until reviewed.