# D07-E1-05 | focused actual API wire proof

Planning-time status: NOT RUN; actual results are recorded at the end of this file. Root cwd, installed pinned workspace, T00 frozen upstream sync verified and its pre-edit graph captured. Use real Node `http`/`net` ephemeral loopback fixtures, bind only `127.0.0.1` with port 0, close all owned sockets/server in finally and await close. Local offline tests, no DB/Temporal/provider/dev-slot/browser runtime. Exact compiled API helper imports from `../dist/src/application/http/{receive,response}.js`; import actual story-interface public subpaths. Do not mount real app routes in this Change. Real request/response semantics (not fake EventEmitter-only success); deterministic synthetic stream for unreachable malformed native framing/chunk type branches permitted alongside real native positives. No mock codec. Existing `d08-wire.test.mjs` and `d08-request-lane.test.mjs` remain unchanged.

```bash
pnpm exec turbo run build --filter=@offscreen/api...
node --test apps/api/test/d07-host-wire.test.mjs apps/api/test/d08-wire.test.mjs apps/api/test/d08-request-lane.test.mjs
pnpm repo:module-graph
```

| Vector | Required observable |
| --- | --- |
| Native complete GET zero length, native fragmented PUT with exact declared length, chunked valid PUT | receive complete exact original bytes; actual 01+04 accepts valid command path and DTO; no trim/transcode, wrong body key/campaign rejected before invocation |
| Native escaped/multibyte 24,000 UTF-16 prompt, fragmented at UTF-8 boundaries, legal max opening bytes | same scalar-valid prompt and exact bytes; no truncation; real actual 01/04 decoder; independently construct raw compact bytes |
| 2048 and 196608 exact raw receive cap and cap+1, fixed length and chunked (raw receiver tests may use arbitrary bytes before decode) | exact cap complete; +1 too large before copying overrun; oversize declared length no read/allocation; failure pauses, socket actually cleaned by caller using existing helper |
| Runtime invalid cap, negative/fractional declared length, zero-cap chunked/body, string chunk via setEncoding; declared length mismatch in controlled test where native Node won't expose it | malformed, no decoding or success; GET nonempty malformed; existing fixture behavior unchanged |
| Truncated native request/disconnect, stop while partial receive, normal complete close | loss or exact stop refusal, no late success; closeUnsafeMessage existing actual cleanup; dispose removes receiver listeners; no unbounded unread consumption |
| Native success writer opening preparing 202, published receipt 200, decision crossed sequence refuses, valid GET operation/current/history/scene/collection 200 (including >4KiB valid response) | actual route/status/correlation, exact literal UTF-8 body bytes/length, initiating exact player tag, marker and no-store; larger legal body succeeds within its route cap; no fixture 4KiB cap accidentally retained |
| Native host 409 owner-changed versus domain 409 key-conflict, PUT/GET-specific 503, other legal host/domain refusals | exact status/body, <=1024 bytes, no owner; crossed domain family/status and unknown runtime host code return invalid before header mutation |
| Native preseeded Set-Cookie, Location, ETag, Last-Modified, owner, Content-Encoding and Transfer-Encoding; conditional GET | forbidden headers stripped, exact native length/no-store/marker, no implicit 304 or content compression |
| Invalid/staff/mismatched ownerTag, crossed valid DTO, absent original PUT command, extra/private fields and over-cap input, wrong route | invalid with no committed headers/body; caller may write exactly one safe eligible refusal; no raw error text. Test rejection of a D04-valid crossed DTO (prove D04 accepts shape separately) |
| Already committed/ended/destroyed native response or simulated synchronous end failure | lost, no second status; incomplete committed writer destroyed; committed result not confused with actual finish |

Test fixture counts actual only. Include raw independent caps and wrong-body vectors, not just malformed-DTO rejection. Use current D08 native tests as regression gate for shared receiver and unchanged fixture writer. No new native harness infrastructure. No broad suite or repeated accepted 01–04/D04 proof when their source unchanged.

Gate: exact source diff relative to post-T00 baseline is three permitted paths; no lockfile, manifests, codec, route-policy, auth, lane, app, controller or fixture test edits. Build and all assigned tests PASS. T00 graph baseline and post-source graph: zero new/affected hard errors, warnings attributable to new imports must be resolved if unresolved/undeclared/forbidden, zero SQL-free closure violations or exceptions. If inherited sole `forbidden-authority-writer-import` remains, global FAIL truthfully with differential PASS only if verified; if cleared report actual PASS. Any new/affected hard error stops. Existing accepted D08 native qualification remains NOT RUN; this local proof is not real host registration, actual client/SSR, combined extrema or native M1. Future lane owns actual write finish/teardown, deadline, domain/auth promise settlement and no second permit; actual D04/D02/D05/D06 composition and global graph clearance before D07/D09 main integration and activation remain mandatory. Archive exact receipts, join and publish only to D07 Design branch.

## Recorded results (2026-12-02)

Source candidate `43c8b5ac1a78298b3a08cebde02b5cec2d142231` on `change/d07-e1-05-host-wire`, post-T00 base `dfd173bc6edd6ee10a2518388d29f99fb74eaca5`; diff is exactly the three permitted paths, no manifest or lockfile change, D08 route-policy, lane, auth, app and both D08 tests unchanged.

| Check | Result |
| --- | --- |
| `pnpm exec turbo run build --filter=@offscreen/api...` | PASS (26/26 tasks) |
| `node --test apps/api/test/d07-host-wire.test.mjs apps/api/test/d08-wire.test.mjs apps/api/test/d08-request-lane.test.mjs` | PASS, 54/54 (new 14; D08 wire 16 and request-lane 24 unchanged); real loopback HTTP on `127.0.0.1` port 0, all servers and sockets closed |
| Mutation check | a one-byte cap-comparison mutation in the compiled receiver failed 1 test; restored, 14/14 |
| Converged baseline `pnpm repo:module-graph` (post-T00, before edits) | FAIL inherited: sole hard error `forbidden-authority-writer-import` at `packages/story-engine/src/campaign/action-executions.ts:44`; 1382 source edges |
| Post-source `pnpm repo:module-graph` | **FAIL — inherited**, same sole hard error |
| Differential non-regression | PASS: hard-error and warning sets identical to the converged baseline; source edges 1382 → 1389 (the seven new imports of public story-interface subpaths in `receive.ts` and `response.ts`); no unresolved, undeclared or forbidden import, SQL-free closure violation or graph exception |

Global graph clearance remains mandatory before D07/D09 main integration and activation; the correction belongs to the story-engine authority-boundary owner. Readiness-deferred items M1 (per-request cap-sized allocation bounded only by the future lane's permits), L1 (actual convergence counts recorded above), L2 (`invalid` leaves the one safe refusal to the future lane) are recorded. Accepted D08 native qualification remains NOT RUN; this local proof is not host registration, client/SSR, combined extrema or native M1.
