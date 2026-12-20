# Review 04, confirmation by impact

Recorded unchanged in substance by the integrator from the review 04 reviewer's report.

**Binding.** Candidate `79ac208b6` (prior `0574388e9`), design reviewer, 2026-12-20. The reviewer checked the changed paragraphs and `model-call/settle.ts`. Nothing was run.

**Verdict: APPROVED.**

- **R4-M1 closed.** `recordNotInvoked` gains `storyId` from `settle`'s `input.storyId`, and it is the only caller in `story-play/src`. No transaction boundary or lock order changes.
- **R4-M2 closed.** The chain chunk → search text → stored text is closed within one collection. The baseline DDL must give the target `collection_search_text (collection_id, text_id)` a unique key.
- **R4-L1 closed.**
- **No new findings.** One note for the baseline: the tests must also cover a workspace revision naming another story's step or attempt.

PostgreSQL behavior (`MATCH SIMPLE`, cascade, unique targets) stays unverified until the negative tests run.
