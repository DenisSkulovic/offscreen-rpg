# AGF-01 | Serial tasks (PROPOSED)

**Dispatch prerequisites:** the `main` merge (`68235c758`) into the integration branch, the focused F01/F02 re-check and a commission. EG-1 holds (2026-12-05). The source map was refreshed on 2026-12-05.

- One executor works in a linked worktree on `change/agf-01-models-proposal-lane` and writes only under `packages/ai/models/`.
- Read only: [SOURCE-MAP](SOURCE-MAP.md), record §3.2, AGT §5/§5a, LLM E1 §4.
- No credentials, provider calls, non-loopback network, dependency or lockfile change.
- Never cast around native types. Never access `result.output` on a proposal.

| Task | Writes only | Proof |
| --- | --- | --- |
| T00 predecessor correction | `src/execution/execute-generation.ts` (quantity validator and no resend after authorization only), `test/unit/execute-generation.test.mjs`, `test/integration/generation-policy.test.ts` (only the helpers and cases the correction changes, each listed) | `pnpm --filter @offscreen/models build && pnpm --filter @offscreen/models test && pnpm --filter @offscreen/models typecheck:openrouter && pnpm --filter @offscreen/models test:generation` and `test:openrouter` passing (generation-policy edited only as listed) |
| T01 lane | `src/execution/execute-generation.ts`, new `test/unit/proposal-lane.test.mjs` | `pnpm --filter @offscreen/models build && pnpm --filter @offscreen/models test` |
| T02 native harness | new `test/integration/proposal-lane.test.ts`, new `tsconfig.proposal-test.json`, `package.json` (scripts only) | `pnpm --filter @offscreen/models typecheck:proposal && pnpm --filter @offscreen/models test:proposal`; `test:openrouter` and `test:generation` unchanged and passing |
| T03 docs and gate | `README.md`, `CONTRACT.md` | Parent: scope diff, `git diff --check`, cold build, all test commands, `typecheck` |

## T00: predecessor correction (serial, first)

Implement the two corrections decided in [CHANGE](CHANGE.md#llm-d01-01-acceptance-conditions-owned-here-2026-12-05): module-private `observedQuantity`, and no resend after an authorized attempt. New unit cases: `NaN`, `Infinity`, negative, fractional, unsafe and absent quantity each stop with `unresolved` and never disable `quantityCeiling`; `transient` after `authorized` with `not-sent` → one send, terminal `authorization-unreleased`, no second reserve; `transient` with `settled-compatible` keeps bounded backoff. Report every changed existing assertion by name. Do not touch the exported types or any other branch. T01 follows on top and reuses `observedQuantity`.

## T01: the lane

Implement `openProposalLane` and `stepOperation` as in [SOURCE-MAP](SOURCE-MAP.md#planner-resolution-2026-12-05). The owner-bound `step` exists only on the `opened` result. Observers, duplicates and ambiguous opens never obtain it.

Each call:

- rejects an incomplete executor tuple locally with zero port calls;
- calls `bindStep(operationId, executor, request.logicalAttemptId)` (the [port contract](SOURCE-MAP.md) is atomic), refusing on `denied` or `unknown` with zero sends, then checks deadline, cancellation and caps from the returned record;
- takes ordinals from the port record, then runs `reserveAttempt → authorizeDispatch`;
- makes one call through the injected `invokeNative` port, settles it through `settleAttempt` and classifies the result. There is no transient resend in E1.

Unit cases (fake `invokeNative` and clock):

- `tool-calls` with valid unique calls → `proposals`, carrying native `responseMessages`.
- `stop` with no calls → `answer`.
- **Rejected:** `tool-calls` with zero calls, duplicate IDs, unknown names, invalid input, provider-executed parts, approval parts or result parts. Also unexpected `length`/`content-filter`/`other` finishes.
- `finalOnly` with a proposal → refused, with no regeneration.
- Caps never reset across steps, and attempt and physical ordinals are monotonic.
- Cancellation before the send makes no send. Cancellation during the send → `cancelled`, with the disposition from the port.
- Unknown settlement → `unknown`, which is sticky. The next call refuses without a send.
- Owner close runs once. A second close is refused.
- **LLM acceptance conditions (CHANGE):**
  - (1) `transient` after `authorized`, with `not-sent` → one send only, `unknown`, **sticky stop**, and no second `invokeNative`;
  - (2) `quantity` of `NaN`, `Infinity`, negative, fractional or absent → `unknown`, sticky, with the cap not disabled and the next step refusing without a send;
  - (5) abort before open → `observation-only`, no `step`, no send;
  - (6) a failing output or quantity validation after a send still calls `settleAttempt` exactly once, with the observed quantity state, before the classified failure is returned;
  - (7) `quantity`/`cost` known, absent and unresolved reach the port unchanged; absent is never zero;
  - (8) `ack-unknown` → `unknown`, sticky, no further send (modeled only; readback and funded custody are C01);
  - (6) order: `settleAttempt` runs before the failure is returned, for both an output failure and a quantity failure.
- **Port contract and concurrency (H1):** two concurrent `stepOperation` calls on one record → one `invokeNative` and one allocated ordinal; the same `logicalAttemptId` twice → one send; a re-delivered authorized or uncertain attempt → no send; fresh lane and closures over the same record keep ordinals, caps, deadline and sticky stop; a looser policy on a later call is ignored or refused; reserve/authorize/settle/close with a non-bound executor refuse; an incomplete executor tuple → zero port calls.
- **Hung native call (M2):** with a fake clock, an `invokeNative` that ignores abort → `unknown`, sticky, settled with `unresolved` quantity; unconfirmed cleanup likewise.
- **`stepOperation`:**
  - the bound executor → proceeds;
  - a different Run of the same Workflow ID, a different Workflow, or an absent field → refused with zero `invokeNative` calls;
  - caps are shared with the lexical entry, and a closed operation refuses.
- The existing `execute-generation.test.mjs`, `test:generation` and `test:openrouter` stay green and unchanged.

## T02: native harness

Native loopback OpenRouter fixture and the typed V4 model.

- Exact JSON wire for schema-only tools. `toolChoice:'none'` and no `tools` key in final-only steps.
- A replayed history containing an `error-json` tool result is serialized as the native tool message pairing (the record §6 NOT RUN item).
- Structured terminal valid and invalid, using `Output.object` with a Zod schema.
- Local POST count = 1 per logical step.
- No SDK retry, repair or download.
- The fetch sentinel stays untouched.
- **LLM acceptance conditions (3), (4), (7) and (8):**
  - `invokeNative` maps usage only from present, finite SDK usage; missing usage and thrown errors yield an absent quantity, asserted end to end;
  - native `messages` plus `instructions` wire in complete mode;
  - `unknown` and `error` finish reasons;
  - a native `ack-unknown` case: one POST, `unknown`, sticky, no second POST;
  - the usage→quantity mapping is one exported test helper that AGF-05 `fixtures.ts` and AGF-06 `activities.ts` must reuse;
  - abort mid-request and deadline expiry over the real adapter, each with one POST and a classified outcome.

## T03: docs

Realization text covers only what exists. No public export claim, no C01 claim.
