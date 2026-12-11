# LIVE-ACTIVATE-01 | Proof

## Join

| Item                     | Value                                                                   |
| ------------------------ | ----------------------------------------------------------------------- |
| Join kind                | Squash to `main` (owner acceptance 2026-12-08)                          |
| Baseline                 | `d2f043c4873e0aa5a656dcfe39886fa784f38f16`                              |
| Candidate implementation | `51764ca4cdee5b47a7e8ec5ec5b9a8d76f791f12` on `change/live-activate-01` |
| Joined `main`            | `d23a8796c7694a792705339b8ff52a9aa336b774`                              |

No owner lane activation, spending permission, allowance increase or provider request was performed for this join.

## Qualification boundary (precise)

| Boundary                                                                                                                                | Status                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **T0 admission** — live lane/policy, sponsorship, spending permission association, launch admit, concurrency, zero allowance / HTTP 402 | **PASS** — disposable PG18 (`bash scripts/run-live-activate-qualification.sh`)               |
| **T1 reserve** — bounded `boundMicrousd`, live trusted authority, immutable permission on `usage_operation`                             | **PASS** — same suite (`T1/T2 provider-free dispatch…`)                                      |
| **T2 authorize** — `authorizeDispatch`, duplicate → `not_reserved`, `dispatch_committed` without observation                            | **PASS** — same suite; **no** `claimPermit` / wire send exercised                            |
| **Actual transport exchange** — real HTTP/SDK call through configured live endpoint                                                     | **NOT QUALIFIED** — prohibited in qualification; not claimed                                 |
| **Supplier financial finality** — final charge observation, settlement, OpenRouter/metadata finality                                    | **NOT QUALIFIED** — not claimed; custody left unresolved by design in provider-free T2 proof |

Initialization clearance before opening reuse: Usage `live-permission.integration.ts` (`live_permission_opening_unavailable`).

Short-lived permission refusal at launch surfaces as `authority_refused` because Usage `openIn` maps trusted-composer refusals to that deny reason; the composer still evaluates permission lifetime before open.

## Operator commands (deliverable; not run for join)

```bash
# After provision-live and GitHub sign-in:
pnpm dev:play activate-live-lane
pnpm dev:play grant-mission-permission begin <launch-selection.json> [--expires <iso-utc>]
```

Private receipts: `.env.play.live-bootstrap.json`, `.env.play.live-activation.json`, `.env.play.authorization.json` (mode `0600`).

## Native proof commands (reproducible)

```bash
bash scripts/run-live-activate-qualification.sh
```

Disposable database: `infra/development/disposable-postgres-18.mjs`.

Supporting checks:

```bash
pnpm --filter @offscreen/usage build
pnpm --filter @offscreen/usage test -- build/test/unit/lane-transport.test.js
pnpm --filter @offscreen/story-play build
node --test --test-name-pattern='short-lived permission' \
  packages/domain/story-play/dist/test/unit/local-live-funding.test.js
node --test infra/development/live-funding.test.mjs
```

## Qualification transcript (2026-12-08, pre-join)

```
=== Usage live-bootstrap integration ===
ℹ pass 2 / fail 0
=== Usage live-permission integration ===
ℹ pass 2 / fail 0
=== Story Play live-activate qualification ===
ℹ pass 8 / fail 0
LIVE-ACTIVATE-01 qualification PASS
```

## Live authority

The temporary `liveSpendingAuthorityReady()` gate and `live_spending_authority_missing` refusal are **deleted** on the joined source. Live lanes are admitted when lane transport, mode, route approval and permission association checks pass. No `USAGE_TEST_LIVE_FENCE_OPEN` or other env financial bypass in production source.
