# USG-D01-02 | Proof schedule

All NOT RUN at planning.

| Gate | Before | Content |
| --- | --- | --- |
| U2-G00 | Readiness | Read-only reviewer confirms facts 2-4 are readable from existing tables and the predicate refuses every other path |
| U2-G01 offline | Join | T01/T02 commands; existing usage unit suite unchanged except added cases |
| U2-G02 native focused (separate authority, owned disposable PostgreSQL) | Closing the `state_mismatch` part of Medium-1 | T03 file only, including every negative row in TASKS T03 and the two independent-outstanding-hold rows (individually resolved incident acknowledged while a sibling or other-attempt incident stays unresolved; `resume_lane` still refused `unacknowledged_hold`; resumption only after both acknowledgements, by its own command). No ordinary migration, no real lane, no funded operation. Not a rerun of G03. See exact command below |

## U2-G02 exact command

```
env -u DATABASE_URL USAGE_TEST_DISPOSABLE=1 USAGE_TEST_PG_MAJOR=<17|18> USAGE_TEST_ADMIN_URL=postgres://postgres:<pw>@127.0.0.1:<port>/postgres sh -c 'pnpm --filter @offscreen/usage build && node --test --test-concurrency=1 packages/commerce/usage/dist/test/integration/released-hold-recovery.integration.js'
```

- **Fixture requirements:** loopback host only; literal `postgres` login and database; no URL options; no foreign databases besides `postgres`/`template0`/`template1`; primary not in recovery; superuser login.
- `DATABASE_URL` must be UNSET (`env -u`), not empty.
- Do NOT use `test:integration`: it would run the unrun G03 custody suite.
- **Resource:** one owned fresh disposable PostgreSQL 17 or 18 primary.
- **Authority needed:** explicit owner/coordinator authorisation to create the instance.
- **Cleanup:** `provision(...).cleanup()` in `finally`, owner teardown of the instance, and verification that no database remains.
- **Receipt:** PASS/FAIL per case.

## Boundaries

- U2-G02 passing does not lift any activation hold; activation and real-lane exposure stay HELD. `reported_conflict` stays refused and open under USG-R01-H02 / the C01 successor.
- Owner's final approval of the conservative narrowing recorded 2026-12-05. Preserved: immutable release evidence, incident-specific acknowledgment, finance-lock serialization, separate explicit resumption, no new permit, zero dispatch.
- Release-row immutability via G03 ACL isolation is NOT re-verified here (G03 NOT RUN).
- The Usage README obligation line (`work/designs/open/usage/README.md:23`) is NARROWED to the `reported_conflict` case by the closing coordinator only after U2-G02 passes, not removed and not edited earlier.

## Receipt (2026-12-05)

**U2-G01 offline PASS:** `pnpm build` and `pnpm test` in `packages/commerce/usage` 54/54 (6 new unit cases for the state_mismatch rule and the sibling-scan decision), `git diff --check` clean.

**U2-G02 native PASS (focused):** `released-hold-recovery.integration.js` 18/18 (the parent test, 16 rows and the zero-dispatch aggregate) against one fresh owned disposable PostgreSQL 17.11 primary (container `u2g02-pg17` on its own network `u2g02-net` with a `socat` forwarder, Postgres listening on the container loopback, published only on `127.0.0.1`; primary, not in recovery, only `postgres`/`template0`/`template1`, `postgres` login). Run as `env -u DATABASE_URL USAGE_TEST_DISPOSABLE=1 USAGE_TEST_PG_MAJOR=17 USAGE_TEST_ADMIN_URL=... node --test --test-concurrency=1 <file>` with a `psql` client shim that executes the client inside the owned container (the host has no `psql`; the shim lived outside the repository). Each row ran in its own provisioned profile and lane. The discriminating rows pass: an individually resolved `state_mismatch` incident is acknowledged while an independent unresolved hold (same attempt, distinct digest, or another attempt of the lane) remains and `resume_lane` is still refused `unacknowledged_hold`; refusal when evidence contradicts custody (sibling conflict, amount, effect id, final_charge, reported_conflict by its own reason branch); competing and repeated acknowledgements; zero dispatch, zero permit and zero attempt change.
Two defects were found in the new test file by the native run and fixed in the test only: one shared lane across rows (constant issuer/namespace, so a profile per row) and a setup order (a committed dispatch makes the lane refuse new operations, so the released attempt is created first). No source change followed from the native run.

**Cleanup verified:** containers, network and the one anonymous data volume created for the run were removed; zero `u2g02` containers or networks remain; the 30 older dangling volumes were not touched; the port is closed.

**Still held:** `reported_conflict` stays refused and open under USG-R01-H02 / C01; activation and real-lane exposure; G03 and G04 NOT RUN; release-row immutability via G03 ACL isolation NOT re-verified. No Usage README edit before the owner closes this Change.

**Focused source review (independent, read-only): ACCEPT WITH RECORDED FINDINGS**, no Critical/High. Recorded Lows: the effect-id and `uncertain` siblings of a clean incident are covered by unit tests, not natively; `reported_conflict` with `releasedNoEffect` forced true is covered by a unit test, not natively; release-row ACL immutability remains G03 (NOT RUN).

## Receipt (2026-12-05)

Archived on owner acceptance and closure (tested 2abd13dbd).
