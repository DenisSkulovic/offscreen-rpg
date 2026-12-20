# MEX-01 | Quote and routing in Models

**State:** Done

**Standing:** Built, reviewed (review 01 APPROVED, [review-01.md](review-01.md)) and landed on main 2026-12-20.

**Kind:** requirements change (Models gains two statements; Story Play behavior unchanged).

**Outcome:** `@offscreen/models/execution` exports `quoteMicrousd` and `openRouterRouting`; Story Play's `quoteOf` and `providerRouting` call them with the route's values and keep their decisions (route, mode, live-only `max_price`, work limits).

**Statements:** MOD-39 (quote), MOD-40 (routing) in [CONTRACT.md](../../../../../packages/ai/models/CONTRACT.md). Spec tests in `packages/ai/models/test/unit/quote-routing.test.ts`, failing before the code.

**Judged against (unchanged):** SP-58 (the quoted maximum), financial integrity's "amount held is derived from the exact final request … rounded up".

**Verification:** Models unit tests; Story Play typecheck; Worker start test unchanged.
