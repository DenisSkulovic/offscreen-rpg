# Story Play | generation-step simplification design draft

2026-12-09. ChatGPT selected the direction for simplifying the generation step, pending owner ratification. The draft [SPG-D01](../../../open/story-play-generation-step/PROPOSAL.md) records the planner decisions, the source map, the proposed responsibility map, retirement candidates, the proof that must survive, and seven open interface decisions (I1–I7). It is on branch `design/story-play-generation-step` and is not joined. No source change; TEMPORAL-OPS-01 is treated as active and left untouched.

The same day, the [SP-CLEANUP-01 record](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-09--sp-cleanup-01-writer-bounds-anchors/ISSUE.md) landed on `main` as `6c8b89fb0`. It states that the cleanup's join pushed past a failed test invocation.

Updated in place the same day: ChatGPT's I1–I7 resolutions replace the open questions; the proof table became a property-to-owner allocation with two new regression witnesses and the migration of Models' agent-turn and durable specimens; the baseline is now `c359f5b92`. Owner ratification and the TEMPORAL-OPS-01 overlap remain pending.

Final planner corrections applied in place: complete I1–I4 and I7 decisions, Models owns the 10 s bounded invocation and identity reconciliation, five separate regression cases, an alternatives comparison, and DUR §7.1–7.2 pointed at its E2 candidate. Ratification and the TEMPORAL-OPS-01 overlap remain pending.

Committee pass 01 (REVISE AND RE-DEFEND on `43fb5d2a0`) was persisted by the owner at `52c15890b`. SPG-H01–H05 and L01 were closed in place on baseline `cb095cf35`, after reconciling USG-SIMP-01 Usage anchors. A narrow Usage read, `stepResultClearance`, is recorded as needing the Usage owner's consent. Ratification and the TEMPORAL-OPS-01 sequence remain pending.

Committee pass 02 (REVISE AND RE-DEFEND on `5d67d77bc`, new SPG-H06) persisted unchanged. H06 is closed in place with two-transaction recovery: content retrieval outside finance, then metadata-only, finance-first validation as the delivery point. Baseline `d33284482`, with USG-SIMP-02 reconciled.

Committee pass 03 (DEFENDED on `8b7208fd`) persisted unchanged; all seven findings closed at design level. See [pass 03 record](story-play--generation-step-pass-03-defended--a7c3e91f4b2d4c8e9f0a1b2c3d4e5f60.md).
