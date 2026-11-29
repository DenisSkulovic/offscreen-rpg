# PWR-E4-10 | construction proof

Run from the selected Change worktree after all assigned drafts exist, before archive and serialized join. No native, runtime, paid or browser checks. Parent records `git diff --check`, exact changed paths (including untracked), and original blob/heading verification. Compare against the actual branch creation/join baseline; unrelated predecessor stage files already present are not owned here. Require exactly the assigned drafts as content deltas (plus authorized lifecycle/receipt updates performed by the parent/custodian under existing workflow); no canonical or source changes. No claim of final link or semantic acceptance.

```bash
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {parseMarkdownDocument} from './scripts/repo-tools/wiki-core/markdown.mjs';
const expected = {"docs/technical/platform/data-and-persistence.md": ["data-and-consistency", "postgresql-package-ownership", "who-owns-the-durable-record", "durable-records", "implemented-private-draft", "implemented-generation-records", "implemented-execution-notices", "implemented-launch-operation-ledger", "implemented-story-initialization", "implemented-passage-generation-provenance", "implemented-continuation-commit-component", "implemented-fixed-wait", "implemented-decision-deadline", "implemented-item-transfer", "planned-story-records", "interaction-contract-component", "story-snapshot-and-chronology", "scene-checkpoint-v1", "scene-checkpoint-v2-storage", "publication-fence", "mutable-field-inventory", "scene-payloads", "flexible-without-becoming-untyped", "selected-document-store", "spatial-model-boundary", "quantities-and-ownership", "story-isolation-and-indexes", "changes-retention-and-deletion", "profiled-storyteller-storage", "proposed-service-schemas-and-delivery-records", "contract-dependencies"], "docs/technical/platform/http-api-and-client-contracts.md": ["cross-route-http-identity-receipt-and-client-read-contract", "authenticated-actor-scope", "frozen-operation-identity", "accepted-response-versus-committed-world", "get-truth-and-sse-hints", "error-and-uncertainty-recovery", "private-dto-projection", "review-a-new-route", "service-calls-are-not-player-routes", "contract-dependencies", "unknowns", "evidence-read"], "docs/technical/platform/topology.md": ["technical-architecture", "who-owns-the-boundary", "recommendation", "runtime-shape", "current-deployment-declarations", "distributed-learning-target", "component-proof-ledger-dated-observations", "selected-lab-edge", "proposed-service-ownership", "code-organization", "storage-choices-and-alternatives", "what-handles-events-and-background-work", "gameplay-transitions-and-durable-follow-ups", "user-flow-contracts", "scale-targets-and-current-limits", "where-to-go-deeper", "contract-dependencies"]};
for (const [p, ids] of Object.entries(expected)) {
  const stage = 'docs-next/' + p.slice('docs/'.length);
  const actual = parseMarkdownDocument(readFileSync(stage,'utf8')).headings.map(h=>h.id);
  assert.deepEqual(actual,ids,stage);
}
const approvedNextE1 = {"docs/technical/platform/http-api-and-client-contracts.md": 2};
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
