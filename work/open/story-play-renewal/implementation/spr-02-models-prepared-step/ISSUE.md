# SPR-02 | Models: prepared native step and supplier evidence

Part of [SPR-E1](../EPIC.md). **Kind:** requirements change, baselined (MOD-35, MOD-36 are `(not built)`). **State:** planned.

**Outcome:** Story Play's guarded model call sends one prepared native request through Models, which validates the result and qualifies the supplier's evidence independently of the output's validity, with no financial authority.

**Requirements:** [Models, prepared native step](../../../../../packages/ai/models/CONTRACT.md) MOD-35, MOD-36, with MOD-11, MOD-16 and MOD-30; design reference: the [generation-step design](../../../story-play-generation-step/PROPOSAL.md) sections on the prepared invocation and evidence. Consumer: Story Play SP-58, SP-59, SP-65 (SPR-04 T02).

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

**Closure:** joins the integration branch with its suite passing; CONTRACT and README updated in place.
