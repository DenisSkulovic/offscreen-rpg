# AGF-01 | Source map (refreshed at EG-1)

Refreshed 2026-12-05 against the landed LLM-D01-01 at `main` `411babf41`, rechecked at final Wave III `main` `68235c758` (`execute-generation.ts` unchanged between them) (merged at `7a4b04b0b`; [archived packet](../../../archive/2026-12/other/2026-12-04--llm-d01-01-native-generation-policy/SOURCE-MAP.md)). This replaces the pre-EG-1 planned rows.

## Landed facts

| Anchor | Fact |
| --- | --- |
| `src/execution/execute-generation.ts` (746 lines) | **No imports at all**, so no runtime `ai` (F01 premise holds). Exports types `HoldReason`, `UnresolvedReason`, `FinancialDisposition`, `TerminalReason`, `ObservationReason`, `TaskOutcome<T>`, `GenerationClock`, `GenerationPolicy`, `AttemptRef`, `PreviewChunk<P>`, `GenerateInput<P>`, `AttemptResult<T>`, `OpenResult`, `SemanticVerdict`, `SettlementResult`, `GenerationPorts<T,P>`, and one function, `executeGeneration(taskId, policy, ports, signal): Promise<TaskOutcome<T>>`. Module-private helpers `assertPolicy` (line 200) and `settled` (line 228). |
| Owner/observer union | `openTask()` returns `opened \| existing \| open-conflict \| open-unconfirmed \| denied{noEffect}`. Only `opened` proceeds; every other result yields `observation-only` (with `inspectTask` status) or `terminal denied` with `not-sent`. |
| Disposition port | `reserveAttempt(AttemptRef)` and `authorizeDispatch(AttemptRef)` return `reserved\|authorized`, `denied` or `unknown`. `settleAttempt(AttemptRef, AttemptResult)` returns a `FinancialDisposition` or `ack-unknown`. `closeTask(reason)` returns `closed\|conflict\|unknown` and is retried once on `unknown`. |
| Native-call injection | `generateOne(GenerateInput<P>) → AttemptResult<T>`: the caller's closure composes `generateText` (`generation-policy.test.ts` `completeAttempt`, lines 535–580: `stopWhen: isStepCount(1)`, `maxRetries: 0`, `abortSignal`). This is the pattern that AGF-01's `invokeNative` follows. |
| **Single-task owner** | `executeGeneration` opens, runs the attempt loop and closes **within one call**. Its counters (`logical`, `physical`, `quantity`, `transients`, line 322) are call-local. **The landed owner cannot run several logical steps without reopening**, so the pre-EG-1 plan to "expose a step function from the fresh-open branch" of this function cannot be met as written. The planner resolution is below. |
| Transient handling | `transient` with no preview and a no-send or settled-compatible disposition is retried with bounded backoff inside the same logical attempt (lines 640–665) |
| Package | `package.json` scripts `test`, `typecheck:openrouter`, `test:openrouter` (45 s), `test:generation` (180 s, `generation-policy.test.ts`), both with `unshare --user --map-root-user --net` and `env -i`. `tsconfig.openrouter-test.json` (`noEmit`, `rootDir .`) includes both integration files. Dev `ai@7.0.183`, `@openrouter/ai-sdk-provider@3.1.0`; runtime `@ai-sdk/provider` (catalog 4.0.39), `zod@4.6.7` (moved to dev by AGF-00). |
| Tests | `test/unit/execute-generation.test.mjs` (730 lines) and `stream-guard.test.mjs`; integration `generation-policy.test.ts` (28 cases) and `openrouter-adapter.test.ts` (15) |

## Planner resolution (2026-12-05)

The lane is a **sibling entry in the same file** over the **same port contract**. It does not wrap `executeGeneration` or reopen an operation. `executeGeneration`, its outputs and its tests stay unchanged.

- `openProposalLane(taskId, policy, ports, executor, signal)` calls `openTask` once, using the same owner/observer mapping as `executeGeneration`.
  - Only `opened` returns `{ kind: 'owner', operationId, step(request), close() }`.
  - Every other result returns the same `observation-only` or `terminal denied` outcome shapes. Observers never receive `step`.
