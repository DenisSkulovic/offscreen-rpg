# LIVE-LANE-01 | Proof

Recorded 2026-12-08 (Europe/Vilnius). **Focused built-source review corrections** applied. Corrected candidate SHA `2d3024e956dc03d28045dea69ef4f7a1918dd812` on `origin/change/live-lane-01`.

## Migration

| Identity                     | Notes                                                                                                                                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0014_clammy_wonder_man.sql` | Adds `transport`, extends `mode`, composite `usage_lane_transport_mode_check`; `UPDATE` backfill to `scripted` then `NOT NULL`; no implicit default for future inserts. |
| `check:schema`               | **PASS** (2026-12-08, post-correction).                                                                                                                                 |

## Unit

Command: `pnpm --filter @offscreen/usage test`

| Suite               | Result                                                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| All unit tests (81) | **PASS** — includes `lane-transport.test.ts` (command digests, `decideLane` transport/live rules, malformed approval refusal). |

## Native integration (disposable PostgreSQL)

**Fixture:** isolated `postgres:18-alpine` on loopback port `25432`, owned container removed after run. Not the development `15432` stack or owner game database.

**Post-correction focused lane-transport run:**

```text
env -u DATABASE_URL \
  USAGE_TEST_DISPOSABLE=1 \
  USAGE_TEST_PG_MAJOR=18 \
  USAGE_TEST_ADMIN_URL=postgres://postgres:***@127.0.0.1:25432/postgres \
  node --test --test-concurrency=1 build/test/integration/lane-transport.integration.js
```

| Suite                           | Tests | Result   |
| ------------------------------- | ----: | -------- |
| `lane-transport.integration.ts` |     6 | **PASS** |

### Corrections proved in native runs

1. **0013 → 0014 upgrade:** `migrationHistoryThrough(…, '0013_opposite_santa_claus')`, insert pre-0014 lane row, `p.migrate()` (applies `0014` only); identity, `mode`, `route_approvals`, revisions and `changed_at` preserved; `transport = scripted`.
2. **Live concurrency specimen:** `Promise.all` competing runtime transactions on an isolated **live** lane; each uses `lockFinance` only; exactly one `inserted`, one `blocked` via `laneHasOpenOperation`. Production `live-admission.ts` fence unchanged.
3. **`decideLane`:** unit coverage for `null` / scripted+`priceDigest` malformed stored approvals → `route_not_approved`.

**Prior full focused run (pre-correction):** lane-transport + composition + custody **51/51 PASS** at `02bba2efa`; not re-run after correction (affected suites only).

## Not run

- Full `pnpm --filter @offscreen/usage test:integration` after correction.
- Composition/custody regression re-run after correction.
- Story Play integration suites.
- Production role grant census on owner cluster.
- LIVE-AUTH-01 joint live T0 concurrency (fence remains; predicate-only proof above).

## Review gate

Focused built-source review (ChatGPT): **direction supported**; corrections **applied** in accepted candidate `55874926e`. **Focused corrective confirmation PASS** (2026-12-08). Source joined to `main` `66b5d57f6989d554ad9d9c9c93c57ca3da965f34`. Post-join repository qualification NOT RUN.
