# API-04 | Simplify runtime and finish ordinary API skeleton

**Owner direction:** Remove unused cache startup, generic startup custody, and obsolete integration helpers from the ordinary `@offscreen/api` entrypoint. Consolidate database lifecycle into `app.module.ts`, fold retired env refusals into `readConfig()`, and align README with the tracked tree. Preserve Better Auth, Web V1, and `lab-host-contract` for `tools/api-lab`.

**Agreed execution:** `startApi()` in `bootstrap.ts` replaces `startup-custody.ts`; `DatabaseLifecycle` moves to `database-lifecycle.ts`; `@offscreen/cache` removed from API dependencies; deleted unused `api-only-auth` and `browser-session` helpers with no surviving consumers.

**Evidence:** Integrated on `main` from baseline `14aec521caef12e5be54901f061f48347796afc9`; API package tests and four offline `@offscreen/api-integration` tests PASS.

**Next:** Frontend and worker renewal remain explicitly out of scope.
