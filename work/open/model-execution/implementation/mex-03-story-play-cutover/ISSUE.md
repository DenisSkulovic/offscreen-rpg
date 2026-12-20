# MEX-03 | Story Play cutover and migration

**State:** Selected

**Standing:** Waits for TP-E1 and USG-D02-02 on main and for MEX-02 built.

**Outcome:** Story Play's SP-58/59/65..68/115/201 become consumption statements, SP-64 gains the in-authorization re-check; `model-call/` and `story_model_call` are deleted; `model-step.ts`, `recovery-calls.ts`, `inspection/steps.ts` read and write through MEX; `admit` = running, not cancelled, `mayPlay`, story present; one migration with the design's preconditions; dependency-cruiser and ESLint rule paths move.

**Spec tests:** Story Play runs through MEX; revocation and erasure before authorization prevent the send; migration copy, liabilities preserved, and each precondition refusing without mutation.
