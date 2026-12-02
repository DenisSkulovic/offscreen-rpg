# D07-E1-02 | assigned offline proof

Planning-time status NOT RUN; actual results are recorded at the end of this file. Source custody and portable subset verified on D04 at `32fcfa05913671fb621c0e38122eece009e407ba`, not yet reproduced on D07. All commands root of assigned Change worktree, installed pinned tools only. No live resources, network installs, native services, provider or app tests. Ordinary Git fetch of exact published D04 ref is permitted by named transfer commission. Full P01 and native D04/actual browser+HTTP M1 remain downstream.

## T01 portable source-transfer gate

Verify exact source blobs and full structural manifest diff: D07 baseline plus the single D04 export, no dependency change or SQLful package. Keep original manifest and compare parsed JSON, with only the new key; validate exact 5-file source inventory. Build `pnpm exec turbo run build --filter=@offscreen/story-interface...`. Compare all ten compiled JS/.d.ts SHA-256 values with the [early portable receipt](https://github.com/DenisSkulovic/offscreen-rpg/blob/490dddd868a2e73d11b2d34803db3af9b1e2b73b/work/changes/open/campaign-scene-authority/PORTABLE-P01-RECEIPT.md); unexplained difference stops. Run the frozen portable vectors against the actual installed package export. They import the real public subpath. Do not install/copy the private SQL package just to run its two server-dependent assertions.

Temporary proof replay (not maintained source, no extra committed paths). Use a unique `mktemp -d` directory directly below `packages/story-interface/` so Node package self-reference resolves the actual installed public export. Extract the four original test files from the exact D04 source object, validate blob IDs before executing, adapt only the two literal cwd/root anchors in the temporary isolation file as below. The six selected tests retain actual source inventory/AST, named ESM, Vite browser-target and both synthetic SQL-closure negatives. Omit only the two tests that require the absent D04 server package and its real declared dependency; their portable portions are replaced by exact manifest comparison above and actual graph below. No source path import alias, no fake private package. Use the existing Web Vite probe unchanged.

```bash
set -euo pipefail
src=32fcfa05913671fb621c0e38122eece009e407ba
basepath=packages/domain/campaign-authority/test
scratch=$(mktemp -d "$PWD/packages/story-interface/.d04-portable-proof.XXXXXX")
trap 'rm -f -- "$scratch/commands.test.mjs" "$scratch/receipts.test.mjs" "$scratch/scene.test.mjs" "$scratch/isolation.test.mjs"; rmdir -- "$scratch"' EXIT
for name in commands receipts scene isolation; do
  case "$name" in
    commands) expected=df339630d0ebfb0408b830104dacb4b74cd94d4c;;
    receipts) expected=626f824c227e5126ce627ee23cc412d9136e2b90;;
    scene) expected=8abddf372e56f9726d00398748b45b0ccc49d7f1;;
    isolation) expected=d896765ad8bb7b861239187756a35d9f63cb2f73;;
  esac
  test "$(git rev-parse "$src:$basepath/$name.test.mjs")" = "$expected"
  git show "$src:$basepath/$name.test.mjs" > "$scratch/$name.test.mjs"
done
python3 - "$scratch/isolation.test.mjs" <<'PYCODE'
import pathlib, sys
p = pathlib.Path(sys.argv[1])
s = p.read_text()
for old, new in [(
  "path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')",
  "path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')"
), (
  "cwd: path.join(root, 'packages/domain/campaign-authority')",
  "cwd: interfaceDir"
)]:
    assert s.count(old) == 1, old
    s = s.replace(old, new, 1)
p.write_text(s)
PYCODE
node --test "$scratch/commands.test.mjs" "$scratch/receipts.test.mjs" "$scratch/scene.test.mjs"
node --test --test-name-pattern='^(portable source and compiled inventory|pure sources import only local|actual Node ESM named import|closed browser-target Vite probe|synthetic .* manifest edge is rejected)' "$scratch/isolation.test.mjs"
```

Require 24/24 original vector tests and six selected isolation tests PASS (report actual selected/skipped counts); exact original source and compiled artifacts. Execute temporary replay in a separate Bash process so EXIT removes exact owned scratch files. Verify removal before actual graph. `node --test scripts/repo-tools/module-graph.test.mjs` (existing negative fixtures) and `pnpm repo:module-graph` after cleanup. Require zero new/affected hard errors, zero new SQL-free closure violation or graph exception; compare normalized diagnostic sets to exact D07 base evidence (03 archive). If baseline evidence not sufficient run on separate clean owned baseline checkout; no primary changes. Report global graph FAIL inherited only when exact hard-error set unchanged (story-engine action-executions.ts:44) and no affected new warning/mismatch. This scoped isolated source join does not waive final global clearance. Record actual proof in existing archived packet; no claims of full D04 P01 or D04 server graph proof on D07.

## T03 route proof

After T02, root cwd:

```bash
pnpm exec turbo run build --filter=@offscreen/story-interface...
node --test packages/story-interface/dist/test/narrative-routes.test.js
pnpm repo:module-graph
```

Require build and route tests PASS, exact permitted eight paths across the Change (five imported source files, route module, route test, manifest), no lockfile/dependency changes, exact preserved imported blobs. Same differential graph predicate as T01, reusing verified baseline evidence. Validate manifest equals pre-Change manifest with exactly `./narrative-campaign` and `./narrative-routes` added; no other keys modified. Test parser and builder independently against literal expectations.

| Case | Expected discriminator |
| --- | --- |
| Seven literal method/target pairs with canonical distinct IDs | Exact id, route parameters, method and caps for both parse and build; no caller-selected caps |
| History none, limit, before, limit&before; collection none, limit, complete cursor, limit&cursor | Literal query order, omitted fields absent, exact UTC colons, limits 1 and 50 and sequences 1 and 2048; exact roundtrip |
| Wrong methods (including POST/HEAD/OPTIONS), missing/wrong prefix, case changes, trailing/duplicate slash, encoded slash/id, fragment, whitespace/control/non-ASCII | Null, no recognized route |
| Uppercase UUID, non-v4/wrong variant, invalid/empty IDs; zero, sign, leading zero, 2049, huge sequence; limits 0/51/huge | Null; builder invalid typed values also null |
| Empty/extra query, unknown/duplicate/out-of-order keys, partial cursor, plus/percent-encoding, extra equals, query on nonpaged route | Null; no normalization |
| Malformed timestamp, non-UTC/offset, impossible date, non-millisecond timestamp, noncanonical cursor key | Null through actual D04 cursor parser |
| Over-256 raw target, valid prefix plus garbage; unsupported route id or invalid builder cursor/limit | Null without accepting truncated/alternate path |

Use actual D04 validators. No claims about raw HTTP/Next behavior, auth, command/receipt correlation, serialization or real domain authority. Those remain explicit successors and native M1 proof. No source test certifies full server P01. Unexpected affected failure stops; no broad suite or graph exception. Global graph clearance mandatory before main integration/activation. Report actual counts; archive and normal join only to D07 Design branch.

## Recorded results (2026-12-02)

Candidate `3c15cc75295ae3ec8782379a015674c1e622add2` on `change/d07-e1-02-closed-routes`; Change base `df2c15560cdcca8e9bbeab53bb38855c6ffc05c9`. D04 fetched ref `implementation/campaign-scene-authority` at `aaa3c966cf13dbc1fe65a39cd98f3014a5718d80` (source join `32fcfa059…` is its ancestor).

**T01 transfer gate**

| Check | Result |
| --- | --- |
| Five source blobs | PASS: `367e5d4b…`, `a9b7ff56…`, `13f5252d…`, `177086cc…`, `52c143da…` equal at the source join, the fetched D04 head and the D07 worktree; target paths were absent |
| Manifest | PASS: parsed JSON equals the base except exactly `./narrative-campaign` added, equal to the D04 export; all other keys, dependencies and `./narrative-wire` unchanged |
| Build `pnpm exec turbo run build --filter=@offscreen/story-interface...` | PASS (6/6) |
| Ten compiled JS/.d.ts SHA-256 vs the portable receipt (blob `bad1895e…`) | PASS: all ten equal |
| Temporary replay (mktemp scratch under `packages/story-interface/`, four test blobs verified, removed on exit and verified absent) | PASS: 24/24 original vector tests; 6/6 selected isolation tests (0 skipped); the two server-package assertions omitted as specified |
| `node --test scripts/repo-tools/module-graph.test.mjs` | PASS 37/37 |

**T03 route gate**

| Check | Result |
| --- | --- |
| `pnpm exec turbo run build --filter=@offscreen/story-interface...` | PASS |
| `node --test packages/story-interface/dist/test/narrative-routes.test.js` | PASS, 9/9 (literal positive and negative vectors, independent of the builder) |
| `pnpm repo:module-graph` (global, after T01 and after T03) | **FAIL — inherited**: sole hard error `forbidden-authority-writer-import` at `packages/story-engine/src/campaign/action-executions.ts:44` |
| Differential non-regression | PASS: both graph runs are identical to each other and to the D07-E1-03 candidate (same hard-error and warning sets, 1382 source edges); no new hard error, SQL-free closure violation or graph exception |

Global graph clearance remains mandatory before D07/D09 main integration and activation; the correction belongs to the story-engine authority-boundary owner. Readiness-deferred M1 (D04 head advanced; frozen join used, blobs equal) and L1 (actual replay counts reported above, not 32) are recorded. Full D04 P01, server graph, DTO correlation, host and native proof NOT RUN.
