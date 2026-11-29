# E4 | joint cutover and proof contract

Source baseline `c7854dda213f5fd65fe2feb0378cabaa6a4e4a90`; comparison to remote `0c137ec46dfe78dc64d80292c542db8c4bd8687a` showed only concurrent Design changes. Release reconciliation at `7d29259beaa96fa1f927a1c012cfc0a912412eab` preserves the exact four approved Next E1 article leads and newer protected/no-op owners; see SOURCE-MAP. This candidate is not a runtime or final semantic PASS. Owner-operated preflight evidence already captured; rerun only on changed integration baseline or actual candidate. [Evidence](PREFLIGHT-EVIDENCE.json) records exact baseline identities. [Design acceptance](../../../designs/open/technical-knowledge-refoundation/ACCEPTANCE.md) owns the seven reader journeys and semantic negatives. No new guard or retrieval engine.

## Exact custody

Implementation target `implementation/technical-knowledge-refoundation`. Custodian (11) exclusively owns shared stage README and final publication. Once actual ratification/commission and accepted readiness are recorded, verify clean target from current main and **no** existing stage tree; create `docs-next/README.md` with exactly:

```text
# E4 isolated technical authoring

Noncanonical drafts for Technical Knowledge Refoundation E4 only. Read canon in docs/technical/. Custody: PWR-E4-11. Never link to this staging tree from canon. No runtime or provider authority.
```

Commit the preparation once under target custody before any child branch. Never recreate on each worker. 01–10 author only their manifest paths, 11 adds index at `docs-next/technical/README.md`. No other staging files, symlinks, foreign paths, or directories with unowned content. Exactly 42 regular files at full populated cutover: 40 article drafts + 1 index + 1 staging README. Exactly 41 canonical replacements, no canonical additions/deletions, three no-ops and 17 protected. Relative links in drafts target their final canonical location; discovery must exclude populated staging. No broad deletion: compare paths and file types, then remove exact files and only empty directories. If foreign content or symlink exists, refuse without writing any canonical file. Recheck current canonical source and concurrent ownership before first mutation. Preserve expected original section identities exactly.

## Exact populated stage inventory

- `docs-next/README.md`
- `docs-next/technical/README.md`
- `docs-next/technical/admin/commands-and-audit.md`
- `docs-next/technical/admin/console-and-read-models.md`
- `docs-next/technical/admin/investigation-and-privacy.md`
- `docs-next/technical/admin/topology-and-authorization.md`
- `docs-next/technical/client/accessibility-and-performance.md`
- `docs-next/technical/client/architecture.md`
- `docs-next/technical/client/interaction-contracts.md`
- `docs-next/technical/client/living-book-poc.md`
- `docs-next/technical/client/presentation-runtime.md`
- `docs-next/technical/client/scene-direction-production.md`
- `docs-next/technical/client/semantic-design-foundation.md`
- `docs-next/technical/client/state-and-server-boundary.md`
- `docs-next/technical/engine/authority-and-transitions.md`
- `docs-next/technical/engine/calendars-and-world-time.md`
- `docs-next/technical/engine/chronology-and-activities.md`
- `docs-next/technical/engine/concurrency-and-recovery.md`
- `docs-next/technical/engine/lifecycle-and-compatibility.md`
- `docs-next/technical/engine/mechanics-and-capabilities.md`
- `docs-next/technical/engine/selected-architecture.md`
- `docs-next/technical/engine/ticks-and-tags.md`
- `docs-next/technical/lab/chamber-and-fixtures.md`
- `docs-next/technical/lab/experiment-protocol.md`
- `docs-next/technical/observability/capture-and-provenance.md`
- `docs-next/technical/observability/identities-and-evidence.md`
- `docs-next/technical/observability/investigation-and-reconstruction.md`
- `docs-next/technical/observability/retention-and-access.md`
- `docs-next/technical/observability/telemetry-and-diagnostics.md`
- `docs-next/technical/platform/data-and-persistence.md`
- `docs-next/technical/platform/http-api-and-client-contracts.md`
- `docs-next/technical/platform/security-and-trust-boundaries.md`
- `docs-next/technical/platform/topology.md`
- `docs-next/technical/storyteller/canonical-documents-and-packages.md`
- `docs-next/technical/storyteller/context-and-memory.md`
- `docs-next/technical/storyteller/context-selection-and-recall.md`
- `docs-next/technical/storyteller/generation-and-publication.md`
- `docs-next/technical/storyteller/operation-and-controller.md`
- `docs-next/technical/storyteller/prompts-and-tools.md`
- `docs-next/technical/storyteller/provider-boundary.md`
- `docs-next/technical/storyteller/request-context-and-cost.md`
- `docs-next/technical/storyteller/versioned-settings.md`

## Pre-publication checks and populated-stage discovery exclusion

From exact joined worktree, verify `git branch --show-current` and clean revision, no conflicts. All 01–10 accepted source joins with actual receipts. Read baseline JSON only for the manifest and evidence comparison (not mandatory child corpus). Use actual `collectMaintainedPages`, `routePages`, `buildSectionIndex` and `buildWikiModel`; both normal and historical retrieval routes must exclude stage. Do not test only empty tree. The accepted stage README content and article paths must be exact. Existing plan guard runs from current main for each packet; no authoring until actual receipt and commission.

