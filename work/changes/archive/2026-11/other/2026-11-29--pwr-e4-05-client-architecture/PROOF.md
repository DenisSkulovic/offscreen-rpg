# PWR-E4-05 | construction proof

Run from the selected Change worktree after all assigned drafts exist, before archive and serialized join. No native, runtime, paid or browser checks. Parent records `git diff --check`, exact changed paths (including untracked), and original blob/heading verification. Compare against the actual branch creation/join baseline; unrelated predecessor stage files already present are not owned here. Require exactly the assigned drafts as content deltas (plus authorized lifecycle/receipt updates performed by the parent/custodian under existing workflow); no canonical or source changes. No claim of final link or semantic acceptance.

```bash
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {parseMarkdownDocument} from './scripts/repo-tools/wiki-core/markdown.mjs';
const expected = {"docs/technical/client/architecture.md": ["react--nextjs-engineering-target--decided-architecture", "who-owns-the-client-guarantee", "scope-and-routing", "0-final-stack-decisions-these-are-instructions-not-a-library-wishlist", "1-desired-data-and-rendering-topology", "data-ownership-invariants", "2-tanstack-query-architecture-exact-operating-contract", "provider-and-ssr-hydration", "required-query-keys-and-cache-policies", "snapshot-and-update-policy", "pagination", "3-command-error-and-recovery-contract", "reload-and-durable-identity-fully-decided", "4-end-to-end-update-transport-selected-not-future-conjecture", "5-forms-components-and-accessibility", "react-hook-form-rules", "module-boundaries", "react-and-user-state-mechanics", "6-security-diagnostics-performance-and-proof", "authenticationdeveloper-policy", "quality-proof", "7-required-f1f15-acceptance-contract", "f1-serverclient-rendering-boundary", "f2-authentication-privacy-and-api-ownership", "f3-identity-and-state-ownership", "f4-versioned-snapshot-reconciliation", "f5-one-recoverable-mutation-model", "f6-revalidation-and-live-update-strategy", "f7-screen-and-component-responsibility", "f8-creationforms-and-editing-consistency", "f9-accessible-resilient-interaction", "f10-evidence-and-maintainability", "f11-typed-network-contract-and-error-discipline", "f12-list-history-and-navigation-consistency", "f13-developer-only-chamberqa-isolation", "f14-type-module-and-dependency-hygiene", "f15-performance-diagnostics-and-delivery-fitness", "8-alternatives-rejected-no-open-architect-level-menu", "9-convergence-status-and-handoff", "implementation-status-w-program", "10-professional-references"], "docs/technical/client/interaction-contracts.md": ["client-interaction-contracts", "intention", "drafts-and-forms", "current-launch-realization-dated-source-observed-no-human-ux-proof", "wait-honesty"], "docs/technical/client/state-and-server-boundary.md": ["client-state-and-server-boundary", "topology", "ownership", "commands-and-hints", "selected-contract", "dated-realization-source-observed-not-acceptance-proof"]};
for (const [p, ids] of Object.entries(expected)) {
  const stage = 'docs-next/' + p.slice('docs/'.length);
  const actual = parseMarkdownDocument(readFileSync(stage,'utf8')).headings.map(h=>h.id);
  assert.deepEqual(actual,ids,stage);
}
const approvedNextE1 = {"docs/technical/client/architecture.md": 3, "docs/technical/client/state-and-server-boundary.md": 2};
for (const [p,n] of Object.entries(approvedNextE1)) {
 const readGit=(ref)=>execFileSync('git',['show',ref+':'+p],{encoding:'utf8',maxBuffer:16*1024*1024});
 const original=readGit('c7854dda213f5fd65fe2feb0378cabaa6a4e4a90');
 const approved=readGit('7d29259beaa96fa1f927a1c012cfc0a912412eab');
 const a=original.split('\n'), b=approved.split('\n');
 const k=b.length-a.length;
 assert.ok(k>0,p+' approved addition');
 assert.deepEqual(b.slice(0,2),a.slice(0,2),p+' approved title');
 assert.deepEqual(b.slice(2+k),a.slice(2),p+' additive approved source');
 const lead=b.slice(2,2+k).join('\n')+'\n';
 assert.equal(lead.trim().split('\n\n').length,n,p+' approved paragraphs');
 const draft=readFileSync('docs-next/'+p.slice(5),'utf8');
 assert.ok(draft.startsWith(b.slice(0,2).join('\n')+'\n'+lead),p+' exact selected E1 lead');
}
console.log('Exact assigned heading sequences preserved:',Object.keys(expected).length);
JS
git diff --check
```

The negative proof is a real missing/reordered heading, unintended new slug, wrong owning path, omitted material guarantee, evidence-scope promotion or the article-specific negative in TASKS. This parser check does not prove semantics. Parent verifies actual changes and source-only postcondition, transfers every joint semantic/graph/reader journey to 11. No test is asserted run here. Do not change the parser or add a guard to make a draft pass. The final joint gate compares exact graph and issue identities after publication.
