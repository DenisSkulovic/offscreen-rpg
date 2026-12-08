---
name: diff-review
description: Independently inspect an Offscreen RPG code or documentation diff for contract violations, regressions and missed acceptance; report actionable findings without implementing them.
---

# Independent bounded diff review

Read the task's acceptance and the **affected** product/technical contract before reading the diff. Do not relitigate the approved product vision unless the implementation exposes a real contradiction.

Review the actual changed lines plus enough surrounding code to trace ownership. For a consequential security, API/network, test-evidence or operational change, select **one matching professional manual** from [engineering knowledge](../../knowledge/README.md) to challenge the author's assumptions. This is a targeted expertise read, not a requirement to load the entire library. Prioritize:

1. **Authority and safety:** model proposal vs committed game state, data/permission boundaries, billing, secret handling, document publication.
2. **Lifecycle correctness:** races, duplicate work, state revision fences, failed/partial provider work, retries, time and transactional atomicity.
3. **Contract fidelity:** missing acceptance, implicit behavior changes, silent relaxations of intended constraints, doc/code drift.
4. **Maintainability:** run the [tired-engineer test](../../rules/code-quality.md#the-tired-engineer-test-owner-direction-2026-12-08); misplaced responsibility, unclear names, unnecessary shared abstractions, hidden side effects, bad interfaces or accidental coupling.
5. **Evidence:** test actually exercises relevant path; fixtures do not impersonate live behavior; UI flows need human/visual acceptance where necessary.

Then answer the built-result column of [what every review checks](../../rules/review-policy.md#what-every-review-checks-owner-direction-2026-12-08), including the measured footprint, legacy found along the way, test noise, documentation and archiving.

For each important finding: `Severity | file:symbol/line | concrete scenario | why it violates contract | smallest repair or discriminating test`. If no high-confidence issues emerge, say what you inspected and what remains untested; don't fabricate findings to seem thorough.

**Reviewer defaults:** read-only, no generic formatting or personal-taste critique, no new feature suggestions, no re-running expensive full suites. A reviewer is not an automatic implementation agent. Parallel reviewers are worthwhile only for independent high-risk domains; each receives a different specific lens, not the entire repo.
