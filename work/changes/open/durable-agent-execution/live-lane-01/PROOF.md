# LIVE-LANE-01 | Proof

Recorded 2026-12-08 (Europe/Vilnius). Published candidate SHA `39265cb99698db96fcaf5e55178f9b54eb7e8680` on `origin/change/live-lane-01`.

## Migration

| Identity | Notes |
| --- | --- |
| `0014_clammy_wonder_man.sql` | Adds `transport`, extends `mode`, composite `usage_lane_transport_mode_check`; `UPDATE` backfill to `scripted` then `NOT NULL`; no implicit default for future inserts. |
| `check:schema` | PASS (`tools/db-migrations`, rolling terminal snapshot matches Drizzle). |

## Unit

Command: `pnpm --filter @offscreen/usage test`

| Suite | Result |
| --- | --- |
| All unit tests (80) | **PASS** — includes `lane-transport.test.ts`, `budgets.test.ts` `decideLane`, historical command digest shape. |

## Native integration (disposable PostgreSQL)

**Fixture:** isolated `postgres:18-alpine` on loopback port `25432`, owned container `offscreen-live-lane-01-223141`, removed after run. Not the development `15432` stack or owner game database.

```text
env -u DATABASE_URL \
  USAGE_TEST_DISPOSABLE=1 \
  USAGE_TEST_PG_MAJOR=18 \
  USAGE_TEST_ADMIN_URL=postgres://postgres:***@127.0.0.1:25432/postgres \
  node --test --test-concurrency=1 \
    build/test/integration/lane-transport.integration.js \
    build/test/integration/composition.integration.js \
    build/test/integration/custody.integration.js
```

| Suite | Tests | Result |
| --- | ---: | --- |
| `lane-transport.integration.ts` (LIVE-LANE-01 focused) | 6 | **PASS** |
| `composition.integration.ts` (G02 regression) | 15 | **PASS** |
| `custody.integration.ts` (G03 regression + H01) | 30 | **PASS** |
| **Total** | **51** | **PASS** |

### LIVE-LANE-01 assertions exercised in native runs

- Invalid `transport`/`mode` pair refused at database (CHECK `23514`).
- `create_lane` / `configure_lane` / `resume_lane` transport and live `priceDigest` rules; synthetic-to-live resume refused.
- Runtime and operator roles cannot `UPDATE` immutable `transport`.
- Live configure with changed approval disables enabled live lane.
- Scripted fixture world: `transport = scripted`, `openOperation` still opens on runtime role.
- `laneHasOpenOperation` predicate under finance lock: second check blocked after first open operation insert.
- Composition and custody suites green on migration `0014` (scripted historical paths, holds, replay, least privilege).

## Not run

- Full `pnpm --filter @offscreen/usage test:integration` (all integration files).
- Story Play integration suites.
- Production role grant census on owner cluster.
- LIVE-AUTH-01 spending-permission admission (fence intentionally refuses live dispatch).

## Review gate

Built-source review: **outstanding** (ChatGPT, owner-assigned). No merge claim.