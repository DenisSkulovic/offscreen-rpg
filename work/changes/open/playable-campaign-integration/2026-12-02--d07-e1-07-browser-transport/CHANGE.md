# D07-E1-07 | capture-bound narrative browser transport

**READY ([Pass 07](../readiness/pass-07.md)); owner-commissioned 2026-12-02 with its complete routine lifecycle.** Repository `DenisSkulovic/offscreen-rpg`; target `implementation/playable-campaign-integration`, inspected `105161d3ba489468fa0305601f9c53e6cec63ec3`, 01–06 joined. Change branch `change/d07-e1-07-browser-transport`. Selected architecture `c99b1b9de7904223deac1933db0b3df909f80112`. [Register](../README.md) · [source map](SOURCE-MAP.md) · [tasks](TASKS.md) · [proof](PROOF.md).

Outcome: actual shared Fetch response validation and capture-bound browser request flight using joined 01–04 helpers and existing D08 owner coordinator. Exact frozen original bytes, seven canonical routes, no alternate target, no fallback, no automatic retry. A logical result is not actual fetch/body settlement. The future H01 command owner claims synchronously before dispatch and retains this flight until its actual settled promise; it owns storage, replay authorization and exact-token release, not this transport. Shared response consumer is suitable for subsequent server-only GET adapter, but SSR profile/config/Next rewrites and page activation are excluded. API root is still disabled for narrative until genuine D04 authority and real ports are bound. No fake production responses, actors, service or client profile.

| Task | Owned source | Outcome |
| --- | --- | --- |
| T01 | `apps/web/src/shared/api/narrative-exchange.ts` and `.test.ts` | Prepared exact requests, shared marked response/header/status/DTO validation and actual response-body settlement |
| T02 | `apps/web/src/shared/api/narrative-browser.ts` and `.test.ts` | One actual capture-bound fetch per invocation, 5s logical deadline, existing owner effects, separate actual settlement and focused tests |

Four new source/test paths; no existing source edits, manifest/lockfile, Next configuration, API, page, storage or resource authority changes. No new owner/session lifecycle. Run only assigned offline build/typecheck and Node Vitest tests with stubbed fetch and real streams. No dev-slot, real network/provider/SQL/Temporal, activation or main merge. Archive, join, publish and read back remote before retirement. Global graph clearance remains mandatory before main integration.