- `stepOperation(operationId, executor, request, policy, ports, signal)` is the durable entry (F02).
  - It first calls the lane port `bindStep(operationId, executor)`. That port returns the operation's recorded state (`deadlineAt`, next logical and physical ordinals, cumulative quantity, sticky stop) only if `executor` equals the exact-Run binding recorded at open. Otherwise it returns `denied` or `unknown`, before any reserve or send.
  - The lexical `step` is `stepOperation` bound to the executor recorded at open, so both entries share one code path and port-held counters. **Caps, ordinals, deadline and sticky stops live in the port record, never in memory.**
- Each step runs the landed sequence `reserveAttempt → authorizeDispatch → invokeNative → settleAttempt`, with `AttemptRef` ordinals taken from the port record.
  - Each step is one logical attempt: no regeneration, no repair and no transient resend in E1 (`transient` maps to `failed` with code `transient`, or `unknown` when settlement is unresolved).
  - Preview is unused.
  - The module-private `assertPolicy` and `settled` are reused unexported.
- Lane ports: `Pick<GenerationPorts, 'clock' | 'openTask' | 'inspectTask' | 'reserveAttempt' | 'authorizeDispatch' | 'closeTask'>`, plus the lane's **own** `settleAttempt(attempt, LaneObservation) → SettlementResult`, `bindStep` and `invokeNative(request, {attempt, signal, budgetMs})`. `GenerationPorts` and `AttemptResult` are unchanged; the lane reuses only `FinancialDisposition` and `SettlementResult`. `LaneObservation` carries `quantity` and `cost` as `known | absent | unresolved`.
- **`invokeNative` result union:** `{kind:'ok', finishReason, toolCalls, content, responseMessages, object?, quantity, cost, cleanup}` or `{kind:'error', transient: boolean, quantity, cost, cleanup}`. A throw from the caller's closure is mapped by that closure to `error` with absent quantity and cost, never to zero.
- **Generic structural types (F01).** `messages`, `tools`, `responseMessages` and `object` are generic type parameters of the lane (`<Msg, Tools, Obj>`), so the file keeps zero imports, not even `import type` from `ai`. AGF-05/06 infer the native types; the T02 `typecheck:proposal` run is the no-cast proof.

### Lane port contract (readiness H1; the fake port and AGF-06 must implement exactly this)

