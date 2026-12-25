# SPR-02 | Models: prepared native step and supplier evidence

**State:** Done
Joined the renewal, merged to `main` in `e6c836bb8`; epic acceptance (built-result review, scripted journeys) pending.

Part of [SPR-E1](../EPIC.md). **Kind:** requirements change, baselined (MOD-35, MOD-36 are `(not built)`).

**Outcome:** Story Play's guarded model call sends one prepared native request through Models, which validates the result and qualifies the supplier's evidence independently of the output's validity, with no financial authority.

**Requirements:** [Models, prepared native step](../../../../../packages/ai/models/REQUIREMENTS.md) MOD-35, MOD-36, with MOD-11, MOD-16 and MOD-30; design reference: the [generation-step design](https://github.com/DenisSkulovic/offscreen-rpg/blob/ec3f474089452d50f87eb65d5253837ffdcf5c98/work/archive/2026-12/story-play/2026-12-19--story-play-generation-step/PROPOSAL.md) sections on the prepared invocation and evidence. Consumer: Story Play SP-58, SP-59, SP-65 (SPR-04 T02).

**Mechanism map:**

- **Modify:** `createStepInvoker` in `src/execution/step-invoker.ts` already prepares the wire bytes (`PreparedWire`), streams under caps and reports effect ids. The developer establishes, against MOD-35 and MOD-36, what it misses: the answer, object and tool-call terminals; result validation; evidence qualification as a separate result field; the absence of any financial port. Close exactly those gaps in place.
- **Remove:** any part of `invoke.ts`, `execute-generation.ts` or `live-receipt.ts` that only the old Story Play consumes and that the prepared step supersedes. Check consumers first (`grep -rn "@offscreen/models"`); keep what any remaining consumer needs, and list what goes. The old Story Play stays a consumer until SPR-05: what it alone uses is deleted in SPR-05, not here.
- **Retain:** the transport, scripted wire capture, stream guards.

## T01 | prepared native step and evidence qualification | Ready

Mechanism: the step invoker, its result type and its tests.
Outcome: MOD-35 and MOD-36 pass; their markers are removed; the step's result carries `{ terminal, output | validationError, evidence: { qualified, effectIds, usage } }`.
Requires: none.
Start from: `packages/ai/models/src/execution/{step-invoker,result,classify,native-mapping,transport}.ts`, `CONTRACT.md`, `packages/ai/models/test`.
Requirements: MOD-35, MOD-36, MOD-11, MOD-16, MOD-30.
Boundaries: Models only. Shared resources: Models' export map (owned here).
Algorithm: none beyond the contract: one send per prepared request; evidence is qualified from the supplier's response metadata whether or not the output validates; nothing in Models reserves, authorizes, settles or releases.
Disappears: what the developer finds superseded and unconsumed, listed in the handoff.
Tests: MOD-35 and MOD-36 specification tests first, against the scripted transport: a valid tool-call terminal; an invalid object output with qualified evidence; a cutoff that is never sent; no financial dependency in the module graph. `pnpm --filter @offscreen/models test`.
Gate: pnpm check:structure
Stop: if a terminal or evidence field cannot be supported by the transport's provider format, stop and report it with the response sample.

## T02 | scripted charge through the transport | Ready

Mechanism: the charge read of a step and the scripted transport's generation record.
Outcome: MOD-25 passes: a scripted step's supplier evidence qualifies from its script, never from the provider, so scripted stories settle through the same guarded path as live ones (SP-121). Required before SPR-04 T02 can pass in scripted mode.
Requires: T01 (`90b7b4d0a`: evidence as its own field).
Start from: `src/execution/{invoke,supplier-charge,openrouter-generation,transport}.ts`, the scripted transport's script users (about ten), `CONTRACT.md` MOD-25.
Requirements: MOD-25, MOD-20, MOD-21, SP-121.
Boundaries: Models only; no Story Play file.
Algorithm: none beyond the contract: the generation record is read through the step's own transport; a scripted transport answers it from the script.
Disappears: any provider-only charge read path the scripted case used to bypass.
Tests: MOD-25 specification test first: a scripted step's evidence qualifies with the script's amount and makes no provider request. `pnpm --filter @offscreen/models test`.
Gate: pnpm check:structure
Stop: a script user outside Models that the change would break.

**T01 record:** `90b7b4d0a`; `pnpm --filter @offscreen/models test` PASS 168/168, typecheck, eslint and `pnpm check:structure` PASS. The step outcome is `{ result, possiblySent, evidence?, cleanup }` (no separate `terminal`: `result` carries it). For SPR-05 to delete, used only by legacy Story Play: in `execute-generation.ts`, `stepOperation` and its lane types (the file goes except the `LaneNativeRequest` and `LaneNativeResult` re-exports); `live-receipt.ts` and its tests; the public exports `createPreviewHandoff`, `lookupOpenRouterGeneration` and `usdDecimalLexemesEqual` (their internal uses stay); `invokeNative` and `StepContext` from the public `StepInvoker`; `proposal-lane.test.mjs` and the legacy parts of the export tests; MOD-33's export list.

**T02 record:** `2ad5efb8e`; `pnpm --filter @offscreen/models test` PASS 169/169, typecheck, eslint and `pnpm check:structure` PASS. A scripted transport answers the generation record from an optional `generation` script (`GenerationScript`); without one the charge stays unresolved. SPR-04's scripted stories pass a `generation` script whose amount and tokens match the stream's, or the evidence is `contradictory` (MOD-23). Story Play, Worker and API suites NOT RUN (the field is optional).

**Closure:** joins the integration branch with its suite passing; CONTRACT and README updated in place.
