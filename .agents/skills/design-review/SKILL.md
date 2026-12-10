---
name: design-review
description: Independently challenge a proposed feature or technical design against its requirements, professional engineering knowledge, current source evidence and failure cases before it is planned or built. Informal critique is read-only; a formal design review delivers a verdict bound to the exact candidate revision.
---

# Design review

**Use when** a design is architecturally significant, the first proposal came from a single model or author, or a clean-looking plan makes a consequential trade-off. This reviews a design, not an implementation diff ([diff-review](../diff-review/SKILL.md) does that).

**Formal or informal.** Rigor level 3 needs a formal [independent design review](../../rules/design.md#independent-design-review). It names the exact candidate, classifies findings by severity, runs in an independent context and delivers a verdict bound to the candidate SHA. The reviewer does not redesign. The reviewer records the verdict when it has write access; otherwise the integrator records the delivered verdict. An informal critique, such as a read-only native agent, cannot replace a required formal review. Levels 1 and 2 get a proportionate review. Either way, answer the design column of [what every review checks](../../rules/review-policy.md#what-every-review-checks).

1. **Anchor the requirements.**
   - Read the affected [requirement sets](../../rules/documentation.md#requirement-sets) and the target requirements the design claims to serve, before its mechanisms.
   - Review the design proposal and its prototypes first. An issue record or plan is not needed yet.
   - Judge the selected [increment](../../rules/design.md#incremental-delivery) on its own merits, and do not demand an imagined final system.
   - Separate decided outcomes, proposals, assumptions and implementation evidence. Check that current code was not adopted as the standard by accident.
2. **Bring professional knowledge.**
   - Load the relevant [engineering guide](../../knowledge/README.md), especially [architecture alternatives](../../knowledge/architecture-decision-space.md) when boundaries are disputed.
   - Use first-party documentation when a framework behavior is consequential.
   - No external reference overrides the approved product.
3. **Construct real alternatives.** Consider at least:
   - keeping the current boundary with one repair;
   - a focused improvement;
   - a changed ownership or design, where credible.

   For each, state the assumptions it needs, how it fails and what evidence would favor it. Give one counterexample that would weaken your preferred option.

4. **Test it against future change.**
   - Derive your own credible changed-requirement scenarios. Trace responsibilities, public contracts, data, dependencies, verification and migration cost under [design for change](../../rules/design.md#design-for-change).
   - Ask whether a cheaper seam would protect a likely change, or whether direct code is easier to extend.
   - Separate avoidable coupling today from functionality that is safely deferred.
5. **Attack the failure paths.** As scope requires, check:
   - concurrency, stale writes, retries, absence and pause;
   - security;
   - empty and error states;
   - model output treated as authoritative data;
   - the token and maintenance cost of another abstraction.

   Bring in `player-experience-design` or `frontend-engineering` for UI, and `transactional-correctness-review` for SQL and Temporal.

6. **Converge (informal critique).** Return in this shape:

   `Decision | Why it beats the strongest alternative | Broken assumptions or counterevidence | Specification edits | First implementable subtask | Evidence still missing`

   Say "stop and research" when an essential requirement is unresolved.

**Do not:**

- produce ornamental documents or one document per finding;
- alter code;
- claim external approval;
- paraphrase the proposal back. Add independent judgment.
