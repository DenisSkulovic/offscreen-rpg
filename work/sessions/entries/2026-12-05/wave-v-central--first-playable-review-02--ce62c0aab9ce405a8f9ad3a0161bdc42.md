# Wave V | First-playable focused re-review 02 and corrections

**Review:** fresh independent reviewer at `9649b9d23`. Closed M1, M4–M8; H1/M2/M3 partially closed. Verdict **NOT DEFENDED** on two local High findings: **N1** unlocked liveness check let the fence race T0/T2 commit; **N2** a `sealed` attempt whose worker died had no driver. Plus N3 (double-encoded context ≈ 300 KiB > 256 KiB) and Lows. Dispositions: [review record](../../../designs/committee/domain-wave-v/first-playable-review-01.md#re-review-02-focused-at-9649b9d23).

**Corrections:** `checkAttemptLive` reads the attempt `FOR SHARE` (fence waits for T0/T2 commit; fence never touches Usage); reconcile/`resolveAttempt` publish stale `sealed` attempts idempotently, so every non-terminal state has a driver; budget restated after both encodings (notes ≤ 16 KiB UTF-8, ceiling 320 KiB, worst case 296 KiB, all Agents caps named); single `TURN_ACTIVITY_TIMEOUT`; new proof cases.

**Evidence:** design inspection only; NOT RUN. **Next:** narrow re-check of N1–N3, then the owner briefing.
