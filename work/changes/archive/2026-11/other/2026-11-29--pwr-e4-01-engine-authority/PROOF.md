# PWR-E4-01 | construction proof

Run from the selected Change worktree after all assigned drafts exist, before archive and serialized join. No native, runtime, paid or browser checks. Parent records `git diff --check`, exact changed paths (including untracked), and original blob/heading verification. Compare against the actual branch creation/join baseline; unrelated predecessor stage files already present are not owned here. Require exactly the assigned drafts as content deltas (plus authorized lifecycle/receipt updates performed by the parent/custodian under existing workflow); no canonical or source changes. No claim of final link or semantic acceptance.

```bash
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseMarkdownDocument} from './scripts/repo-tools/wiki-core/markdown.mjs';
const expected = {"docs/technical/engine/authority-and-transitions.md": ["connected-solo-gameplay-implementation-contract", "what-is-decided-for-the-first-proof", "a-minimum-state-ledger", "existing-state-owners-and-revision-hazards", "clock-correction-the-nearest-implementation-boundary", "equal-tick-resolution-and-goal-reaching-interruption", "situation-authorization-reuse-is-not-permission", "boundary-follow-ups-and-task-contracts", "commands-recovery-and-what-the-player-sees", "chain-and-idle-edges", "one-quiet-repeated-watch", "evidence-and-implementation-discipline"], "docs/technical/engine/concurrency-and-recovery.md": ["engine-concurrency-and-recovery", "before-during-and-after-the-lock", "what-c1-and-c2-actually-proved", "isolated-short-lock-branch-proof-not-c1-or-c2", "negatives-that-are-already-enforced-in-those-slices", "what-is-still-not-done", "recovery-the-player-can-see"], "docs/technical/engine/lifecycle-and-compatibility.md": ["story-creation-control-and-completion", "five-owners", "forked-continuities", "fork-identity-remap", "drafts-and-generated-previews", "current-legacy-draftpreview-realization", "scripted-chamber-initialization", "start-exactly-the-reviewed-story", "current-legacy-start-realization", "distinguish-lifecycle-from-interruption", "membership-and-settings-changes", "finish-and-delete", "workflow-replay-compatibility"], "docs/technical/engine/selected-architecture.md": ["selected-engine-architecture", "five-contracts", "failure-model", "alternatives-that-lose-for-now", "transitional-package-extraction-selected-for-ma06a-2026-11-21", "post-ma08-internal-ownership-target-and-enforcement", "source-reality-checkpoint-what-the-selected-architecture-has-not-proved-2026-11-22", "package-boundary-evolution-criterion-after-ma08-proposed-not-a-new-package-commission", "six-logical-subsystems", "causal-spine", "non-negotiables", "ownership-lines", "selected-near-term-module-ownership-cuts-ma05a--ma05b", "selected-next-ownership-boundaries-ma05c-ma05d-ma05e", "preferred-capture-shape", "world-neutral-capability-kernel", "sparse-identities", "what-stays-open", "why-this-can-evolve", "production-api-versus-outer-lab-dependency-boundary-ma12-planned-2026-11-22-since-closed"]};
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
