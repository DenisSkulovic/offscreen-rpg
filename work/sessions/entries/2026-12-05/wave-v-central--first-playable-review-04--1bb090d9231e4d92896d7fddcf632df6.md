# Wave V | First-playable narrow re-review 04 and corrections

**Review:** fresh reviewer at `a2539ce85`: N7 CLOSED. **F1 High**: the invariant enforced only the assembled cap, so control-character notes could pass and dead-slot the next turn. Also F2 (tokens), F3 (passage packing), F4 (incomplete TurnLimits). Dispositions: [review record](../../../designs/committee/domain-wave-v/first-playable-review-01.md#re-review-04-narrow-at-a2539ce85).

**Corrections (structural, not more arithmetic):** `checkWriterContext` runs the real `assembleModelContext` with all W1 caps, plus a tokenizer-free token bound (content bytes ≤ 150,000). It is checked at `startStory` before any insert and in `validateProposal`. Notes and profile may contain no control characters except `\n`/`\t`. A code test covers maximum instructions. Passage packing uses the same check. Every TurnLimits field is named.

**Evidence:** design and source inspection; NOT RUN. **Next:** narrow re-check of F1/F2, then the owner briefing.
