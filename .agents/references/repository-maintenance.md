# Repository maintenance | periodic code health assessment

**Owns:** the periodic repository health assessment: finding accumulated low-quality code, unnecessary abstraction, stale code, redundant tests and tooling, and planning noise before they need another large cleanup (preventive maintenance in the [ISO/IEC 14764](../../WORKFLOW.md#two-kinds-of-change) sense). **Does not own:** the structure gate and its thresholds ([code quality](../rules/code-quality.md#structure-gate)), or how documentation is written and corrected ([documentation](../rules/documentation.md)).

AI-assisted construction must stay ownable by a human engineer.

A green build, an approved design, a high test count or a reassuring handoff report does not replace reading the code. `pnpm docs:check` proves that links resolve, not that a page is current or true.

**Cadence.**

- At the next working session after a substantial construction period.
- Then periodically: a short trend check daily during rapid growth, and a deeper review every few working days or on abnormal growth.
- Each round also reads one area of `docs/` against the statements of the [documentation requirements](../../docs/REQUIREMENTS.md#required-behavior) that are marked `(inspection)`.

It is an owner-requested investigation. It is not a CI gate, a quota, a standing selection of construction work or a report every developer must produce.

## Procedure

1. **Establish the baseline.**
   - Refresh `main` and the relevant active branches. Record full SHAs, local uncommitted state or its unavailability, the period and time zone, and the applicable rules, owners and intended outcomes.
   - Measure the actual integrated tree, and identify incoming branches separately. Never add branch counts together as if they were merged.
   - Prefer comparing against the previous assessed revision and the last several working-day snapshots. Use a consistent 08:00 Europe/Vilnius boundary, so overnight work stays with the preceding session. Adjust the boundary, and say so, if the evidence warrants it. Commit gaps say nothing about working hours.
2. **Measure and classify before judging.**
   - Use read-only Git counts. Count lines in the tree with `git grep -I -c -e '^' <ref> -- <paths>` and measure the net change with `git diff --numstat --no-renames <before> <after> -- <paths>`.
   - Optionally add first-parent gross churn, and all-ref churn deduplicated by commit hash. Keep these views separate, because they are not additive.
   - Check the net change against the snapshot difference, and report incomplete history. Use `git diff -M --summary` to diagnose moves.
   - Split the counts into these categories:
     - production source;
     - tests and fixtures;
     - infrastructure;
     - operational tooling;
     - maintained prose;
     - experiment artifacts;
     - lockfiles;
     - generated or vendored content;
     - migration and schema history.
   - Show retained size, lines added, removed and net, the largest subtrees and files, and trends relative to actual functionality. Line counts include blanks and do not measure complexity.
   - Reuse `pnpm repo:footprint` and the size report from `pnpm check:structure` ([structure gate](../rules/code-quality.md#structure-gate)).
3. **Keep archives out of the health figures.**
   - Report [`work/archive/`](../../work/archive/README.md) separately, as retained historical volume, and exclude it consistently on both sides of every comparison. Example: append `-- . ':(exclude)work/archive/**'`.
   - Account for any other archive paths you discover rather than hiding current source.
   - Moving to an archive retires coordination material; it does not prove a capability is retired.
   - Archives are a temporary cache, not current specifications; `pnpm work:prune` applies [retention](../../work/REQUIREMENTS.md) and `pnpm docs:check` fails while an item is overdue. Never delete needed evidence or applied migration history to improve a metric.
4. **Read the code.**
   - **Triage** sustained growth, abrupt churn, large addition and deletion imbalances, old code left after a claimed cutover, mixed-responsibility files, repetitive scaffolding, duplicated abstractions, and disproportionate tests or planning.
   - **Trace for real:** entry points, callers, imports and exports, ownership, data and transaction boundaries, dependencies, failure paths and representative tests.
   - **Sample beyond hotspots.** Include ordinary recently merged small and medium modules, and at least one product execution path, so the sample is not biased toward size.
   - **Challenge** hand-written code where a native or library feature exists, dead or speculative paths, silent fallbacks, needless wrappers, poor naming and cohesion, weak error handling, unsafe concurrency, ineffective tests and repeated prose.
   - **Compare alternatives.** For material alternatives, compare credible maintained upstream mechanisms while preserving required capacity, security, financial, recovery and data guarantees. Large schemas, generated manifests, needed tests and legitimate recovery code can be justified; small code can still be bad.
   - **Experiment narrowly.** Run a focused experiment or test only where it discriminates a consequential claim.
   - **Judge each sampled subsystem** with the [review method](../rules/review-policy.md#what-every-review-checks): completeness against its requirement set, and the necessity of what it retains.
   - **Missing requirements.** Where a subsystem has no usable [requirement set](../rules/documentation.md#requirement-sets), say so and route it to that boundary's owner.
5. **Record a compact, actionable result.**
   - For each material finding give:
     - the exact SHA, path and symbol;
     - the observed evidence and its scope;
     - why it matters, and the affected guarantee or consumer;
     - a candidate simpler or corrective direction;
     - the responsible owner;
     - any overlap with existing work;
     - whether further evidence or an owner decision is needed.
   - Separate confirmed defects from suspicious volume, justified complexity and unclassified mass.
   - Report the actual sample coverage and what was omitted. Never invent a quality percentage or a savings figure.
   - Summarize the main findings in the owning design proposal or the relevant session minutes, not in a new registry. For significant readability decisions, show the owner representative code with before-and-after alternatives.
6. **Act proportionately.**
   - Route confirmed problems to their existing owner as an issue, and avoid duplicates.
   - Do not pause unrelated delivery for a volume warning.
   - Never do any of the following:
     - mass-delete;
     - split files mechanically;
     - rewrite migrations;
     - weaken verification;
     - infer permission for product or architecture changes or live operations.
   - Stop when the most valuable evidence has a disposition and the next action is clear. After corrections, recheck the metrics and the actual source, not just the deleted line count.

## Safe disposition

- A design proposal folder whose README indexes its child issues is not an orphan.
- A partially done issue is not Done.
- A changed dependency calls for review, not an automatic rewrite; a stable old document may still be correct.
- Every finding gets an owner and a disposition, not a second work queue.

**Before removing executable tooling,** inspect its imports, operational entry points, scripts, consumers and any unique recovery capability. Replace and verify required behavior first, including negative and authorization cases. When extracting tests, keep the existing assertions, isolation and known failures. Keep migrations, active fixtures, thin adapters and unique evidence while consumers still need them.

No finding authorizes changing code or documents, deleting anything, spending on providers or weakening a gate.
