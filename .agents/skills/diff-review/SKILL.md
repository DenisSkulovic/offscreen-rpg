---
name: diff-review
description: 'Use when a built code or documentation diff needs an independent review before merge: contract violations, regressions, missed acceptance and unneeded machinery. Reports findings and a verdict; does not implement them.'
---

# Independent bounded diff review

Read the need in the issue first and write down your own simplest answer to it ([Necessity](../../rules/review-policy.md#what-every-review-checks)). Then read the issue's acceptance criteria and the **affected** product and technical requirements before the diff. Do not relitigate the approved product vision unless the implementation exposes a real contradiction.

Read the **resulting mechanism**, not only the changed lines: the unchanged code needed to understand it, its callers and its tests. Do not rely on the author's summary. For a consequential security, API, test-evidence or operational change, read **one matching professional manual** from [engineering knowledge](../../knowledge/README.md) to challenge the author's assumptions.

Check in this order:

1. **Necessity**, under the [construction rule](../../rules/construction.md): compare the result with the simplest answer you wrote. Should each mechanism, and each statement the change adds, exist at all? Look for generality, modes, layers, exports, duplicated state and repeated checks within one boundary that the outcome does not need, and for old paths left beside the replacement. Prefer removing a mechanism over adding a guard.
2. **Authority and safety:** model proposal versus committed story state, data and permission boundaries, billing, secrets, publication.
3. **Lifecycle correctness:** races, duplicate work, revision fences, partial provider work, retries, time and transactional atomicity.
4. **Contract fidelity:** missing acceptance, implicit behavior changes, silent relaxation of intended constraints, doc and code drift.
5. **Readability:** the [tired-engineer test](../../rules/code-quality.md#the-tired-engineer-test) for the code, the [scroll test](../../rules/code-quality.md#the-scroll-test) for the diff, and the [pull request rule](../../rules/pull-requests.md) for its kind, size and description.
6. **Gate and evidence:** did the [structure gate](../../project/PROJECT.md#commands) pass, and does its magnitude report show changed files getting worse? Were quality controls touched? Do tests exercise the relevant path, and did test code grow more than the behavior needs?

Then answer the built-result column of [what every review checks](../../rules/review-policy.md#what-every-review-checks). Judge the structure behind each diagnostic instead of repeating lint output; a Knip finding is a lead, not proof of dead code. Necessary sophistication is not overengineering.

**Severity follows [the review policy](../../rules/review-policy.md#finding-severity-and-blocking).** Material avoidable complexity the change introduces or keeps in its own scope is High, and so is an unmet replacement obligation, even when the code works. Inherited complexity elsewhere follows ordinary consequence. The author's rationale never lowers severity.

For each finding: `Severity | file:symbol/line | concrete scenario | why it violates the contract or is unnecessary | smallest repair, removal or discriminating test`. If nothing high-confidence emerges, say what you inspected and what remains untested; do not invent findings.

**Defaults:** read-only, no personal-taste critique, no new feature suggestions, no re-running expensive full suites. A reviewer is not the developer. Parallel reviewers are worth it only for independent high-risk domains, each with its own lens.
