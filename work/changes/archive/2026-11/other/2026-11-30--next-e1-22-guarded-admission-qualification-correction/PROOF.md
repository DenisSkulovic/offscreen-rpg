# NEXT-E1-22 | assigned proof

**Standing: source PASS for unit and compile checks; every native gate NOT RUN.**

- `pnpm --filter @offscreen/api build` (tsc): exit 0.
- `node --test apps/api/test/web-v1-player-admission.test.mjs`: 28/28 PASS (20 existing + 8 new, two entry points x four cases).
- Discrimination: with `identity.ts` restored to the pre-change dispatch and rebuilt, the same file gives 20 pass / 8 fail (bootstrap+tag+flags, 409 replacement/different user, fixed-identity mismatch, legacy-resolver-ignored, each for `requireUser` and `IdentityController.me`); restored fix: 28/28. The absent-session and unversioned cases pass in both states by design (behavior preserved).
- `pnpm --filter @offscreen/api-integration build` (tsc): exit 0, no errors.

NOT RUN / owed natively: the integration run of web-e1-qualification (A1/A3 tag, B1 refresh, B2 reset, C-E), disposable PostgreSQL, G02 and G03 against the corrected SHA. Whether `Connection: close` removes the B2 ECONNRESET is unproven. Only the native qualification can show it.
