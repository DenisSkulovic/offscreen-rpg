# NEXT-E1-01 | task queue

Base `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; check actual Change branch and predecessor receipts at dispatch. Proposed; selected task none. PLANNER-BLOCKED pending P2 exact census reconciliation. Shared path custody: web/API/infra as named. Dispatch serial T01 → T02 → T03. No concurrent child builds or tests in one checkout.

## T01 | Exact route matcher | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, Ratified contract; P2 closed.

May write: apps/api/src/modules/auth/web-v1-protocol.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../SOURCE-MAP.md exact alias map; ../INTERFACES.md A; apps/api/src/app.ts existing policy order.

Algorithm: Implement typed legacy/refused/admitted result, literal-first segment templates, exact methods, header cardinality from rawHeaders, SSE query extraction without changing other query bytes, purpose/mode discrimination; reject alternate namespace spellings, ambiguous encoding and bearer; no dynamic wildcard.

Test: Source gate: compile in T03

Negative: Missing/duplicate header, wrong method, encoded slash/dot, near prefix, SSE mixed header/query, terminal non-web method do not alias

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T02 | Opaque incarnation and context | PLANNER-BLOCKED

DEPTH=PATCH · CODE/WIRING. Requires: accepted packet, actual commission, T01 source postcondition.

May write: apps/api/src/modules/auth/web-owner-tag.ts; apps/api/src/modules/auth/web-v1-context.ts. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: ../INTERFACES.md A; T01 result; apps/api/src/modules/auth/identity.ts requireUser.

Algorithm: Implement exact HMAC tuples, compare in constant-time after syntax/length, request WeakMap and internal resolution slots, single admitted tag response handling with transition override. Errors no replacement tag; context keyed only by actual headers object; no default secret. Keep module inert.

Test: Source gate: compile in T03

Negative: Same user/different session or staff re-entry changes tag; attacker-set header cannot create context

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.

## T03 | Test protocol and tag primitives | PLANNER-BLOCKED

DEPTH=PATCH · TEST. Requires: accepted packet, actual commission, T02 source postcondition.

May write: apps/api/test/web-v1-protocol.test.mjs. Must not write: other packet paths, canonical contracts, other roles/foreign resources; no unassigned runtime operation.

Read: T01/T02 outputs; ../SOURCE-MAP.md exact alias table.

Algorithm: Table-drive all admitted methods and deliberate exclusions, legacy unchanged, query preservation, marker/refusal inputs, deterministic synthetic HMAC and purpose/session/epoch/rotation differentiation. Test raw duplicate and ambiguous normalization cases.

Test: pnpm --filter @offscreen/api build && node --test apps/api/test/web-v1-protocol.test.mjs

Negative: No alias from encoded or nested prefix; duplicate headers rejected; tag never contains source identifiers

Stop: Unexpected contract or unlisted affected caller; preserve baseline and return exact evidence to planner

Receipt: exact changed paths and source postcondition, actual assigned command/result or NOT RUN, unexpected drift and retained constraints. No broader acceptance claim.
