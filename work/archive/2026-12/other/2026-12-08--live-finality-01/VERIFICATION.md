# LIVE-FINALITY-01 | Proof

## Acceptance

| Item                             | Value                                                  |
| -------------------------------- | ------------------------------------------------------ |
| Focused corrective source review | **PASS** — H01–H03 resolved on reviewed launcher scope |
| Candidate-bound ACCEPT           | `47af732e853907fef3670613366f96678941f037`             |
| Branch                           | `change/live-finality-01-openrouter-settlement`        |
| Baseline                         | `50153e81c374e9d0869aa87a375f1cf3829d7ef4`             |

## Join

| Item                     | Value                                          |
| ------------------------ | ---------------------------------------------- |
| Join kind                | Squash to `main` (owner acceptance 2026-12-08) |
| Candidate implementation | `47af732e853907fef3670613366f96678941f037`     |
| Joined `main`            | `447715b5f7e36918e2ca63f11721ad64b2fa7a98`     |

No owner database reconciliation, spending permission rotation, allowance change, supplier generation or live operator reconcile was performed for this join.

## Qualification boundary (precise)

| Boundary                                                                                                                                                                                                                | Status                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Native provider-free qualification** — disposable PostgreSQL 18; models OpenRouter + live-receipt; Story Play live-finality qualification + reconcile; Usage reconcile-held-generation guard                          | **PASS** — `bash scripts/run-live-finality-qualification.sh`                                           |
| **T01** — qualified supplier receipt, runtime observation digest auth (incl. H03 discriminators)                                                                                                                        | **PASS** — models 15/15 integration (2026-12-08)                                                       |
| **T02** — binding, `generate-step`, settle, live evidence source                                                                                                                                                        | **PASS** — story-play binding unit 9/9 on candidate                                                    |
| **T03** — transport-to-settlement on disposable PG18                                                                                                                                                                    | **PASS** — 7/7 integration                                                                             |
| **T04** — reconcile-held-generation integration guard                                                                                                                                                                   | **PASS** — usage 1/1; operator reconcile path exercised in T03 reconcile test (fixtures, not owner DB) |
| **Actual live operational qualification** — owner `DATABASE_URL`, lane resume on owner DB, real OpenRouter generation lookup against production data, `reconcile-held-openrouter-generation.mjs` on owner-held attempts | **NOT RUN** — explicitly out of scope for join; no owner DB mutation                                   |

Provider-free qualification uses scripted transport with live lane authority where the suite requires it; it does not claim real HTTP/SDK exchange or owner-database operator reconcile.

## Native proof commands (reproducible)

```bash
bash scripts/run-live-finality-qualification.sh
```

Disposable database: `infra/development/disposable-postgres-18.mjs`; `DB_TEST_ADMIN_URL` provisioned by the script (not owner `DATABASE_URL`).

Supporting unit check on candidate:

```bash
pnpm --filter @offscreen/story-play exec sh -c \
  'rm -rf build && tsc -p tsconfig.test.json && node --test build/test/unit/binding.test.js'
```

## Qualification transcript (2026-12-08, post-squash on `447715b5f`)

```
=== Models OpenRouter finality ===
ℹ pass 15 / fail 0
=== Story Play live-finality qualification ===
ℹ pass 7 / fail 0
=== Usage reconcile-held-generation qualification ===
ℹ pass 1 / fail 0
LIVE-FINALITY-01 qualification PASS
```

## Production reconcile (deliverable; not run for join)

`infra/development/reconcile-held-openrouter-generation.mjs` with `assertLivePlayProvisioning`, migrator `DATABASE_URL`, and authenticated OpenRouter generation lookup remains operator-owned; not executed against the owner database on join.
