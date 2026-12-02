# D07-E1-07 | capture-bound narrative browser transport

**Status: Done — joined the Design branch `implementation/playable-campaign-integration` (source `12ebcd49c249078e3343b2501aa48d7feaa69fdc`); typecheck PASS, 20 new and 137 assigned focused tests PASS; global module graph FAIL inherited, differential non-regression PASS against the archived 06 baseline; planner-permitted isolated source join; no main integration, page activation or native proof.** Independent [Pass 07](../../../../open/playable-campaign-integration/readiness/pass-07.md) at D07 `c81998af11bbd113e32b8b2eb6d32c0683f5cdca`; owner-commissioned 2026-12-02. Change branch `change/d07-e1-07-browser-transport`. [Register](../../../../open/playable-campaign-integration/README.md) · [source map](SOURCE-MAP.md) · [tasks](TASKS.md) · [proof](PROOF.md).

Outcome: actual shared Fetch response validation and capture-bound browser request flight using joined 01–04 helpers and existing D08 owner coordinator. Exact frozen original bytes, seven canonical routes, no alternate target, no fallback, no automatic retry. A logical result is not actual fetch/body settlement. The future H01 command owner claims synchronously before dispatch and retains this flight until its actual settled promise; it owns storage, replay authorization and exact-token release, not this transport. Shared response consumer is suitable for subsequent server-only GET adapter, but SSR profile/config/Next rewrites and page activation are excluded. API root is still disabled for narrative until genuine D04 authority and real ports are bound. No fake production responses, actors, service or client profile.

| Task | Owned source | Outcome |
| --- | --- | --- |
| T01 | `apps/web/src/shared/api/narrative-exchange.ts` and `.test.ts` | Prepared exact requests, shared marked response/header/status/DTO validation and actual response-body settlement |
| T02 | `apps/web/src/shared/api/narrative-browser.ts` and `.test.ts` | One actual capture-bound fetch per invocation, 5s logical deadline, existing owner effects, separate actual settlement and focused tests |

Four new source/test paths; no existing source edits, manifest/lockfile, Next configuration, API, page, storage or resource authority changes. No new owner/session lifecycle. Run only assigned offline build/typecheck and Node Vitest tests with stubbed fetch and real streams. No dev-slot, real network/provider/SQL/Temporal, activation or main merge. Archive, join, publish and read back remote before retirement. Global graph clearance remains mandatory before main integration.

## Closure receipt (2026-12-02)

- Source `12ebcd49c249078e3343b2501aa48d7feaa69fdc` adds exactly `narrative-exchange.ts`, `narrative-exchange.test.ts`, `narrative-browser.ts` and `narrative-browser.test.ts` under `apps/web/src/shared/api/`; no existing source, manifest, lockfile, API, page or configuration edit.
- Proof and disposition: [PROOF.md](PROOF.md#recorded-results-2026-12-02).
- Remaining (not claimed): the H01 command owner and exact flight token, SSR server reader and profile/rewrites, page activation, real root and genuine D04 authority, browser/Next effective-target proof, combined extrema and native M1, and global module-graph clearance before D07/D09 main integration.
