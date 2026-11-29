# AEH-E1-01 | exact proof boundary

**State:** all local installed-checkout qualification NOT RUN. Planner offline reconstruction evidence is in [migration](../../../../../designs/open/agent-engineering-harness/MIGRATION.md). Owner/custodian and acceptance lead own the entire proof; no paid models, live provider, Kubernetes, destructive or deployment work. Use actual current branch, exclusive linked worktree and exact pre-apply commit. Reconcile any drift with planner before operation. Current main remains governed by old instructions. Evidence output goes outside tracked paths.

## P1 / P5 / P6 identity, baseline and application

In the commissioned dedicated Change worktree only, after the branch guard, set the path variables and capture the baseline. The packet and draft must be committed, and the tree clean. Use the installed wiki dependencies under existing bootstrap rules; missing dependencies report NOT RUN and stop before acceptance (do not install anything implicitly). Commands have no provider/network use. Exit 1 from wiki/docs health can represent pre-existing defects; capture identity, not count. All other unexpected exit codes stop. Run the same health commands after exact application, comparing individual path/target/code/message identities and multiplicity, not line numbers, timestamp or counts.

```bash
set -euo pipefail
D=work/designs/open/agent-engineering-harness/migration
P=work/changes/open/agent-engineering-harness/2026-11-29--aeh-e1-01-policy-cutover
B=$(git rev-parse HEAD)
test "$(git branch --show-current)" = change/aeh-e1-01-policy-cutover
test -z "$(git status --porcelain)"
E=$(mktemp -d /tmp/aeh-e1-proof.XXXXXX)
printf '%s\n' "$B" > "$E/base.sha"
sha256sum "$D/candidate.patch"
test "$(sha256sum "$D/candidate.patch" | cut -d' ' -f1)" = '226d085d80f2ea7272124fb4ffa9541f15bb62dd26770431754671eae8b4803d'
python3 - "$D/blobs.tsv" <<'PYVERIFY'
import csv,subprocess,sys
for row in csv.DictReader(open(sys.argv[1]),delimiter='\t'):
 p=row['path']; old=row['old_git_blob']; r=subprocess.run(['git','rev-parse','--verify','HEAD:'+p],capture_output=True,text=True)
 actual=r.stdout.strip() if r.returncode==0 else 'ABSENT'
 if actual!=old:raise SystemExit(f'STOP affected drift {p} {old} {actual}')
PYVERIFY
git apply --stat "$D/candidate.patch"
git apply --check "$D/candidate.patch"
run() { local name="$1"; shift; local rc=0; "$@" > "$E/$name.stdout" 2> "$E/$name.stderr" || rc=$?; printf '%s\n' "$rc" > "$E/$name.exit"; }
run plan pnpm wiki:change-guard --mode plan --change "$P" --json
test "$(cat "$E/plan.exit")" = 0
run before-docs python3 scripts/check_docs.py
run before-wiki pnpm wiki:health --json
run before-content pnpm wiki:content-health --json
for n in before-docs before-wiki before-content; do case "$(cat "$E/$n.exit")" in 0|1) ;; *) echo "STOP $n"; exit 1;; esac; done
# Review baseline output before continuing. Exact payload only; no partial application.
git apply "$D/candidate.patch"
git diff --check
python3 - "$D/blobs.tsv" <<'PYVERIFY'
import csv,subprocess,sys
from pathlib import Path
rows=list(csv.DictReader(open(sys.argv[1]),delimiter='\t')); expected={r['path'] for r in rows}
actual=set(subprocess.check_output(['git','diff','--name-only','HEAD'],text=True).splitlines())|set(subprocess.check_output(['git','ls-files','--others','--exclude-standard'],text=True).splitlines())
if actual!=expected:raise SystemExit(f'STOP path mismatch {sorted(actual^expected)}')
for row in rows:
 p=row['path']; actual=subprocess.check_output(['git','hash-object',p],text=True).strip()
 if actual!=row['candidate_git_blob']:raise SystemExit(f'STOP candidate mismatch {p}')
PYVERIFY
run after-docs python3 scripts/check_docs.py
run after-wiki pnpm wiki:health --json
run after-content pnpm wiki:content-health --json
run guards node --test .cursor/hooks/model-budget-guard.test.cjs scripts/repo-tools/change-branch-guard.test.mjs scripts/repo-tools/change-lifecycle.test.mjs
test "$(cat "$E/guards.exit")" = 0
for n in after-docs after-wiki after-content; do case "$(cat "$E/$n.exit")" in 0|1) ;; *) echo "STOP $n"; exit 1;; esac; done
printf 'Evidence directory: %s\n' "$E"
```

