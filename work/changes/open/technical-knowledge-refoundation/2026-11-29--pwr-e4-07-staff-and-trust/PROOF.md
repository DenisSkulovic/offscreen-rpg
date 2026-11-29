# PWR-E4-07 | construction proof

Run from the selected Change worktree after all assigned drafts exist, before archive and serialized join. No native, runtime, paid or browser checks. Parent records `git diff --check`, exact changed paths (including untracked), and original blob/heading verification. Compare against the actual branch creation/join baseline; unrelated predecessor stage files already present are not owned here. Require exactly the assigned drafts as content deltas (plus authorized lifecycle/receipt updates performed by the parent/custodian under existing workflow); no canonical or source changes. No claim of final link or semantic acceptance.

```bash
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseMarkdownDocument} from './scripts/repo-tools/wiki-core/markdown.mjs';
const expected = {"docs/technical/admin/commands-and-audit.md": ["governed-admin-actions-approvals-durable-receipts-and-audit", "1-operational-intent-is-not-a-raw-crud-mutation", "2-bounded-envelope-and-identities", "3-user-visible-lifecycle", "approval-binding", "4-state-owners-and-transaction-guarantees", "5-administrative-audit-is-a-product-ledger-not-a-consolelog", "6-case-incident-and-cross-service-relationship", "7-first-wave-enabled-operations", "8-negative-acceptance"], "docs/technical/admin/console-and-read-models.md": ["admin-frontend-navigation-and-interaction-contracts", "current-realization-source-verified-2026-11-27", "1-one-staff-shell-with-isolated-authentication-and-data", "2-session-and-cache-isolation", "3-logical-navigation-and-roles", "4-shared-interaction-building-blocks", "5-transport-and-next-boundary", "6-screenshotinteraction-states-for-future-storybook", "7-boundary-with-player-ui-and-developer-chamber", "8-frontend-negative-acceptance"], "docs/technical/admin/investigation-and-privacy.md": ["admin-read-projections-search-provenance-and-privacy-boundaries", "1-the-problem-to-solve", "2-required-projection-families", "envelope-conventions", "3-relationship-semantics-and-current-single-owner-source", "current-realization-source-verified-2026-11-27", "4-read-model-ownership-assembly-and-missing-data", "5-safe-search-and-cross-entity-navigation", "6-sensitive-evidence-hierarchy", "7-freshness-deletion-and-historical-coverage", "8-negative-proof-matrix"], "docs/technical/admin/topology-and-authorization.md": ["admin-control-plane-architecture--selected-long-term-technical-topology", "1-the-architecture-choice", "authorization-claim-map", "contract-dependencies", "current-realization-source-verified-2026-11-27", "2-trust-boundaries-and-request-flow", "do-not-use-these-shortcuts", "3-code-owner-map-destination-not-existing-folders", "4-separation-of-command-and-observation", "5-model-consistency-and-asynchronous-work", "6-initial-delivery-boundary", "7-dependency-and-trade-off-rationale", "8-architecture-rejection-cases"], "docs/technical/platform/security-and-trust-boundaries.md": ["platform-trust-boundaries", "boundary-map", "cross-owner-404", "staff-grant-and-case", "provider-packet-redaction", "story-specific-document-handles", "sse-hint", "what-this-page-does-not-grant", "contract-dependencies", "unknowns", "evidence-read"]};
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
