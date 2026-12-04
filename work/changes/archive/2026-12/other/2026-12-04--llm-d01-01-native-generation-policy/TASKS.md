# LLM-D01-01 | Serial tasks (PROPOSED-DRAFT)

No dispatch before owner ratification, portfolio readiness and commission. One executor, linked worktree, writes only under `packages/ai/models/`. Read only [SOURCE-MAP](SOURCE-MAP.md), E1 §§1, 5–8, 11 and pass 04 §§2–4. No credentials, provider calls, network beyond the loopback namespace, dependency or lockfile change. Stop on installed-type mismatch; never cast around native types.

| Task | Writes only | Proof |
| --- | --- | --- |
| T01 owner loop | new `src/execution/execute-generation.ts`, new `test/unit/execute-generation.test.mjs` | `pnpm --filter @offscreen/models build && pnpm --filter @offscreen/models test` |
| T02 stream guard | new `src/execution/stream-guard.ts`, new `test/unit/stream-guard.test.mjs` | same |
| T03 native harness | new `test/integration/generation-policy.test.ts`, `package.json` (script only), `tsconfig.openrouter-test.json` | `pnpm --filter @offscreen/models typecheck:openrouter`; `pnpm --filter @offscreen/models test:openrouter` (existing 15 unchanged); `pnpm --filter @offscreen/models test:generation` |
| T04 docs + gate | `README.md`, `CONTRACT.md` | parent: scope diff, `git diff --check`, cold `build` + all three test commands, `pnpm --filter @offscreen/models typecheck` |

**T01.** Table-driven, fake clock: deadline covers wait/admission/validation/close; caps independent and monotonic; retry hint beyond remaining time refuses; abort; stale success; invalid-charged then permitted regeneration; denied next reservation; pre-reserve no-send vs post-commit unresolved; settled-held; unknown authorization/settlement/close ACK; duplicate B at each boundary makes zero reserve/authorize/send/close/release/abort-A/preview calls while A completes with one owner closure; owner cancellation vs observer abort; no regeneration after `previewAttempted`.

**T02.** Selected profile caps (N, T, M, B) accepted at the limit and one-over event/byte/code unit/metadata refused before SDK processing with sticky stop and one tracked source cancel; `doStream` second invocation denied; unsupported part kinds (including reasoning) refused; one-over reasoning case; invalid/unsafe cap combinations refused with zero SDK calls. No admission slots, charge arithmetic or memory accounting.

**T03.** Carry E1 §11 (pass 04 §4 rows apply except its admission, slot, quarantine, R/W and memory rows, superseded by LLM-PF-H01) and every row of E1 §11 *Native SDK*, *Provider-independent policy*, *Native adapter wire*, *Outcome mapping* and *Streaming lifecycle*. Instrument zero forbidden getters/`onEnd`/`onFinish`/`consumeStream`. Count local POSTs separately from `doStream`/`doGenerate` invocations. Use independent barriers for setup/read/cancel/body/sink settlement. Streaming uses `experimental_streamTextLowMemory`: assert one reader/no tee and `AI_StreamAlreadyConsumedError` on a second projection, cancel reaching reader and body, no handoff after sticky stop, an 8k-code-unit token-sized-event stream within caps, and unconfirmed cleanup refusing the next attempt. Process memory may be sampled for information only (non-gating). Report 10 s total, 1 s stall and 2 s cleanup bounds.

**T04.** Realization text only for what exists. No public export claim, no C01 claim.
