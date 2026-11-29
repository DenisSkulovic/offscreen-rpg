# DBF-E1-03 | proof

`story-seam.test.ts` reuse `receiptSeam`, `call`, fixed token/actor/story ID. Add deferred fake seam read on authenticated snapshot request with small timeout (e.g. 25ms); wait for actual handler entry, wait response 503, call close twice, assert close pending after event-loop turn while underlying work still unresolved; resolve deferred seam, assert both closes settle, exactly one call. Negative repeat with deferred rejection after response timeout, no unhandled rejection. A normal immediate authorized response still succeeds; existing auth/owner/replay tests pass. Close while handler still in progress (before response timeout) also waits underlying seam; catch fetch cancellation due to preserved socket close, resolve deferred work in finally. Use loopback port 0, explicit test timeout 5s, always settle gates/close in finally. Test source coverage of all private timeout consumers including branch evidence; no external provider or PostgreSQL. Do not test domain effects via actual services.

`bootstrap-lifecycle.test.ts` imports internal helper. Test failed start closes DB, preserves primary when DB close rejects; successful start stop order server then DB, repeated stop calls share one promise; deferred server close means no DB close before settle; server rejects then DB close attempted, first failure preserved, secondary safe report; DB close alone rejects surfaced; sync throws and undefined rejection distinguished. Main signal handler source preserves both listeners until stop settles, one caught promise. No process signal sent to host or importing auto-running main.

From repo root, pinned deps; if needed `pnpm exec turbo run build --filter=@offscreen/game-authority...`, then:

```bash
pnpm --filter @offscreen/game-authority build
pnpm --filter @offscreen/game-authority typecheck
node --test apps/game-authority/dist/test/bootstrap-lifecycle.test.js apps/game-authority/dist/test/story-seam.test.js apps/game-authority/dist/test/story-start.test.js apps/game-authority/dist/test/launch-route.test.js apps/game-authority/dist/test/storyteller-generation-publish.test.js apps/game-authority/dist/test/storyteller-task-custody.test.js apps/game-authority/dist/test/writer-round-control-custody.test.js apps/game-authority/dist/test/writer-round-private-custody.test.js
```

All assigned cases pass, no skipped required additions. Do not run *.integration files or full package wildcard (may include SQL fixture). Diff/check, exact private route mapping, unchanged exports, no provider spend. Native SQL proof remains VER04 and joint work; no hard timeout/cancellation guarantee.
