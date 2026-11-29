# E3 | full-checkout planning preflight

**NOT RUN in ChatGPT.** Run after applying and committing the candidate patch on main. This is an operator-owned read-only capture, not a runtime experiment or an authoring commission. Use the current actual clean main containing the packet, source baseline `e312d64f2e1cd7d1ebdb8986296e7cd8d406c959` and actual Git blob identities in SOURCE-MAP. Existing wiki tooling is unchanged. Store evidence in an ignored project-local directory, not Windows Downloads. Return compact report and guard outputs to planner/independent review. Do not guess graph counts, infer missing edges from remote headings, or dispatch before review.

From repository root, Bash:

```bash
bash -c '
set -euo pipefail
[[ $(git branch --show-current) == main && -z $(git status --porcelain) ]]
sha=$(git rev-parse HEAD)
git merge-base --is-ancestor e312d64f2e1cd7d1ebdb8986296e7cd8d406c959 "$sha"
group=work/changes/open/storyteller-and-player-experience-refoundation
out="out/pwr-e3-preflight/$sha"
git check-ignore -q "$out/receipt.json" || { echo "Evidence directory is not ignored" >&2; exit 1; }
mkdir -p "$out"
run() { local name=$1; shift; local rc=0; "$@" >"$out/$name.stdout" 2>"$out/$name.stderr" || rc=$?; printf "%s\n" "$rc" >"$out/$name.exit"; }
run wiki-health pnpm wiki:health --json
run content-health pnpm wiki:content-health --json
run docs-check python3 scripts/check_docs.py
run diff-check git diff --check
for packet in "$group"/pwr-e3-*; do
  run "$(basename "$packet")-plan" pnpm wiki:change-guard --mode plan --change "$packet" --json
done
python3 - "$sha" "$group" "$out" <<"PYCODE"
import json, pathlib, re, subprocess, sys
sha, group, out = sys.argv[1:]
out = pathlib.Path(out)
source = pathlib.Path(group, "SOURCE-MAP.md").read_text()
base = "e312d64f2e1cd7d1ebdb8986296e7cd8d406c959"
owners = {}
for path, blob in re.findall(r"^\| `(docs/product/(?:experience|storyteller)/[^`]+\.md)` \| `([0-9a-f]{40})` \|", source, re.M):
    owners[path] = blob
assert len(owners) == 12, owners
mapping = {a:b for a,b in re.findall(r"^\| `(docs/product/(?:experience|storyteller)/[^`]+)` \| `((?:docs/product|research/player-experience)/[^`]+)` \| (?:retain|transfer or historical route) \|", source, re.M)}
assert mapping and all(p in mapping for p in owners)
actual = {p:subprocess.check_output(["git","rev-parse",sha+":"+p], text=True).strip() for p in owners}
drift = {p:{"expected":b,"actual":actual[p]} for p,b in owners.items() if b!=actual[p]}
assert not pathlib.Path("docs-next").exists(), "stage must be absent on main"
graphfile=pathlib.Path("out/wiki-health",sha,"graph.json")
assert graphfile.is_file(), "Missing clean graph: wiki check NOT RUN"
graph=json.loads(graphfile.read_text()); assert graph["repoSha"]==sha and graph["dirty"] is False
assert graph["schema"]=="wiki.graph.v1"
headings={n["id"]:n["headingIds"] for n in graph["nodes"] if n["id"] in owners}
missing=[p+"#"+a for p,ids in headings.items() for a in ids if p+"#"+a not in mapping]
assert len(headings)==12, headings
incoming=[]; typed=[]; unresolved=[]
for e in graph["edges"]:
    if e["to"] not in owners: continue
    k=e["to"]+("#"+e["toAnchor"] if e.get("toAnchor") else "")
    dest=mapping.get(k)
    incoming.append({**e,"destination":dest})
    if dest is None: unresolved.append(e)
for e in graph["contractEdges"]:
    if e["to"] not in owners and e["from"] not in owners: continue
    def remap(p,a):
        k=p+("#"+a if a else "")
        return mapping.get(k) if p in owners else k
    frm=remap(e["from"],e.get("fromAnchor")); dst=remap(e["to"],e.get("toAnchor"))
    typed.append({**e,"fromDestination":frm,"toDestination":dst})
    if not frm or not dst or frm!=e["from"]+("#"+e["fromAnchor"] if e.get("fromAnchor") else "") or dst!=e["to"]+("#"+e["toAnchor"] if e.get("toAnchor") else ""):
        unresolved.append({"binding_requires_planner_reconciliation":e})
# Raw current links outside the maintained graph (including historical receipts, classify not auto-rewrite).
raw=subprocess.run(["git","grep","-n","-I","-E","(living-book-poc|principles)\.md","--","*.md"],text=True,capture_output=True)
assert raw.returncode in (0,1),raw.stderr
(out/"retirement-raw-links.txt").write_text(raw.stdout)
exits={p.stem:int(p.read_text()) for p in out.glob("*.exit")}
report={"sha":sha,"dirty":False,"sourceBaseline":base,"owners":actual,"ownerDrift":drift,"headings":headings,"unmappedHeadings":missing,"incoming":incoming,"typed":typed,"unresolved":unresolved,"exits":exits,"graphFile":str(graphfile),"rawRetirementLinks":str(out/"retirement-raw-links.txt")}
(out/"receipt.json").write_text(json.dumps(report,indent=2)+"\n")
summary={"sha":sha,"owners":len(owners),"headings":sum(map(len,headings.values())),"incomingRows":len(incoming),"incomingOccurrences":sum(e.get("occurrences") or 1 for e in incoming),"movedIncomingRows":sum(e["destination"]!=e["to"]+("#"+e["toAnchor"] if e.get("toAnchor") else "") for e in incoming),"typedRows":len(typed),"ownerDrift":drift,"unmappedHeadings":missing,"unresolved":unresolved,"exits":exits,"receipt":str(out/"receipt.json")}
print(json.dumps(summary,indent=2))
if drift or missing or unresolved or exits.get("wiki-health") not in (0,1) or exits.get("diff-check")!=0 or exits.get("content-health") not in (0,1) or exits.get("docs-check") not in (0,1) or any(v!=0 for k,v in exits.items() if k.endswith("-plan")):
    sys.exit(1)
PYCODE
sha256sum "$out/receipt.json"
'
```

The script deliberately flags any moved typed edge for planner resolution, not mechanical approval. The raw retirement grep includes historical and packet citations; planner distinguishes actual active links and immutable provenance. Inspect actual incoming edges (including labels/context) and actual typed rows; graph counts alone are not a readiness verdict. Capture current clean baseline content/Python findings even if exit nonzero, distinguish missing tools from inherited debt, compare exact issue identity/multiplicity. Return `receipt.json`, compact console summary, relevant guard failures and raw retirement-link hits outside graph. Planner freezes exact active referring paths and semantic exceptions after reviewing this evidence. Independent readiness reviews the exact committed packet SHA with graph receipt. No authoring while indispensable preflight/approval missing. If main drifts, refresh capture and reconcile affected source, not blanket re-review.
