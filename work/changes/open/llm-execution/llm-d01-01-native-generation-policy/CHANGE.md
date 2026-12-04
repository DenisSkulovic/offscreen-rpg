# LLM-D01-01 | Offline native generation policy (complete + streaming)

**State: PROPOSED-DRAFT, ratification-gated.** Defended candidate `e2c486663b9851994646084d1a98e1754b3747f6`, E1 blob `80b4267fe78085ca30c9bef4fcf20d67068ffe4f`; [pass 04](../../../../designs/open/llm-execution/committee/pass-04.md) DEFENDED (H03 resolved at design level, zero selected-offline Critical/High). Not owner-ratified. Planning observation `main` `817b2a93bd3874fa14cd1d7d193ce39a49be027e`. No commission, branch or dispatch.

**One outcome.** A private provider-neutral logical generation policy in `@offscreen/models` (no new export, no runtime `ai` import). Native `generateText`/`streamText` compositions in the existing isolated test harness exercise it for all four modes (complete/stream × text/structured) against the real OpenRouter adapter over loopback and an independent typed `LanguageModelV4`. The same harness exercises the pre-SDK stream guard and aggregate R/W admission. No funded export, production fake permit, Usage DB, Worker, Temporal or app edge.

**Scale.** 4 serial tasks, 1 inexpensive executor, 9 paths (5 new, 4 existing), all under `packages/ai/models/`. No dependency or lockfile change: `ai@7.0.183`, `@openrouter/ai-sdk-provider@3.1.0` stay dev-only, `@ai-sdk/provider` 4.0.39 (runtime, catalog) supplies V4 middleware/stream-part *types* only.

[Source map](SOURCE-MAP.md), [tasks](TASKS.md), [proof](PROOF.md). Preserved: LLM-IR-H01 closure, LLM-IR-H02 (C01-only), M01–M05/L01, AI C01/H01/H02, AI M01–M07/L01, PR-03/05/07/12. If installed-source mapping, the resource envelope or positive cleanup proof fails, streaming is held and complete generation may proceed alone. Limits are never raised to make a proof pass.
