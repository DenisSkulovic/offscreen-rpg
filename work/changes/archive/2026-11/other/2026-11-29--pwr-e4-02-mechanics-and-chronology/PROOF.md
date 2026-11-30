# PWR-E4-02 | construction proof

Run from the selected Change worktree after all assigned drafts exist, before archive and serialized join. No native, runtime, paid or browser checks. Parent records `git diff --check`, exact changed paths (including untracked), and original blob/heading verification. Compare against the actual branch creation/join baseline; unrelated predecessor stage files already present are not owned here. Require exactly the assigned drafts as content deltas (plus authorized lifecycle/receipt updates performed by the parent/custodian under existing workflow); no canonical or source changes. No claim of final link or semantic acceptance.

```bash
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseMarkdownDocument} from './scripts/repo-tools/wiki-core/markdown.mjs';
const expected = {"docs/technical/engine/calendars-and-world-time.md": ["calendars-and-consequential-world-time", "calendars-label-accepted-time", "one-chronology-optional-ways-of-naming-it", "small-explicit-calendar-modes", "variable-months-leap-rules-and-eras", "scheduled-consequences-seasons-and-uncertainty", "shared-settlement-and-deadline-collisions", "worked-example-two-months-to-prepare", "storyteller-context-and-cost", "qa-evidence-map"], "docs/technical/engine/chronology-and-activities.md": ["deliberate-execution-action-time-and-storyteller-readiness", "evidence-boundary-legacy-realization", "permission-interval-hold-settlement-interruption", "units-and-responsibility--current-implementation", "permission-to-advance", "contract-dependencies", "every-authored-option-declares-time-semantics", "a-selected-action-has-two-independent-completion-requirements", "safe-overlap-for-a-bounded-atomic-action", "failure-pause-and-delivery", "contract-dependencies-1", "decisions-with-deadlines", "contract-dependencies-2", "worked-traces-and-acceptance-checklist"], "docs/technical/engine/mechanics-and-capabilities.md": ["rules-admitted-actions-and-storyteller-consequences", "supported-mechanisms-and-the-future-kernel", "selected-target-optional-capability-packages", "legacy-realization-the-offline-authored-slice", "content-and-authority", "admitted-action-and-time", "consequence-narration", "opportunity-boundary", "prepared-local-opportunities", "definitions-availability-and-offers-are-different", "preparing-and-refreshing-a-situation", "contextual-curation-with-deterministic-enforcement", "scene-cadence-and-explicit-return-to-activities", "start-eligibility-is-not-ongoing-validity", "dormancy-and-wake-admission", "persistence-and-known-limits", "activity-history-and-diagnostics"], "docs/technical/engine/ticks-and-tags.md": ["fictional-time-and-tag-contracts", "what-the-arithmetic-does-not-do", "fixed-real-second-scheduling-and-fictional-time", "existing-narrative-rehearsal-adapter-legacy-narrative-only-path", "tag-definitions-and-applications", "context-compilation-and-authority", "acceptance-traces"]};
for (const [p, ids] of Object.entries(expected)) {
  const stage = 'docs-next/' + p.slice('docs/'.length);
  const actual = parseMarkdownDocument(readFileSync(stage,'utf8')).headings.map(h=>h.id);
  assert.deepEqual(actual,ids,stage);
}
console.log('Exact assigned heading sequences preserved:',Object.keys(expected).length);
JS
git diff --check
```

The negative proof is a real missing/reordered heading, unintended new slug, wrong owning path, omitted material guarantee, evidence-scope promotion or the article-specific negative in TASKS. This parser check does not prove semantics. Parent verifies actual changes and source-only postcondition, transfers every joint semantic/graph/reader journey to 11. No test is asserted run here. Do not change the parser or add a guard to make a draft pass. The final joint gate compares exact graph and issue identities after publication.
