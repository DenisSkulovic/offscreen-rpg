# SPR-E1 | plan review 02 (SPR-03, SPR-04)

**Reviewer:** independent plan reviewer (read-only agent), 2026-12-18, focused on the review 01 dispositions. **Candidate:** `943f81cb8` on `implementation/story-play-renewal`. Static reading only.

**Result:** F1 to F4 and F6 to F10 closed against the source (`financeTransaction`'s advisory lock before its body; `createStoryInTransaction` in a caller's transaction; DC-34; `closeOperation` with a null execution; `clearance` clear after a close in the same transaction). F5 open through N1.

| ID  | Severity | Finding                                                                                                                                                                                                                         |
| --- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1  | High     | Stories throws the same `not-available` for an unavailable profile and an unavailable reference (`create-story.ts`), so SPR-03 T03 cannot map them; thrown and returned creation results are not distinguished in the algorithm |
| N2  | Medium   | every start, choice, retry, publication, close and recovery transition serializes on Usage's one advisory lock (1 s wait), including the prepared start, which needs no Usage; unmeasured ceiling                               |
| N3  | Medium   | `financeTransaction` reads any `code` on a thrown error as a database failure, so a refusal exception with a `code` becomes `transaction_failed`                                                                                |
| N4  | Medium   | `publishStep` does not map `closeOperation`'s `conflict`, `execution_mismatch` and `operation_missing`                                                                                                                          |
| N5  | Medium   | inspection's audit has no table in the data model, and SPR-04 may not add migrations                                                                                                                                            |

**Verdicts:** SPR-03 T01 and T02 Ready (T01 first, with N5's table); T03 after N1, N3, N4. SPR-04 conditionally Ready after SPR-03 joins and N4, N5 are corrected; T02 first, T01 in parallel.

**Not reviewed:** Usage `attempts.ts`, `settlement.ts`; Models `step-invoker.ts`; the generation-step design against SPR-04 T02; Agents tool binding; recovery and Temporal; SPR-05; the registry, Knip and the structure gate; whether Stories ever calls Usage; the spec tests; performance requirements.

Dispositions: [epic plan](../implementation/EPIC.md#re-review-02-disposition).