1. `bindStep(operationId, executor, logicalAttemptId)` is **one serialized atomic transition**: verify the exact-Run executor; refuse if a sticky stop exists or any earlier attempt is allocated but unsettled (in flight, or authorized and unsettled after a crash); check caps against recorded counters; allocate and advance logical and physical ordinals; mark this attempt in flight. It returns the recorded policy, deadline, ordinals and a lease bound to the executor.
2. A second bind with the same `logicalAttemptId`, or while another attempt is in flight, returns `denied`. The lane maps it to `refused` or `unknown` with zero sends.
3. `authorizeDispatch` is one-use per `AttemptRef`. A repeat returns `denied` or `unknown`, never `authorized` again. `reserveAttempt`, `authorizeDispatch`, the lane `settleAttempt` and `closeTask` are fenced to the lease's executor binding.
4. **Policy immutability.** The port record holds the policy (or its digest) and deadline from open. The lane uses the recorded policy and deadline. A later call passing a looser policy is ignored or refused. `StepRequest.remaining` is only a lower bound.
5. **`logicalAttemptId`** is the idempotency key supplied by the caller (record §2.4: the Workflow passes a deterministic Activity input); `bindStep` enforces monotonic order. The lane never invents one. The in-process entry derives it from its own counter.
6. Cumulative quantity and sticky stops (`unknown` settlement, invalid quantity, unconfirmed cleanup) are written through the lane `settleAttempt` and `bindStep` into the port record, so they survive process loss.
7. **Hung native call.** The lane races `invokeNative` against `min(attempt cap, remaining deadline)` on the injected clock and aborts the signal. A call that ignores abort, or unconfirmed `cleanup`, becomes `unknown` with a sticky stop, still settled with `unresolved` quantity.
8. The lane rejects an incomplete executor tuple locally with zero port calls, then calls `bindStep`, then checks deadline and caps from the returned record.
9. **No internal retry in `invokeNative` (caller obligation, source check M4).** "One physical send per logical step" holds only if the injected `invokeNative` itself performs a single transport attempt. Every composition (T02 harness, AGF-05 `fixtures.ts`, AGF-06 `activities.ts`) must use `maxRetries: 0`, `stopWhen: isStepCount(1)`, no repair and no download, and prove one POST per step. The lane cannot enforce this.
10. **Settle after close.** The in-process owner awaits its in-flight step before `closeTask`, but a durable port must still accept and record `settleAttempt` after `closeTask`, or refuse `closeTask` while an attempt is in flight. Otherwise attributable expense can be left unsettled (source check M2). Lease expiry or crash reclaim of an in-flight attempt is **not** modeled: a crashed in-flight attempt blocks the operation conservatively until C01 custody defines reclaim.
11. **Atomicity is the port's, not the lane's.** The unit and native fakes are atomic only because JavaScript is single-threaded; they do not model a database race. Atomic `bindStep`/`authorizeDispatch` must be proven by the real port in AGF-06's fixture server and by the USG successor (C01), not by lane tests.
- This is a construction-plan resolution within record §2.3/§2.4 and the F02 disposition. It changes no ownership. It is confirmed by the focused F01/F02 re-check ([PROOF](PROOF.md#f01f02-focused-re-check-brief)).

## Planned delta

| Path | Delta |
| --- | --- |
| `src/execution/execute-generation.ts` | **Additive:** lane types, `openProposalLane` and `stepOperation`. The existing exports keep identical behavior, and the file keeps zero imports. |
| new `test/unit/proposal-lane.test.mjs` | Table-driven fake `invokeNative`, port record and clock |
| `package.json` | Scripts `typecheck:proposal` and `test:proposal` (`timeout --kill-after=5s 180s unshare --user --map-root-user --net -- env -i "$(command -v node)" --test test/integration/proposal-lane.test.ts`). No dependency change. |
| new `tsconfig.proposal-test.json` | `extends ./tsconfig.json`, `noEmit`, `rootDir .`, includes only `test/integration/proposal-lane.test.ts` |
| new `test/integration/proposal-lane.test.ts` | Native composition: `generateText({ model, instructions, messages, tools, toolChoice, stopWhen: isStepCount(1), maxRetries: 0, abortSignal })` inside `invokeNative`, through the OpenRouter adapter with an injected fixture fetch and an independent typed `LanguageModelV4`. It copies, not imports, the offline guard from `openrouter-adapter.test.ts`, and imports the lane from `../../dist/execution/execute-generation.js`. |
| `README.md`, `CONTRACT.md` | One private-lane row under "Realized generation policy"; NOT RUN beyond what passes |
| `src/index.ts`, `test/integration/{openrouter-adapter,generation-policy}.test.ts`, `stream-guard.ts` | Unchanged (`index.ts` is deleted by AGF-00 T03 if that has joined first) |

## Landed interpretation (2026-12-05, T01/T02 receipt)

The built lane differs from the planned text in these ways, none of which changes ownership:

- Generics are `<Msg, Tools, Spec, Obj>`; tool selection is a `selectTools(exposure)` port and `outputSpec` a port field, which keeps the file import-free with no cast.
- `stepOperation`'s `policy` argument is ignored; the recorded policy governs and `request.remaining.deadlineAt` can only shorten the deadline. The in-process `step` derives `logicalAttemptId` as `${operationId}#n` when the request omits it, so a fresh lane over the same record collides unless the caller supplies ids (the durable caller does).
- Content parts are allowlisted to `text`, `reasoning` and `tool-call`; any other type is `unsupported-content`.
- Any sent attempt without a valid known quantity (including a provider error with absent usage) is `unknown` and sticky (`quantity-invalid`).
- The port must derive sticky stops itself from the settled observation (`stop`, non-known quantity, unresolved/`ack-unknown`/`settled-held` settlement, authorized-then-`not-sent`) and keep any unsettled attempt blocking the next `bindStep`.
- Native harness helper: `test/integration/proposal-lane/native.ts` (usage-to-quantity mapping) is the one place AGF-05 and AGF-06 reuse.