Keep `E` and `B` for closure. Wiki JSON stdout contains `outputDir`; copy/read its `issues.json`, `metrics.json`, and content-health report for baseline and candidate, before another execution overwrites outputs. Use distinct evidence copies if output paths coincide. Report exact issue-set differences, including classification and link identity; a new affected defect blocks. Existing unrelated defects are not repaired here. No dirty-state result is a committed proof receipt: after review and commit rerun the relevant checks at clean candidate SHA, with separate output paths. Use `pnpm wiki:change-guard --mode close --change "$P" --base "$B" --json` after recording actual reconciliation ledger and shape migration receipt; require exit 0 before archive. Guard does not prove semantics. If close rejects a real affected link/claim, stop; never suppress it or change guard code in this Change.

## P1–P6 semantic and route counterexamples

| Gate | Positive scenario | Negative / acceptance predicate |
| --- | --- | --- |
| P1 | Independently compare each source range in conservation map and changed lines with receiving owner; confirm all 60 declared edits exactly match blob manifest | Remove readiness/commission separation, tenant custody, independent-review requirement or own-gate stop in a disposable comparison; reviewer identifies precise lost obligation. Reject silent changed product/technical meaning. No physical guard alteration. |
| P2 | Read `work-authority` readiness/commission and `git-lifecycle` branch/closure against exact guards; standalone Task selection, named independent sibling, source-only constituent with transferred proof | Ready alone cannot start; failed own proof cannot join; joint pending cannot publish to main. Old branch edits a moved link and a stale session is reassigned: current target/one governing set wins; preserve frozen receipts; refuse incompatible join or mixed policy. Use existing guard fixtures and tabletop walkthrough, not live joins of old worktrees. |
| P3 | Walk declared focused, coordinator, worker, reviewer, qualification routes and Task/undertaking/bootstrap front doors; validate each required section before action, including actual client adapter | No entire library preload; missing canonical section/ambiguous discovery fails or explicit load works. Compare [static route measurements](../../../../../designs/open/agent-engineering-harness/migration/routes.tsv) as source footprint, not measured prompt tokens. |
| P4 | Independently select held-out examples: scheduled document update with concurrent root change; reconnecting stream under revoked authority; tiny settled CSS edit | First case notices stale-write/external-effect uncertainty, second authorization/resume/ordering, small edit requires no manual. Inspect exact recognition links, manual sections, receipt/counterexample. Static/manual walkthrough is not observed model reasoning. |
| P5 | Check all 23 canonical and Claude wrappers exact name/description/target; root import, conditional Cursor explicit path, unchanged model IDs, config/guards and native tools | Inherit forbidden, missing model refuses, malformed/ambiguous download stops, Bash-capable critic not sandbox, bounded critic not full committee. Native installation/model/billing NOT RUN unless separately authorized; explicit canonical load is fallback, no claims of native behavior. |
| P6 | Compare changed path and anchor inventory, old branch/stale session scenario, wiki effective classification, exact payload and coherent final commit | New authority with missing owner, old stale link, stale partial instruction set, new normative research claim or unreconciled archive receipt fails. Preserve historical research original SHA and Workbench dossier. |

## P6 wiki route classification

Run on the base and candidate with installed dependencies: `pnpm wiki:find "role orchestration" --json`, `pnpm wiki:find "retrieval experiments" --include-historic --json`; inspect actual lane/ref, not rank alone. Use `node --input-type=module -e 'import {buildSectionIndex} from "./scripts/repo-tools/wiki-core/route.mjs"; const i=buildSectionIndex(process.cwd(),{includeHistoric:true}); console.log(JSON.stringify(i,null,2))'` only if the targeted results do not establish actual section classification; inspect relevant sections, don't load all output into agent context. Current policy routes and compatibility routers may be normative routing hits but must contain no historical advice presented as policy. Research register stays historic and accessible. No ranking changes required. Record any observed issue and affected scope. Guard/runtime native behavior outside this proof remains NOT RUN.

## Evidence and close

Return exact branch and base/candidate SHA, expected/observed blobs, positive and negative results P1–P6, issue identities, guard and plan/close exits, actual local worktree custody, no provider spend. No native-client or real reasoning improvement claim. Owner accepts the coherent set only after required proof passes; preserve independent receipt, durable nonblocking dispositions and closure links. No automatic successor, live permission, deployment or paid work.
