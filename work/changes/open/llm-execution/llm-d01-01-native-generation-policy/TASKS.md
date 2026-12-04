# LLM-D01-01 | Serial tasks (PROPOSED-DRAFT)

No dispatch before owner ratification, portfolio readiness and commission. One executor, linked worktree, writes only under `packages/ai/models/`. Read only [SOURCE-MAP](SOURCE-MAP.md), E1 §§1, 5–8, 11 and pass 04 §§2–4. No credentials, provider calls, network beyond the loopback namespace, dependency or lockfile change. Stop on installed-type mismatch; never cast around native types.

| Task | Writes only | Proof |
| --- | --- | --- |
| T01 owner loop | new `src/execution/execute-generation.ts`, new `test/unit/execute-generation.test.mjs` | `pnpm --filter @offscreen/models build && pnpm --filter @offscreen/models test` |
| T02 guard + admission | new `src/execution/stream-guard.ts`, new `test/unit/stream-guard.test.mjs` | same |
| T03 native harness | new `test/integration/generation-policy.test.ts`, `package.json` (script only), `tsconfig.openrouter-test.json` | `pnpm --filter @offscreen/models typecheck:openrouter`; `pnpm --filter @offscreen/models test:openrouter` (existing 15 unchanged); `pnpm --filter @offscreen/models test:generation` |
| T04 docs + gate | `README.md`, `CONTRACT.md` | parent: scope diff, `git diff --check`, cold `build` + all three test commands, `pnpm --filter @offscreen/models typecheck` |

**T01.** Table-driven, fake clock: deadline covers wait/admission/validation/close; caps independent and monotonic; retry hint beyond remaining time refuses; abort; stale success; invalid-charged then permitted regeneration; denied next reservation; pre-reserve no-send vs post-commit unresolved; settled-held; unknown authorization/settlement/close ACK; duplicate B at each boundary makes zero reserve/authorize/send/close/release/abort-A/preview calls while A completes with one owner closure; owner cancellation vs observer abort; no regeneration after `previewAttempted`.

**T02.** Exact R/W arithmetic for the max legal profile; one-over event/byte/code unit refused before SDK processing; third admission refused; synchronous check-and-charge; pending/quarantined slots charged in full; single release; overflow and unsafe combinations refused.

**T03.** Carry every row of pass 04 §4 and E1 §11 *Native SDK*, *Provider-independent policy*, *Native adapter wire*, *Outcome mapping* and *Streaming lifecycle*. Instrument zero forbidden getters/`onEnd`/`onFinish`/`consumeStream`. Count local POSTs separately from `doStream`/`doGenerate` invocations. Use independent barriers for setup/read/cancel/body/sink settlement. Sample `process.memoryUsage()` warm-idle and high-water over repeated waves; do not force GC. Report actual R/W against the 128/256 MiB and 48 M/96 M budgets, 10 s task, 1 s stall and 2 s cleanup bounds.

**T04.** Realization text only for what exists. No public export claim, no C01 claim.
