# DBF-E1-04 | proof

New `relay-lifecycle.test.ts`: import actual internal helpers. Use deferred work/relay, fake Worker state and event array, injected close fakes (no real SDK calls). Normal stop aborts relay, waits relay, calls shutdown only RUNNING, waits work, closes both via injected close, returns once for repeated calls. Relay rejects unexpectedly → done rejects, stop still shuts Worker/waits work/closes connections; Worker.run rejects → done rejects, stop still closes; connection close rejects → failure observed; multiple failures retained ordered, never early release while work pending, sync shutdown throw waits for independently settled work. Always resolve deferred gates in finally; no sleep or real services. Verify already-stopped worker does not call shutdown. Test actual bootstrap helper: start failure with DB cleanup rejection preserves sentinel; done rejection with stop/DB failures keeps primary and records both secondaries; no primary plus cleanup error surfaces first; undefined rejection preserved; repeated stop requests one stop; stop deferred means DB not closed, unregister only after settlement; successful path closes in runtime→DB order. Inject fake signal registrar, no process signal. Existing distributed lifecycle source guards and fake tests preserve SQL-free roles.

From root, pinned dependencies; if needed `pnpm exec turbo run build --filter=@offscreen/worker...`, then:

```bash
pnpm --filter @offscreen/worker build
pnpm --filter @offscreen/worker typecheck
node --test apps/worker/dist/test/relay-lifecycle.test.js apps/worker/dist/test/distributed-runtime-lifecycle.test.js
```

All assigned cases pass, no skipped required added cases. Existing distributed-runtime-lifecycle.test.ts uses structural mocks for Worker and stack lifecycle; if local source has changed to introduce a live path, stop and report drift before executing. `git diff --check`, inspect scoped source; no control/executor, SDK, schema or lockfile changes. No provider spend, native cluster access or runtime start. Record source SHA, actual gate results and outstanding native proof.
