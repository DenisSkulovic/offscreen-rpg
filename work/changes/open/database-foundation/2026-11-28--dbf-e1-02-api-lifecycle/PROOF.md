# DBF-E1-02 | focused proof

`startup-custody.test.mjs` imports actual internal helper via compiled dist path; record ordered events. Test successful cache/app/listen returns exact app and does not close prematurely; cache creation rejects (DB close once, no other close); probe/app construction rejects (cache then DB); listen rejects (app then cache then DB); app fake invokes passed cache close itself, cache actual close once; app/cache/DB each reject or throw synchronously and sink throws, all attempted, original sentinel error including undefined preserved. Test actual createApp with injected hub whose start throws (fake DB/auth never touched): close once, same failure, cleanup failure not replacing it. Verify abortOnError false and normal lifecycle hooks retained in source.

Extend `story-update-hub.test.mjs` existing fake factory/scheduler: close before pending initial connect settles and while reconnect is in progress (deferred connect, no early close resolution, new candidate ended exactly once, no recovery event or later reconnect, health false). Close twice shares settlement; end rejection surfaces and no fresh connection. Existing close after healthy state and reconnect positive pass. Subscribe with authorized fake; close terminates full observable/heartbeat, not just subject; late subscribe completes/refuses without creating work. For pending heartbeat authorization use Node test mock timers for setInterval and a deferred authorization promise (advance 15_000ms, no real sleep); verify close waits for settlement and no additional auth starts after closure; reset timers and cleanup in finally. Test lifecycle provider before-dispose hook invokes hub close; failure recorded redacted and does not throw before remaining shutdown hooks (restore process.exitCode and log fixture). No real Redis/PG/provider connection.

From repo root, pinned deps installed; if dependencies not built, `pnpm exec turbo run build --filter=@offscreen/api...`, then:

```bash
pnpm --filter @offscreen/api build
pnpm --filter @offscreen/api typecheck
node --test apps/api/test/startup-custody.test.mjs apps/api/test/story-update-hub.test.mjs apps/api/test/game-authority-seam.test.mjs apps/api/test/identity-poc-open-access.test.mjs
```

All assigned tests pass, no skipped required cases. `git diff --check`, inspect scoped changes and route/identity preservation. No live SQL or full API suite. Receipt records source SHA and commands, any unresolved cleanup uncertainty, no broader OS/HTTP cancellation or capacity proof.
