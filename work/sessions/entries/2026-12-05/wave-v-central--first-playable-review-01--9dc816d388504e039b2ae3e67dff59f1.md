# Wave V | First-playable independent review 01 and corrections

**Review:** a fresh independent design-challenger agent reviewed the five first-playable documents at `868d0bae6`. Verdict: **NOT DEFENDED**. **H1**: lost-Activity recovery had no driver and no fence, so a slow attempt could be declared failed, retried, and both spend or the superseded one publish. Also M1–M8 and L1–L5. Full table and dispositions: [review record](../../../designs/committee/domain-wave-v/first-playable-review-01.md).

**Corrections (central owner):**
- **CAM E1 revision 2:** explicit attempt state machine. Every effect is fenced on `running` plus its own Run inside the same transaction (T0/T2 via `checkAttemptLive` in finance-first transactions), and recovery fences `running → unknown` before reading Usage. Drivers are the Workflow catch path and a reconcile scan. Operation status is only pending/published; `sealed → failed(publish_rejected)`; failure codes split retryable from blocked; Try again consent is bound to a maximum and price revision; failure payloads carry codes only.
- **M8 accepted in part:** the managed collection and configuration revisions leave the first playable. Passage and notes are Text Versioning refs on publication rows; a collection can backfill the same revisions later. `story_members` kept (owner direction on explicit participation).
- **FND revision 2:** context mapping onto one `userInput`; Agents changes marked required (trusted ceiling, `finalOutputTokens` 32k, no wrap-up for single-step); notes bounded by serialized bytes.
- **C11 scoped** to public built-ins in E1; its extension to user profiles is a proposed AUTHZ-D01 amendment for owner ratification.
- Convergence C6, §4 and §5, the ownership map, LIB/STO/AUTHZ documents and the catalog updated to match. Critical path is now CAM + FND + STO built-ins.

**Evidence:** design and source inspection only; tests NOT RUN. **Next:** focused re-review of H1/M1/M2/M3/M8 corrections, then the owner's visual briefing.
