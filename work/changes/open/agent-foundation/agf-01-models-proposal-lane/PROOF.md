# AGF-01 | Proof schedule

All NOT RUN at planning.

| Gate | Indispensable before | Content |
| --- | --- | --- |
| A1-G00 | Readiness submission | Source map rewritten against the landed symbols (F03): **done 2026-12-05**. Pins confirmed (`ai` 7.0.183, OpenRouter 3.1.0, provider 4.0.39, Zod 4.6.7). LLM-D01-01 complete generation ACCEPT WITH CONDITIONS at `68235c758` (EG-1 holds). Remaining: the focused re-check below. |
| A1-G01 source/offline | Join to `implementation/agent-foundation` | TASKS commands: unit cases T01, native cases T02, existing suites unchanged |
| Design | E1-A acceptance (with AGF-05) | Joint use through the actual AGT loop |
| C01 / H01 / H02 | Any funded call, legacy retirement, durable workload | Held |

## F01/F02 focused re-check brief

This is one independent read-only reviewer in a fresh context: a readiness re-check, not a design committee. The inputs are the refreshed [SOURCE-MAP](SOURCE-MAP.md), [CHANGE](CHANGE.md), [TASKS](TASKS.md), `packages/ai/models/src/execution/execute-generation.ts` and `test/integration/generation-policy.test.ts` at the dispatch base, record §2.3/§2.4/§3.2, and [READINESS-01](../READINESS-01.md) F01/F02. The reviewer must answer:

1. **F01.** Can the lane be added with the file keeping zero imports, `generateText` composed only by callers through `invokeNative`, and no cast around native types?
2. **F02.** Does `bindStep` with port-held state give one authorization path for both entries? Is any send possible before the exact-Run check? Do caps, ordinals and sticky stops survive across Activities and processes?
3. **Predecessor.** Are `executeGeneration`'s behavior and tests untouched, and does the lane reuse the landed port semantics (open mapping, reserve, authorize, settle, close retry) without a second policy?
4. **Mechanics.** Is the "no transient resend in E1" mapping consistent with the landed `AttemptResult` and `FinancialDisposition` (`transient` → `failed`, unresolved → `unknown`)?
5. **LLM acceptance conditions.** Do TASKS T01/T02 discharge conditions (1)–(3) and the (4) evidence gaps listed in CHANGE, without editing `executeGeneration`?

Verdict per finding: CONFIRMED-RESOLVED or a new finding with severity. Only Critical/High block. Run at the dispatch base after the `68235c758` merge.
