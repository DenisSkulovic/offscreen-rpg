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
