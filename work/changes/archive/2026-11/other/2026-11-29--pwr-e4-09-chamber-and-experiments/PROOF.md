# PWR-E4-09 | construction proof

Run from the selected Change worktree after all assigned drafts exist, before archive and serialized join. No native, runtime, paid or browser checks. Parent records `git diff --check`, exact changed paths (including untracked), and original blob/heading verification. Compare against the actual branch creation/join baseline; unrelated predecessor stage files already present are not owned here. Require exactly the assigned drafts as content deltas (plus authorized lifecycle/receipt updates performed by the parent/custodian under existing workflow); no canonical or source changes. No claim of final link or semantic acceptance.

```bash
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseMarkdownDocument} from './scripts/repo-tools/wiki-core/markdown.mjs';
const expected = {"docs/technical/lab/chamber-and-fixtures.md": ["chamber--reproducible-developer-laboratory-target", "quick-route", "story-response-capability-boundary", "1-operating-model", "proof-tiers", "signature-developer-journey", "2-state-specimens-and-checkpoints", "3-scenario-protocol-and-api", "4-time-entropy-and-delivery-control", "5-controlled-failure-and-concurrency", "6-interactive-workbench", "7-inspection-causality-and-evidence", "8-mechanics-catalogue-and-evolution", "9-authority-safety-and-cost", "10-architecture-and-maintainer-boundaries", "11-verifiable-acceptance-c01c16", "12-architectural-challenges-and-decisions", "13-convergence-and-evidence-discipline", "editorial-comprehension-pass"], "docs/technical/lab/experiment-protocol.md": ["chamber-laboratory--implementation-protocol-and-authority", "cheap-reading-route", "1-contract-and-command-semantics", "2-architecture-and-drivers", "3-semantic-fixtures-and-isolation", "4-time-and-randomness", "5-fault-cut-points", "6-observations-assertions-and-reports", "proof-tiers", "7-client-api-and-workbench", "8-safety-and-lifecycle", "9-catalogue-evolution-and-handoff"]};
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
