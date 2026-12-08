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
| Zero-allowance | Sponsored lifetime `0`; Usage `rule_headroom` → HTTP 402 `insufficient_allowance` at Story Play/API | PASS disposable test with fence test env (below) |
| Provider-free dispatch | Deterministic supplier fixture through live authority boundaries | NOT RUN (separate commission) |
| Paid diagnostic readiness | Real OpenRouter send + receipt finality | NOT RUN; not claimed |

## Native proof commands

```bash
cd <worktree>
pnpm --filter @offscreen/story-play build
pnpm --filter @offscreen/usage build
node --test infra/development/live-funding.test.mjs
pnpm --filter @offscreen/story-play test -- --test-name-pattern='short-lived permission'
USAGE_TEST_DISPOSABLE=1 pnpm --filter @offscreen/usage test:integration -- \
  build/test/integration/live-activate-qualification.integration.js
```

Run integration only with `USAGE_TEST_LIVE_FENCE_OPEN=1` prefix and `DB_TEST_ADMIN_URL` pointed at disposable PostgreSQL 18 (same fixture as Usage integration suite).

## Fence (T04)

Production `live-admission.ts` returns `false` unless `USAGE_TEST_LIVE_FENCE_OPEN=1` (test-only). Post-review retirement: replace body with [live-admission.activate.candidate.ts](../../../../packages/commerce/usage/src/live-admission.activate.candidate.ts).

## Candidate SHA

`167d565bd9695547f06b6418599c61ac9538aec3` on branch `change/live-activate-01`.