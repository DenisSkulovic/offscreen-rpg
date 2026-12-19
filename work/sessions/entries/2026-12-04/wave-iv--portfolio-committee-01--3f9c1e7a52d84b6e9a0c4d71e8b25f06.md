# Wave IV | Independent portfolio committee, review 01

**Standing:** independent committee verdict, 2026-12-04, candidate `94dd32a2a883dfda0a91f658d1cda76fb66f47c6` at `main` `e53f39a9390bcfc8f102a000ad54cff2706a541f`. Not owner ratification or commission.

**Owner input:** one independent architecture defense of the five converged Wave IV Designs. The owner wants neither unnecessary custom machinery nor artificially restricted implementations that need replacement for ordinary future capabilities. Conclude the design phase with one coherent verdict rather than five review cycles.

Delivered [portfolio review 01](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/reviews/portfolio-review-01.md).

**Verdict:**

- E1-A and the portfolio architecture are DEFENDED: explicit single-step loop through the Models lane, host-neutral turn core, option-4 Temporal orchestration, five-class tool outcomes, structured terminal output, manifest/bindings composition and bytes-based skills.
- TOOL, CTX, SKL and CAP are DEFENDED.
- AGT is DEFENDED except its durable owner clause and the E1-B gates.

**New Highs (E1-B scope only):**

- **WIV-H01.** The durable owner is bound to `firstExecutionRunId`. That field is absent from installed Activity `Info`, which has only `{workflowId, runId}`, and Temporal shares it across reset and continue-as-new runs. This contradicts USG's "no automatic replacement-run permission". Fix: exact-Run binding, and no continue-as-new in E1-B.
- **WIV-H02.** D3/D5/D7 need fixture authority outside Worker processes, controlled crash points and assertions on captured history.

**Evidence gates:** LLM-D01-01 landing; a host Temporal CLI binary (DEV-D01-07 pins an image, which cannot run inside `unshare --net`); the dev importer.

**Deferred findings:** Mediums WIV-M01–M08 and Lows WIV-L01–L05, with owners. Notably, `ai@7.0.183` ships native `toolSearch`/`deferLoading`, `toolApproval` and `experimental_toolCallers`, which the discovery, approval and code-mode backlogs should start from.

**Evidence and limits:** installed Temporal 1.24.0, plugin 2.0.0 and `ai@7.0.183` declarations and source were read. No build, bundle, test, server, install or provider call was run.

**Next:**

1. The owner chooses option A (recommended: ratify excluding E1-B), B or C.
2. The custodian corrects WIV-H01/H02 in record §2.4/§5, the AGT amendment and `durable-agent-execution`.
3. A focused re-defense covers only those clauses.
4. E1-A planning follows ratification.
