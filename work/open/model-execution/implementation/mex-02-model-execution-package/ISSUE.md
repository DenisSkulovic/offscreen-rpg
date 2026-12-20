# MEX-02 | The model-execution package

**State:** Selected

**Standing:** Waits for the TP-E1 store on its integration branch, its base.

**Outcome:** `packages/ai/model-execution` with `REQUIREMENTS.md` (MEX statements, written first, with failing spec tests), `model_call` (schema per the design), `runModelCall`, `resolveOpenCalls`, `everyCallAccepted`, `generateStep`, early effect-id reporting, scope binding and the `admit` contract.

**Spec tests:** each verification item of the [design](../../PROPOSAL.md#verification-spec-tests-each-named-for-the-statement-it-proves), against disposable PostgreSQL.
