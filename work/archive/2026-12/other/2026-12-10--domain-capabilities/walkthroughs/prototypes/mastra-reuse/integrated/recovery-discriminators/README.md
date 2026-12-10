# Recovery discriminators: unresolved (stopped by the owner, 2026-12-05)

**Status:** **Unresolved.**

- **Why it stopped:** the owner moved the priority to workspace and document reuse.
- **What is still valid:** the receipted 45/45 specimen code in `../` was restored unchanged. Its receipt stands.
- **What this folder holds:**
  - The two discriminator suites.
  - The test hooks and the correction attempt, as `attempt.patch`, against the receipted files.
  - The partial log from the stale-worker baseline.
- **How to re-run:** apply the patch in a copy of `integrated/`, with the suites placed under `test/`.
- **What is not authorized:** adoption of anything here.

## Baseline: receipted recovery code, test hooks only [observed]

| Case | B | A-tool | A-native |
| --- | --- | --- | --- |
| **V1** Changed Workbench bytes between a kill (after the edit decision was recorded) and restart | **FAIL** | **FAIL** | **FAIL** |
| **V2** Changed request at the same ordinal (instructions drift) | **FAIL** | **FAIL** | **FAIL** |
| **V3** Provider reuses a `toolCallId` for a different write | **FAIL** | pass* | pass* |
| **S1** Frozen worker (SIGSTOP), replacement finishes, frozen worker resumed | pass† | pass† | NOT RUN |
| **S2** Frozen worker resumed while the replacement is mid-run | inconclusive‡ | inconclusive‡ | NOT RUN |

**What the failures showed:**

- **V1:** the recorded "replace trusts→distrusts" decision was replayed and applied to text the model never saw. The result was then published.
- **V2:** responses recorded for a different request were reused, and the mission published.
- **V3 (B):** the second write received the first write's recorded result. The target file was never written, and publication was refused only because the selected path was missing.

**Notes on the marked results:**

- \* **V3, Mastra:** the write was still wrongly replayed. Mastra's message list merges tool calls that share an id, so the second call vanished from the transcript. The scripted model re-issued it until the step cap, which cost 4 extra charges.
  - **Specimen host defect:** the non-JSON final text crashed the host, because its `JSON.parse` sat outside its error handling.
  - The assertion missed this case. Treat it as a failure.
- † **S1:** passed by coincidence. The resumed stale worker replayed the replacement's journal end to end and called the idempotent publish. It then reported `published` as if the work were its own. There were no stale charges because everything was already recorded. Temporal sent no cancellation to the stale attempt before it finished.
- ‡ **S2:** the test timed out waiting for the replacement's `slow-start` marker. This is a test-harness defect, not evidence. The interleaved case, a stale worker sending while a replacement runs, is **unproven**.

## Correction attempt [observed, incomplete]

The patch adds three mechanisms:

- A request fingerprint (sha256 of prompt, tools, toolChoice and responseFormat) stored with each observation. A mismatch holds the mission.
- A tool-intent hash stored with each effect.
- An ownership epoch (fencing token), checked inside every protected transaction: permit, observation, effect, Workbench write, status and publish.

**Results on the corrected code:**

- **Divergence suite:** V1 and V2 now **hold with no further charge** on all three variants. A-tool and A-native V3 pass. **B V3 still fails:** its wrong-reuse detection fired, and the cause was not investigated.
- **Regression:** the naive fingerprint **breaks legitimate replay.**
  - **Mastra:** R1/R2 hold at send 1, because its request is not byte-stable across processes. The cause is suspected to be per-message `createdAt` or ids, and is not confirmed.
  - **B:** "R1 after writes" and R2 diverge at send 2. The cause is not investigated.
  - **Result:** 9 of 42 fail; the earlier 45/45 receipt is unaffected because that code was restored.
- **Stale-worker suite:** not run on the corrected code.

## What this establishes for the architecture decision

**Both hazards are real** for a whole-mission replay design under either framework. These are application-owned safeguards whatever the framework:

- Replay may reuse a decision only for an identical request.
- A superseded executor must be fenced.

**The fingerprint is harder than it looks.** It needs a framework-specific normalization of the request, which was not built here. Without it, the design either holds spuriously (fail-closed, safe but useless) or silently diverges (unsafe). This cost belongs in any comparison with the per-step Activity design, which records observations at a different granularity.

**Not established:**

- The cost of correct normalization.
- Whether the epoch fence closes S2.
- The irreducible window between the last fence check and a provider send. The provider cannot check a fencing token.
