# D07-E1-03 | bounded browser/SSR response frame

**PROPOSED; independent readiness and explicit commission required.** Target `implementation/playable-campaign-integration` at `13ba922408857be719f4d52378a0a6fa18dc6b4f`; Change branch `change/d07-e1-03-response-frame`. Selected D07/D09 architecture `c99b1b9de7904223deac1933db0b3df909f80112`. [Register](../README.md) · [source map](SOURCE-MAP.md) · [tasks](TASKS.md) · [proof](PROOF.md). D07-E1-01 is joined with build/16 tests PASS and inherited global graph FAIL (differential PASS). No D04, D08, 02 or native dependency for this source-only transport slice. D07 owns the one future browser/SSR narrative reader; do not activate it in a host or duplicate a domain parser.

Outcome: acquire one Fetch decoded-byte response body under the caller's existing deadline, read into a fixed-cap buffer, pass complete bytes to actual 01 framing guard, and keep actual body cancellation/lock cleanup distinct from logical abort/refusal. Future browser and SSR callers share this exact reader. The logical result never implies client flight or durable server settlement. This is a physical realization of the accepted [compact framing and settlement](../../../../../docs/technical/platform/http-api-and-client-contracts.md#compact-framing-and-settlement) and [H01 client custody](../../../../../docs/technical/client/state-and-server-boundary.md#local-command-custody-h01-closed), not a new lifecycle or owner store.

| Plane | Planned delta | Assigned proof |
| --- | --- | --- |
| Product | No exposed behavior | No route, page, fetch or profile activation |
| Technical | Response body caps, actual compact decoder, caller abort/owner checkpoint, separate real cleanup | Focused native WHATWG stream tests |
| Code | Add `apps/web/src/shared/api/narrative-response-frame.ts` and `apps/web/src/shared/api/narrative-response-frame.test.ts` only | Filtered interface build, one Vitest file, graph non-regression |

No existing source edits, dependencies, export/lockfile changes, legacy/fixture rewrite, new timer, network or provider. One coordinator, one bounded implementation task. The read helper is not a trusted response: header/redirect/status/DTO/route/owner correlation, actual transport fetch deadline and flight composition remain downstream. Verify exact source and receipt on target, obtain independent readiness/commission, then implement and close without another routine approval. Global graph clearance remains mandatory before main integration and activation. No successor dispatch, main merge or native run.
