# D08-E1-01 | task queue (planner candidate)

Base `2fe07fa06fdfd49fb887622329429d2e6867107b`. Planner candidate; no dispatch. Serial T01 → T02 → T03. Predecessors: none. [Construction](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CONSTRUCTION.md); canonical HTTP/identity sections. No shared generated output or runtime collision permitted.

## T01 | Route and credential capture | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: verified Change predecessor receipts and exact ABI postconditions in group graph. May write: `apps/api/src/application/http/route-policy.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/modules/auth/web-v1-protocol.ts`, `apps/api/src/modules/auth/web-owner-tag.ts`, `apps/api/src/app.ts`; [API-CONSTRUCTION.md §A1](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Implement closed classifyD08Request(method, originalUrl, rawHeaders, peerIp, policy) returning legacy/refusal/admitted; exact alpha/beta GET, compute POST; case/encoded/ambiguous alternatives that normalize into namespace refuse before legacy. Capture detached route, expected tag and one exact native cookie pair, framing mode and raw bounds; no permit or auth. Apply canonical refusal precedence; exact raw cardinality and no identity headers or bearer. No GET bytes, only canonical decimal length or single chunked POST.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: Unknown/malformed/disabled route cannot reach proof; coalesced duplicate cookie or owner rejects.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T02 | Fixture grammar and fixed response | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T01 source receipt and exact postcondition; predecessor receipts remain valid. May write: `apps/api/src/application/fixtures/contract.ts`, `apps/api/src/application/http/response.ts`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/modules/auth/web-v1-protocol.ts`, `apps/api/src/app.ts`; [API-CONSTRUCTION.md §A2](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Implement fixture DTO and strict canonical UTF-8 compact integer grammar (0..999, exact order and complete bytes, no BOM). Map exact known status/code pairs; fixed writer accepts only bounded known DTO or {code}, computes byte length once, native end, no cache validation/cookie/redirect; no tag on error. Committed or lost response never gets second status. Refusal cleanup owned by request lane/gate, not generic writer.

Test / source gate: Source gate only; later test card and joint 11 own executable proof. No native action.

Negative discriminator: If-None-Match:* never changes 200; no ETag or error owner tag; invalid grammar and oversize fail.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

## T03 | Offline wire discriminators | Planner candidate; independent readiness pending

DEPTH=PATCH

Requires: same Change T02 source receipt and exact postcondition; predecessor receipts remain valid. May write: `apps/api/test/d08-wire.test.mjs`.

Must not write: unassigned paths, other Changes, production or live activation. Read: `apps/api/src/application/http/route-policy.ts`, `apps/api/src/application/http/response.ts`, `apps/api/src/application/fixtures/contract.ts`, `apps/api/test/web-v1-protocol.test.mjs`; [API-CONSTRUCTION.md §A1/A2](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md); follow that section’s exact construction ABI and its canonical owner links.

Algorithm: Use actual compiled exports and loopback Node writer contrast. Table all canonical method/path, exact response/error map, malformed combinations and conditional GET. No DB, provider, or new host.

Test / source gate: Run the exact commands in PROOF.md from repo root, after this card’s test files exist. All assigned discriminators must pass; no native action.

Negative discriminator: Exact 200/body/headers; invalid route/cookie/framing/body and status/tag rejected.

Stop: any material contract, actual source/ABI, ownership or test-route mismatch goes to planner, not executor design. No dispatch before independent readiness, explicit commission and predecessor receipt.

Receipt: exact source SHA/diff/paths, postcondition, assigned command and actual result or NOT RUN, negative outcome if assigned, unresolved mismatch. Parent owns commit/join.

