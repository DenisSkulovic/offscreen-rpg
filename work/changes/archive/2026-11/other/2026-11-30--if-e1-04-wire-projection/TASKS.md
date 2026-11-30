# IF-E1-04 | task queue

Base SHA: `5d2e36946ad2e9237a445d86e64c5d41bd7d001c`; latest: recheck. Change state: READY (dependency-gated); not commissioned. Contract owners: [CHANGE](CHANGE.md), [SOURCE-MAP](SOURCE-MAP.md). Shared path lock: No shared writes with 02/13; 03 manifest must already exist.

Tasks: T01 → T02 → T03; selected task: none. Serial only; no concurrent child writes or builds.

## T01 | Create data-only recipe and canonical bytes helpers | PLANNER-READY

DEPTH=PATCH

Requires: 03 joined (route descriptor and bounds)
May write: `packages/ai/inference/src/canonical-json.ts`, `packages/ai/inference/src/recipe-contract.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [WIRE-CONSTRUCTION §2](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#2-exact-sdk-projection-and-strict-schemas); `packages/ai/inference/src/route.ts`; installed V4 prompt/function tool declarations; [WIRE-CONSTRUCTION §2.1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#21-exact-approved-recipe-specimen-ir-h02)
Algorithm: Implement exact fixture registry, closed object schema subset, bounded strict serializer and validation. Reject non-JSON and unsupported schema constructs; sort schema/argument keys only as specified, preserve array ordering and text; no domain-specific source dependency. Private helpers; no transport. Implement literal complete registry and named predicates in §2.1; no instruction placeholders.
Test: none — T03.
Negative: Cycle/accessor/unsupported schema/duplicate required properties refuse.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T02 | Implement strict V4 wire projection | PLANNER-READY

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition
May write: `packages/ai/inference/src/wire.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/ai/inference/src/recipe-contract.ts`, `canonical-json.ts`, `route.ts`; [WIRE-CONSTRUCTION §2](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#2-exact-sdk-projection-and-strict-schemas); [WIRE-CONSTRUCTION §2.1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#21-exact-approved-recipe-specimen-ir-h02)
Algorithm: Implement exact options, role order, phase/schema/paired call identity checks and immutable fixed provider body. V4 responseFormat supplied on both steps but omitted on tool wire. Hash exact UTF8 body once; return body string and bounded digests, no headers passthrough. No fetch, no credentials, no caller-supplied phase at public API. Return static refusal not raw payload error. Require pinned sourceDigest and byte-exact selected system instructions, validate prior parsed tool input.
Test: none — source gate; T03.
Negative: Terminal tools forbidden, incorrect prior call ID/input refused; file/extra options and byte overflow refused.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T03 | Test exact bytes and refusal | PLANNER-READY

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition
May write: `packages/ai/inference/test/wire.test.mjs`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/ai/inference/src/wire.ts`, `recipe-contract.ts`; [WIRE-CONSTRUCTION §2](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#2-exact-sdk-projection-and-strict-schemas); [WIRE-CONSTRUCTION §2.1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#21-exact-approved-recipe-specimen-ir-h02)
Algorithm: Compare literal expected wire bodies and SHA for direct/tool/terminal, both SDK responseFormat shapes, UTF8 boundary including multibyte, stable key order and changed suffix, unexpected file, provider tool, extra header/option, schema mismatch, multiple calls and mismatched prior tool receipt. Global fetch throws, counter remains zero. Verify no `parallel_tool_calls` or fallback. No test accepts changed bytes under same digest. Assert modified instructions/digest/tool identity and prior oversized/control ID refuse.
Test: repo root: `pnpm --filter @offscreen/inference build && node --test packages/ai/inference/test/wire.test.mjs`.
Negative: A single changed byte produces a different hash; oversized exact UTF8 refuses; bad schema/phase does not construct body.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.
