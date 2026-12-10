# LLM-D01 E1 | Independent portfolio formal defense, pass 05

**Verdict, by scope:**

- **DEFENDED:** complete generation (text/object/array/choice), the shared logical owner loop (deadline, attempt/physical caps, validation, regeneration, sticky stop, owner vs observer) and the isolated native harness.
- **REVISE AND RE-DEFEND (focused):** the §6 streaming resource admission, under one new High, **LLM-PF-H01**.

Streaming direction, the single-projection discipline and the preview cutoff are defended. Zero Critical findings. C01/H01/H02 and LLM-IR-H02 remain held. Owner ratification is separate. Part of the [Wave III portfolio review 01](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/reviews/foundation-wave-iii/portfolio-review-01.md), which owns the full evidence list.

## Identity

- **Repository and branch:** `DenisSkulovic/offscreen-rpg`, branch `main`.
- **Integration baseline:** `b0b8c098713125778bc1779a51ef9df433914aed`, equal to `origin/main`.
- **Exact candidate:** `e2c486663b9851994646084d1a98e1754b3747f6`. The E1-DRAFT blob `80b4267fe78085ca30c9bef4fcf20d67068ffe4f` is identical at the candidate and at the baseline.
- **Reviewer:** an independent committee (Claude Code, Opus 5.5) that authored none of passes 01–04, the candidate or the packet.
- **Date:** 2026-12-04, Europe/Vilnius.
- **Prior verdicts:** passes 01–04 are preserved unchanged. Their evidence is reused and not rebound.
- **Why this pass is a full necessity review.** Pass 04 was focused and explicitly performed "no general architecture reassessment". The §6 aggregate envelope entered after pass 03, so no reviewer had yet applied the 2026-12-03 [professional necessity](../../../../../../.agents/rules/review-policy.md#what-every-review-checks) test to it.

## Professional baseline

The mainstream solution, established independently from the installed `ai@7.0.183` and not from the dossier:

- **Complete generation:** `generateText` with a native `Output` specification, `maxOutputTokens`, `abortSignal` or `timeout`, `maxRetries: 0` under caller policy, then domain validation.
- **Streaming:** `streamText`, or the pinned public `experimental_streamTextLowMemory`, which has one consumer and no replay. Use native `timeout.{totalMs,firstChunkMs,chunkMs}`, consume one projection and abort on cancel.

The selected owner loop adds only what the SDK cannot supply:

- a non-resetting task deadline;
- logical versus physical attempt caps;
- no retry after an ambiguous effect or after a preview;
- a validation-then-financial-close order.

That loop is a justified exception, and passes 03/04 reasoning is confirmed. No package, facade, SDK copy or agent runtime is introduced.

## Finding LLM-PF-H01 (HIGH, streaming resource admission only)

The full evidence, arithmetic, required correction and closure are in [portfolio review 01 §5](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/reviews/foundation-wave-iii/portfolio-review-01.md#5-findings). In summary:

- **(1) The native mechanism already exists.** The installed SDK exports `experimental_streamTextLowMemory`. In `dist/index.js` 7064–7096 it uses a single reader with `highWaterMark: 0`, no tee, and a `cancel` that reaches the reader. Its `StreamTextSingleConsumerResult` type (d.ts 3533) exposes one projection and no getters. This removes the replay-branch retention premise that §6 accounts for.
- **(2) The charge cannot admit realistic streams.** The §6 charge `R` grows with N·T. A 1,024-code-unit answer streamed as about 256 token deltas charges 549.6 MiB, against a 128 MiB cap. 4,096/1,024 charges 8.3 GiB. Real chat or narrative streams can never be admitted, so the mechanism must be replaced rather than tuned.
- **(3) The acceptance gate does not discriminate.** Process-memory high-water depends on GC and on the environment.

**Correction:** use the native single-consumer API, simple pre-enqueue caps in the existing `wrapStream` middleware, native `maxOutputTokens` and `timeout`, and a bounded sink wait. Remove the R/W/P/V/S/W formulas, the host slot charge and quarantine accounting, and the memory gate. Use behavioural proof instead.

**Closure:** a focused re-review of the amended §6 streaming paragraphs and the LLM-D01-01 T02/T03/PROOF streaming rows only.

## Defended claims (affirmative reasons)

| Claim                                                 | Reason                                                                                                                                                                             |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generality across ordinary workloads                  | Native prompt/messages and Output types; the consumer supplies the schema and validator; no Storyteller vocabulary.                                                                |
| Logical ≠ physical ≠ POST counts                      | Distinct counters that never reset; Usage alone owns `usage_attempt`; the fixture counts POSTs.                                                                                    |
| No retry after an uncertain effect or after a preview | Matches the canonical spending boundary and USG E1. Availability is traded for financial and UX coherence, and the trade is explicit.                                              |
| Provider neutrality                                   | The real OpenRouter adapter and an independent typed V4 model run through the same policy.                                                                                         |
| Future change                                         | Tool steps, a new provider, modalities, durable Activities and evolving grants attach at existing seams (portfolio §2.3). The streaming envelope is the only costly lock-in found. |

## Dispositions carried

- **LLM-IR-H01:** resolved.
- **LLM-IR-H02:** HIGH at C01 only.
- **LLM-IR-H03:** design intent stands (single owned projection, cleanup before release, no late acceptance). The accounting realization is superseded by the LLM-PF-H01 correction.
- **M01–M05/L01:** unchanged.
- **New LLM-PF-M01 (Medium):** reconcile the owner-loop financial outcome union with USG's exported types at C01. Owner: LLM + USG.
- **AI C01/H01/H02 and PR-03/05/07/12:** held as recorded.

## Ratification boundary

The owner may ratify the defended scope now. Option A ratifies the full E1 with streaming amended. Option B ratifies complete generation only. Both options are described in portfolio review 01 §7.

Ratifying unchanged §6 would accept an open High, and the committee does not recommend it. No construction, canonical promotion, provider call or commission follows from this verdict.
