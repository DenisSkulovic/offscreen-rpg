# IF-E1-05 | task queue

Base SHA: `5d2e36946ad2e9237a445d86e64c5d41bd7d001c`; latest: recheck. Change state: READY (dependency-gated); not commissioned. Contract owners: [CHANGE](CHANGE.md), [SOURCE-MAP](SOURCE-MAP.md). Shared path lock: No shared manifest edits.

Tasks: T01 → T02 → T03 → T04; selected task: none. Serial only; no concurrent child writes or builds.

## T01 | Implement bounded duplicate-aware JSON and decimal cost | PLANNER-READY

DEPTH=PATCH

Requires: 04 joined (private immutable wire contract)
May write: `packages/ai/inference/src/providers/openrouter/decimal.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: [WIRE-CONSTRUCTION §3](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#3-response-parser-and-exact-cost); `packages/ai/inference/src/canonical-json.ts`; `packages/storyteller/src/providers/openrouter.ts::usdToMicrousd`
Algorithm: Implement bounded lexical walk with native JSON parsing, exact numeric lexemes by path, duplicate key rejection, limit checks and integer ceiling conversion; no floating-point currency. Return static invalid on malformed or unrepresentable facts. Preserve exact representable overrun; no coercion or guessed zero. No response text in errors.
Test: none — T04 owns proof.
Negative: Duplicate escaped key, exponent overflow, negative number and >64KiB reject.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T02 | Normalize independently attributable usage and content | PLANNER-READY

DEPTH=PATCH

Requires: T01 source receipt and exact preceding postcondition
May write: `packages/ai/inference/src/providers/openrouter/normalize.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/ai/inference/src/providers/openrouter/decimal.ts`; `packages/ai/inference/src/recipe-contract.ts`; [WIRE-CONSTRUCTION §3](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#3-response-parser-and-exact-cost); pinned V4 result/usage/tool-call types; [WIRE-CONSTRUCTION §2.1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#21-exact-approved-recipe-specimen-ir-h02)
Algorithm: Implement exact required generation, identity, native metering and cost validation before content; known-valid and known-invalid share full facts, unknown preserves independently validated nullable partial facts and trustworthy identity. Match one named call or one terminal schema. Emit plain StoredResult and exact ProviderObservation from WIRE-CONSTRUCTION §3 and custody §1; no V4 reconstruction before durable settlement in 14, no raw metadata. Prepare strict generation-lookup parser for existing claimed ID only; no network here. Never return a successful result for invalid or uncertain outcome. Apply shared §2.1 predicates and duplicate-aware nested JSON parse before known-valid, settle known-invalid facts on content failure.
Test: none — source gate; T04.
Negative: Known charge with invalid result stays charged-invalid; missing usage and identity conflict unknown; no fabricated cached/reasoning zero.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T03 | Construct private bounded transport | PLANNER-READY

DEPTH=PATCH

Requires: T02 source receipt and exact preceding postcondition
May write: `packages/ai/inference/src/providers/openrouter/transport.ts`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/ai/inference/src/wire.ts`; `packages/ai/inference/src/providers/openrouter/normalize.ts`; [WIRE-CONSTRUCTION §4](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#4-bounded-transport)
Algorithm: Implement injectable one-POST HTTP adapter, fixed origin/headers, deadline and cancellation, no redirects/retries, capped decompressed body, fatal UTF8 and static errors. Dispose timers/reader/listener, return bounded observation. Do not add root export, env reader or actual call. Guard permit will be supplied by 14; adapter module remains internal and cannot constitute public paid entrypoint.
Test: none — T04.
Negative: Abort/overflow/timeout/redirect/non-2xx without trustworthy complete metering never assumed free.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.

## T04 | Prove receipt and transport discriminators | PLANNER-READY

DEPTH=PATCH

Requires: T03 source receipt and exact preceding postcondition
May write: `packages/ai/inference/test/decimal.test.mjs`, `packages/ai/inference/test/normalize.test.mjs`, `packages/ai/inference/test/transport.test.mjs`
Must not write: other packets, protected runtime/config, unassigned files.
Read: `packages/ai/inference/src/providers/openrouter/decimal.ts`, `normalize.ts`, `transport.ts`; [WIRE-CONSTRUCTION §3–4](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#3-response-parser-and-exact-cost); [WIRE-CONSTRUCTION §2.1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#21-exact-approved-recipe-specimen-ir-h02)
Algorithm: Inject fake fetch/ReadableStream; assert exact POST body, no retry, redirect error, cancellation, chunked overflow including multibyte/fatal UTF8, static canary-free error. Receipt tests exact cost rounding 0.0000001->1, exponent, duplicates, malformed usage, overrun, header/body conflict, missing cache, known-invalid route/content, exact tool/terminal StoredResult, nullable partial facts and normalized result privacy. No actual credentials or external fetch. Reconciliation parser negative wrong ID and conflicting native metering. Cover oversized/control/malformed ID, duplicate nested keys, invalid args/schema with known charge.
Test: repo root: `pnpm --filter @offscreen/inference build && pnpm --filter @offscreen/inference test`.
Negative: Zero raw secret/prompt/body in errors; one fake transport max on timeout, no retry; invalid JSON duplicate never yields known successful result.
Stop: unexpected source/pin/ownership or material contract contradiction; no architecture decisions by executor.
Receipt: changed paths, exact postcondition, actual command/exit or NOT RUN, negative outcome if assigned, unresolved mismatch.