```bash
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {collectMaintainedPages,buildWikiModel} from './scripts/repo-tools/wiki-core/model.mjs';
import {routePages,buildSectionIndex} from './scripts/repo-tools/wiki-core/route.mjs';
import {parseMarkdownDocument} from './scripts/repo-tools/wiki-core/markdown.mjs';
const ev=JSON.parse(fs.readFileSync('work/changes/open/technical-knowledge-refoundation/PREFLIGHT-EVIDENCE.json','utf8'));
function files(dir) {
  const out=[];
  assert.ok(fs.lstatSync(dir).isDirectory() && !fs.lstatSync(dir).isSymbolicLink(),dir);
  for (const e of fs.readdirSync(dir,{withFileTypes:true})) {
    const p=path.posix.join(dir,e.name);
    if(e.isDirectory()) { const sub=files(p); assert.ok(sub.length,p+' foreign empty directory'); out.push(...sub); }
    else { assert.ok(e.isFile()&&!e.isSymbolicLink(),p); out.push(p); }
  }
  return out;
}
assert.deepEqual(files('docs-next').sort(),ev.stagePaths.slice().sort());
for(const p of ev.canonicalReplacementPaths) {
 const ids=ev.sourceArticles.find(x=>x.path===p).headings.map(h=>h.anchor);
 const original=parseMarkdownDocument(execFileSync('git',['show',ev.sourceSha+':'+p],{encoding:'utf8',maxBuffer:16*1024*1024})).headings;
 const tuples=hs=>hs.map(h=>[h.id,h.text,h.depth]);
 assert.deepEqual(original.map(h=>h.id),ids,p+' frozen identity');
 assert.deepEqual(tuples(parseMarkdownDocument(fs.readFileSync('docs-next/'+p.slice(5),'utf8')).headings),tuples(original),p+' heading identity, text and depth');
}
const approvedNextE1 = {"docs/technical/client/architecture.md": 3, "docs/technical/client/state-and-server-boundary.md": 2, "docs/technical/admin/console-and-read-models.md": 1, "docs/technical/platform/http-api-and-client-contracts.md": 2};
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
 const draft=fs.readFileSync('docs-next/'+p.slice(5),'utf8');
 assert.ok(draft.startsWith(b.slice(0,2).join('\n')+'\n'+lead),p+' exact selected E1 lead');
}
const forbidden=p=>typeof p==='string'&&(p==='docs-next'||p.startsWith('docs-next/'));
assert.ok(!collectMaintainedPages('.').some(forbidden));
for(const includeHistoric of [false,true]) {
 assert.ok(!routePages('.',{includeHistoric}).some(forbidden));
 const index=buildSectionIndex('.',{includeHistoric});
 assert.ok(!index.sections.some(s=>forbidden(s.path)));
}
const model=buildWikiModel('.');
assert.ok(!model.graph.nodes.some(n=>forbidden(n.id)));
assert.ok(!model.graph.edges.some(e=>forbidden(e.from)||forbidden(e.to)));
console.log('Exact populated stage inventory and discovery exclusion PASS');
JS
```

Run above only when complete actual stage exists; negative foreign file/symlink, unknown heading and same-slug altered heading text/depth must fail before publication. A duplicate or missing path is an error, not a count-only check. For a negative rehearsal, use a temporary disposable directory or a separate fixture worktree; never insert a foreign file into someone else's worktree. No guard weakening.

## Canonical publication

After proof and current-main reconciliation, 11 writes final index as specified in its T01, validates exact stage, then publishes those 41 files and the seven exact source-map edits below in one isolated target change. No product, protected or no-op owner modifications. Do not copy newer accepted main statements over with frozen drafts. If affected source/authority drifts, compare original/current/draft material claims and return undecided collision to planner before publish; disjoint drift may join without re-review. Explicitly recheck current-main protected/no-op identity and exact stage manifest immediately before write. All paths remain; canonical technical path census remains the exact same 61. After validating publication and before final qualification, retire exact stage files only. For stage deletion, prevalidate all paths and directory types; use exact list unlink, prune known empty directories bottom-up with rmdir; refuse if unknown path or nonempty directory. No `rm -rf docs-next`. Any interrupted cutover remains isolated; no partial canon reaches main. Final candidate may not contain staging or references to staging. On failure preserve draft evidence and avoid destructive reset or main merge; fix in owned target with custody.

### Source-adjacent route repairs (exclusive 11)

| Path | Edit count |
| --- | --- |
| `packages/README.md` | 2 exact replacement(s) |
| `apps/api/src/modules/drafts/README.md` | 2 exact replacement(s) |
| `apps/api/src/modules/stories/README.md` | 1 exact replacement(s) |
| `packages/game/README.md` | 3 exact replacement(s) |
| `packages/lab-support/src/README.md` | 7 exact replacement(s) |
| `tools/chamber/README.md` | 1 exact replacement(s) |
| `tools/chamber/src/README.md` | 1 exact replacement(s) |

