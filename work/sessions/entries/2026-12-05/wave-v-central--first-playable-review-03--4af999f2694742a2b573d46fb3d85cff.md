# Wave V | First-playable narrow re-review 03 and corrections

**Review:** fresh reviewer at `5df2d58a8`: N1 and N2 CLOSED. N3 open: Agents escapes the packet three times, so worst case ≈ 423 KiB; plus N3b High (legal input refused after the slot is consumed), N6 (tokens) and N7 (Usage cannot import Story Play). Dispositions: [review record](../../../designs/committee/domain-wave-v/first-playable-review-01.md#re-review-03-narrow-at-5df2d58a8).

**Corrections:** sizes are measured with Agents' own function instead of hand arithmetic. A mandatory-context invariant (≤ 448 KiB) is checked at `startStory` before any insert and in `validateProposal`. Caps are 256 KiB raw and 512 KiB assembled; all `TurnLimits` are named. A token preflight runs where a local tokenizer exists; otherwise `context_too_large` is a defined, blocked, no-spend outcome. The liveness check is an injected Usage port.

**Evidence:** design and source inspection; NOT RUN. **Next:** narrow N3 re-check, then the owner briefing.
