# AGF-01 | Proof schedule

All NOT RUN at planning.

| Gate | Indispensable before | Content |
| --- | --- | --- |
| A1-G00 | Readiness submission | Source map rewritten against the landed symbols (F03): **done 2026-12-05**. Pins confirmed (`ai` 7.0.183, OpenRouter 3.1.0, provider 4.0.39, Zod 4.6.7). LLM-D01-01 complete generation ACCEPT WITH CONDITIONS at `68235c758` (EG-1 holds). Remaining: the focused re-check below. |
| A1-G01 source/offline | Join to `implementation/agent-foundation` | TASKS commands: unit cases T01, native cases T02, existing suites unchanged |
| Design | E1-A acceptance (with AGF-05) | Joint use through the actual AGT loop |
| C01 / H01 / H02 | Any funded call, legacy retirement, durable workload | Held |

## F01/F02 focused re-check brief

This is one independent read-only reviewer in a fresh context: a readiness re-check, not a design committee. The inputs are the refreshed [SOURCE-MAP](SOURCE-MAP.md), [CHANGE](CHANGE.md), [TASKS](TASKS.md), `packages/ai/models/src/execution/execute-generation.ts` and `test/integration/generation-policy.test.ts` at the dispatch base, record §2.3/§2.4/§3.2, and [READINESS-01](../../../../open/agent-foundation/READINESS-01.md) F01/F02. The reviewer must answer:

1. **F01.** Can the lane be added with the file keeping zero imports, `generateText` composed only by callers through `invokeNative`, and no cast around native types?
2. **F02.** Does `bindStep` with port-held state give one authorization path for both entries? Is any send possible before the exact-Run check? Do caps, ordinals and sticky stops survive across Activities and processes?
3. **Predecessor.** Are `executeGeneration`'s behavior and tests untouched, and does the lane reuse the landed port semantics (open mapping, reserve, authorize, settle, close retry) without a second policy?
4. **Mechanics.** Is the "no transient resend in E1" mapping consistent with the landed `AttemptResult` and `FinancialDisposition` (`transient` → `failed`, unresolved → `unknown`)?
5. **LLM acceptance conditions.** Do TASKS T00/T01/T02 discharge conditions (1)–(8) listed in CHANGE? T00 is the only edit to `executeGeneration`: is it the smallest correction, and does it leave no unsafe direct path?
6. **Lane safety (commission list).** Atomic admission and counter advancement under duplicate or concurrent `stepOperation`; immutable original policy, deadline and executor binding; exact Run identity only from trusted Activity metadata; no send before admission; sticky stops and closure across processes; no reuse of an authorized or uncertain attempt.

Verdict per finding: CONFIRMED-RESOLVED or a new finding with severity. Only Critical/High block. Run at the dispatch base after the `68235c758` merge.

## Receipt (2026-12-05)

A1-G01 source/offline PASS on a cold build: unit 184/184, `typecheck:proposal` and `test:proposal` 26/26 under `unshare --net`/`env -i`, `typecheck:openrouter`, `test:generation` 31/31, `test:openrouter` 15/15; `execute-generation.ts` keeps zero imports. Independent read-only source check of the six lane-safety properties: JOIN, no Critical/High. Open for later owners: port atomicity proven only by fakes (real port in AGF-06 / USG successor), settle-after-close and no-internal-retry as port-contract items 9-11, L1-L4 (duplicate bind maps to refused, close retry after unknown, by-reference payloads). Not run: native funded/provider, readback after a lost settlement ACK.