All are exact mechanical substitutions in [11 source map](2026-11-29--pwr-e4-11-canonical-cutover/SOURCE-MAP.md), checked against frozen source and existing destination paths. No other external writes authorized. `packages/db/README.md` and protected foundation links are separately owned; runbooks, STATUS, Atlas and unrelated stale routes are E5/owner debt. Correcting a known stale path does not imply fresh runtime proof.

## Post-cutover proof

On the clean candidate capture raw command output/exit and graph/issues JSON for the exact SHA, same as owner preflight. Set `reconciled_main` to the full current-main SHA recorded and reconciled in T02; use that exact ancestor for committed-range whitespace validation. Joint semantic acceptance explicitly inspects persistence `#story-snapshot-and-chronology`, `#scene-checkpoint-v2-storage` and `#mutable-field-inventory`: no blanket current v2 refusal in any; guarded reconstruction, actual refusal conditions, selected completeness, v1 history, storage limits and publication fence conserved; no native/release/arbitrary active-work proof upgrade. Before 11 archive, compare authorized changed-content path set to the reconciled latest main (not old baseline); exclude only explicit lifecycle changes recorded by custodian, never source or product files. Use `git diff --name-status <current-main-sha> HEAD` and `git ls-tree -r HEAD docs/technical`; compare exact expected 61 identities and byte equality for 17 P + 3 no-op against current main. Record all 41 final blobs and exact frozen replacement heading tuples plus reconciled current-main protected/no-op heading tuples (798 frozen total, one additional protected Worker limitations heading observed at release; never require a stale aggregate); no dropped or added canonical paths. Confirm `test ! -e docs-next`, and no graph node/edge or canonical reference to it. Preserve every binding row in reconciled current main including multiplicity and rationale (ignore line shift only), verifying frozen affected-row conservation and separately authorized protected-owner evolution, check exact endpoints and source labels. Existing four broken-path errors in candidate articles must resolve; source-map broken links corrected by exact replacements. Baseline unrelated errors/known warnings need not disappear; new or changed issue identity is not a PASS. Compare normalized `(severity, code, path, target, message)` multiset (ignore line shifts only); content health compares `(severity,code,path,quote,message)` with explicit resolution or planner justification for changed quote. Strict checker compare `(path, diagnostic text)` ignoring line position, not aggregate counts. Clean baseline actual current main must be captured before final acceptance if it moved, with unrelated concurrent new issue tracked separately, not attributed to E4. No missing parser (exit 3) or missing graph counted as success.

```bash
sha=$(git rev-parse HEAD)
# Set reconciled_main to the exact T02 receipt SHA before this block.
: "${reconciled_main:?set exact reconciled main SHA from T02 receipt}"
test "$(git rev-parse --verify "$reconciled_main^{commit}")" = "$reconciled_main"
git merge-base --is-ancestor "$reconciled_main" "$sha"
test -z "$(git status --porcelain)"
out="out/pwr-e4-acceptance/$sha"
git check-ignore -q "$out/receipt.json"
mkdir -p "$out"
run() { local n=$1; shift; local rc=0; "$@" >"$out/$n.stdout" 2>"$out/$n.stderr" || rc=$?; printf '%s\n' "$rc" >"$out/$n.exit"; }
run wiki-health pnpm wiki:health --json
run content-health pnpm wiki:content-health --json
run docs-check python3 scripts/check_docs.py
run diff-check git diff --check
run committed-diff-check git diff --check "$reconciled_main" "$sha"
test -f "out/wiki-health/$sha/graph.json"
test -f "out/wiki-health/$sha/issues.json"
cp "out/wiki-health/$sha/graph.json" "$out/graph.json"
cp "out/wiki-health/$sha/issues.json" "$out/issues.json"
for p in work/changes/open/technical-knowledge-refoundation/2026-11-29--pwr-e4-*; do
  test -f "$p/CHANGE.md" || continue
  run "$(basename "$p")-plan" pnpm wiki:change-guard --mode plan --change "$p" --json
done
```

The command captures diagnostics, not a PASS by itself. Both whitespace checks must exit 0; the committed-range check must use the exact reconciled-main ancestor from T02. Acceptance lead compares exact issue/graph/path identities and per-article source receipts; no runtime checks required. Use existing wiki read/find for fixed reader journeys, inspect actual answer, correct owner/heading, negative and source/evidence tier. No search redesign and no requirement to cure unrelated ranking limitations. Record proof not run as NOT RUN. Acceptance lead independently validates actual final revision; owner accepts exact SHA; archive group and design under existing lifecycle, maintain ledger and verified historical links; only custodian merges main after actual gates. If accepted revision changes, rerun affected qualification.

**Limitations of planning environment:** original full-checkout preflight was owner-run, not run remotely. Candidate plan guards and populated staging check remain NOT RUN (no installed pinned local Node/pnpm parser environment in planner sandbox). No production or native certification, no paid call. The exact commands above are proof obligations, not past results.
