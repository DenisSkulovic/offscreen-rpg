# PWR-E4-06 | construction proof

Run from the selected Change worktree after all assigned drafts exist, before archive and serialized join. No native, runtime, paid or browser checks. Parent records `git diff --check`, exact changed paths (including untracked), and original blob/heading verification. Compare against the actual branch creation/join baseline; unrelated predecessor stage files already present are not owned here. Require exactly the assigned drafts as content deltas (plus authorized lifecycle/receipt updates performed by the parent/custodian under existing workflow); no canonical or source changes. No claim of final link or semantic acceptance.

```bash
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseMarkdownDocument} from './scripts/repo-tools/wiki-core/markdown.mjs';
const expected = {"docs/technical/client/accessibility-and-performance.md": ["client-accessibility-and-performance", "evidence-tiers", "interaction-acceptance", "performance-acceptance", "what-fails-acceptance"], "docs/technical/client/living-book-poc.md": ["living-book-poc--client-implementation-target-and-source-boundaries", "source-based-starting-point-verified-github-main-7c2fd93a08b718e956a66cdf963ed6ad238a4723", "proposed-packagecomponent-boundary-implement-only-what-proves-useful", "physical-geometry-minimum-poc-promise", "now--journal-navigation-poc", "data-and-command-invariants", "selected-checkpoint-constraints-for-a-later-historical-scene-selected-future-client-constraint-not-realized-proof", "two-bounded-implementation-outcomes-not-one-giant-frontend-rewrite", "book01-book-shell-and-current-now-composition", "book02-read-only-original-passage-journal", "poc-test-and-human-acceptance-bar", "what-this-spec-does-not-select"], "docs/technical/client/presentation-runtime.md": ["presentation-runtime--a-living-declarative-visual-environment", "product-promise", "principles-and-non-negotiable-boundaries", "stable-architecture-and-dynamic-planes", "preferred-rendering-topology", "component-architecture", "presentation-lifecycle", "accessibility-security-and-performance-rules", "selected-presentation-language-v1", "explicit-deferrals-and-decision-gates", "source-grounded-baseline-inspection-2026-11-13-revalidate-before-px01"], "docs/technical/client/scene-direction-production.md": ["storyteller-art-direction--bounded-author--publication--reader-target", "three-independently-verifiable-links", "product-authoring-policy-to-establish-before-production-calls", "proposed-publication-protocol", "exclusions--stop-rules", "2026-11-18-deterministic-writer", "2026-11-19-optional-suggestion"], "docs/technical/client/semantic-design-foundation.md": ["semantic-design-foundation-and-reusable-ui-ownership", "ownership-and-css-architecture", "contract-dependencies", "tokens-primitive-scales-and-semantic-roles-not-a-hardcoded-genre-palette", "component-criteria", "motion-and-dependency-policy", "regression-and-evidence-gates", "audited-starting-facts-source-main4e42bd76028ebf13458b799016446cc3f9dae38f"]};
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
