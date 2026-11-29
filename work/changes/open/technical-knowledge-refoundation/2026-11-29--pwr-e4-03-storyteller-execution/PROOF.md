# PWR-E4-03 | construction proof

Run from the selected Change worktree after all assigned drafts exist, before archive and serialized join. No native, runtime, paid or browser checks. Parent records `git diff --check`, exact changed paths (including untracked), and original blob/heading verification. Compare against the actual branch creation/join baseline; unrelated predecessor stage files already present are not owned here. Require exactly the assigned drafts as content deltas (plus authorized lifecycle/receipt updates performed by the parent/custodian under existing workflow); no canonical or source changes. No claim of final link or semantic acceptance.

```bash
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseMarkdownDocument} from './scripts/repo-tools/wiki-core/markdown.mjs';
const expected = {"docs/technical/storyteller/generation-and-publication.md": ["generation-and-publication", "what-publication-is-allowed-to-do", "existing-publication-guarantees-retained", "what-publication-must-refuse", "existing-refusal-and-hold-guarantees-retained", "scene-publication-fence", "existing-fence-guarantees-retained", "remote-task-custody", "generation-identity", "contract-dependencies", "selected-durable-writer-replay-stage-wr09b-prerequisite-wr09a", "landed-provider-authorized-continuation-wr11"], "docs/technical/storyteller/operation-and-controller.md": ["storyteller-operation-and-controller", "step-status", "two-loops", "durable-living-world-and-operation-discipline-retained", "current-prototype-runtime", "execution-and-storage-concepts-dated-realization-of-the-vocabulary", "profile-and-task-contracts", "context-and-continuity", "execution-and-publication", "custody-of-one-task", "provider-and-budget-boundary", "current-provider-adapter-and-accounting-realization", "tools-rules-and-the-remaining-dm-task", "supported-behavior-and-evidence-limits", "mechanical-poc-boundary"], "docs/technical/storyteller/prompts-and-tools.md": ["storyteller-prompts-and-tools", "orthogonal-authorities", "task-roles", "stopping", "what-the-prompt-must-not-grant", "contract-dependencies", "selected-compilation-and-tool-contract", "executable-rules-library-shape-bounded-mechanism", "detailed-pre-refoundation-pack-and-transport-baseline-retained", "contract-dependencies-1"], "docs/technical/storyteller/provider-boundary.md": ["provider-dispatch-review-and-dry-run-analysis", "attempt-custody-and-an-unknown-call", "contract-dependencies", "product-contract", "exact-packet-boundary", "durable-breakpoint-lifecycle", "analysis-and-comparison", "prompt-responsibility", "contract-dependencies-1", "evidence-retained-after-a-real-run", "safety-boundaries"]};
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
