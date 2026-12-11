# LIVE-BOOT-01 | Focused proof

Recorded 2026-12-08 (Europe/Vilnius). Candidate on `change/live-boot-01`.

## Unit and config

| Command                                                                                 | Result                                                                                                         |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @offscreen/story-play test`                                              | **PASS** — 347 tests (sponsorship-only live startup, `liveAuthorizationDigest`, mission-scoped `phaseMaxima`). |
| `pnpm --filter @offscreen/usage test`                                                   | **PASS** — 87 unit tests.                                                                                      |
| `node --test infra/development/config.test.mjs infra/development/live-funding.test.mjs` | **PASS** — live emit without authorization; manifest digest stability.                                         |

## Native integration (disposable PostgreSQL 18)

**Fixture:** agent-provisioned `postgres:18.7-trixie` on loopback `25432`, container `offscreen-live-boot-pg18`, removed after proof. Not the development Compose database or owner game data.

```text
env -u DATABASE_URL \
  USAGE_TEST_DISPOSABLE=1 \
  USAGE_TEST_PG_MAJOR=18 \
  USAGE_TEST_ADMIN_URL=postgres://postgres:***@127.0.0.1:25432/postgres \
  node --test --test-concurrency=1 build/test/integration/live-bootstrap.integration.js
```

| Suite                           | Tests | Result   |
| ------------------------------- | ----: | -------- |
| `live-bootstrap.integration.ts` |     3 | **PASS** |

### Scenarios covered

| Scenario                                         | Evidence                                                       |
| ------------------------------------------------ | -------------------------------------------------------------- |
| Disabled live lane after bootstrap command chain | integration row 1 — `mode = disabled`, `transport = live`      |
| Exactly one enabled payer                        | integration row 1 — account count 1                            |
| Zero sponsored-lifetime allowance                | integration row 1 — account policy rules `limitMicrousd: 0`    |
| Platform caps 1_000_000 microusd                 | integration row 1 — `p-life` / `p-day` publish                 |
| Exact-command replay (`sameCommand`)             | integration row 1 — full manifest replay, row counts unchanged |
| Conflicting second lane refused                  | integration row 1 — `lane_exists`                              |
| Manifest operator refuses unapproved digests     | integration row 2 — `operator_unauthorized`                    |
| `live-admission.ts` fence intact                 | integration row 3 — `liveSpendingAuthorityReady() === false`   |

## Boundaries observed

- No owner `USAGE_TEST_ADMIN_URL` required for receipt (agent disposable instance).
- No mutation of owner development database, credentials, or provider calls.
