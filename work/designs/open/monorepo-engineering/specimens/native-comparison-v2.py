#!/usr/bin/env python3
"""Materialize an isolated, synthetic workspace comparison; no install or subprocess.
Run from anywhere. Creates a fresh OS temp directory. Review generated README first.
Native executables have NOT been run by the designer. This is a specimen, not a gate.
"""
import json
import tempfile
from pathlib import Path

root = Path(tempfile.mkdtemp(prefix='mono-d01-v2-'))


def write(path, content):
    p = root / path
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(content, encoding='utf-8')


def obj(path, data):
    write(path, json.dumps(data, indent=2) + '\n')


obj('package.json', {'name': 'mono-d01-scratch', 'private': True, 'type': 'module', 'packageManager': 'pnpm@11.19.0',
    'devDependencies': {'turbo': '2.10.13', 'nx': '24.1.1', '@nx/conformance': '24.1.1', 'dependency-cruiser': '18.9.0', 'typescript': '5.9.3'}})
write('pnpm-workspace.yaml', 'packages:\n  - packages/*\n')
write('.node-version', '24.19.0\n')
write('.gitignore', 'node_modules/\n.nx/\n.turbo/\n*.receipt.json\n**/dist/\n')
obj('turbo.json', {'$schema': 'https://turborepo.dev/schema.json', 'globalDependencies': ['.node-version'],
    'tasks': {'build': {'dependsOn': ['^build'], 'outputs': ['dist/**']}, 'test': {'dependsOn': ['build'], 'outputs': []}},
    'boundaries': {'tags': {'browser': {'dependencies': {'deny': ['node-only']}}, 'workflow': {'dependencies': {'deny': ['node-only']}}}}})
obj('nx.json', {'$schema': './node_modules/nx/schemas/nx-schema.json', 'neverConnectToCloud': True,
    'targetDefaults': {'build': {'dependsOn': ['^build'], 'cache': True, 'inputs': ['default', '^default', '{workspaceRoot}/.node-version'], 'outputs': ['{projectRoot}/dist']},
                       'test': {'dependsOn': ['build'], 'cache': True}},
    'conformance': {'rules': [{'rule': '@nx/conformance/enforce-project-boundaries', 'options': {'depConstraints': [
        {'sourceTag': 'browser', 'notDependOnProjectsWithTags': ['node-only']},
        {'sourceTag': 'workflow', 'notDependOnProjectsWithTags': ['node-only']},
        {'sourceTag': '*', 'onlyDependOnProjectsWithTags': ['*']}]}}]}})


def pkg(name, tags, deps, files, exports=None):
    p = 'packages/' + name
    data = {'name': '@mono/' + name, 'version': '0.0.0', 'private': True, 'type': 'module',
            'dependencies': {'@mono/' + d: 'workspace:*' for d in deps},
            'exports': exports or {'.': './src/index.js'},
            'scripts': {'build': 'node ../../build-fixture.mjs', 'test': 'node --test test/*.test.js'},
            'nx': {'tags': tags}}
    obj(p+'/package.json', data)
    obj(p+'/turbo.json', {'extends': ['//'], 'tags': tags})
    for fn, body in files.items():
        write(p+'/src/'+fn, body+'\n')
    write(p+'/test/smoke.test.js', "import {test} from 'node:test';\nimport assert from 'node:assert/strict';\nimport {readFileSync} from 'node:fs';\ntest('owned build output',()=>assert.ok(readFileSync(new URL('../dist/index.js',import.meta.url),'utf8').length));\n")


pkg('auth', ['mixed'], [], {'index.js': "export {readFileSync as server} from 'node:fs';", 'schemas.js': 'export const schema = "safe";', 'db.js': "export {readFileSync as database} from 'node:fs';"},
    {'.': './src/index.js', './schemas': './src/schemas.js', './db': './src/db.js'})
pkg('provider', ['node-only'], [], {'index.js': "export {readFileSync as provider} from 'node:fs';"})
pkg('bridge', ['mixed'], ['auth','provider'], {'index.js': "export {schema} from '@mono/auth/schemas';"})
pkg('browser', ['browser'], ['bridge','auth'], {'index.js': "export {schema} from '@mono/bridge';"})
pkg('workflow', ['workflow'], ['bridge'], {'index.js': "export {schema} from '@mono/bridge';"})
pkg('unrelated', ['neutral'], [], {'index.js': 'export const independent = true;'})
# A toy build with explicit owned output cleanup; not a production TS build implementation.
write('build-fixture.mjs', "import {rmSync,mkdirSync,cpSync} from 'node:fs';\nrmSync('dist',{recursive:true,force:true});\nmkdirSync('dist',{recursive:true});\ncpSync('src','dist',{recursive:true});\n")
obj('.dependency-cruiser.json', {'forbidden': [
    {'name': 'browser-no-server-closure', 'severity': 'error', 'from': {'path': '^packages/browser/src/'}, 'to': {'path': '^packages/(?:auth/src/(?:index|db)\\.js|provider/src/)', 'reachable': True}},
    {'name': 'workflow-no-server-closure', 'severity': 'error', 'from': {'path': '^packages/workflow/src/'}, 'to': {'path': '^packages/(?:auth/src/(?:index|db)\\.js|provider/src/)', 'reachable': True}},
    {'name': 'no-unresolved', 'severity': 'error', 'from': {}, 'to': {'couldNotResolve': True}}],
    'options': {'combinedDependencies': False, 'enhancedResolveOptions': {'exportsFields': ['exports'], 'conditionNames': ['import','node','default']}}})
write('README.md', '''# MONO-D01 v2 scratch comparison (UNEXECUTED native specimen)

This directory is synthetic; it is not Offscreen and no source, credential, service or paid inference is involved. Pins: Node 24.19.0, pnpm 11.19.0, Turbo 2.10.13, Nx/Conformance 24.1.1, dependency-cruiser 18.9.0. Confirm availability, peer dependencies and support before install. No automatic install, remote cache, Nx Cloud, init/migrate, or repo mutation. Review dependency provenance, lifecycle script policy and registry target. First run requires owner-approved scratch install. Use an isolated disposable environment with no secrets and permitted registry access. Do not copy this lock into Offscreen. A configuration/tool error is NOT a successful negative.

1. `node -v; pnpm -v`; expected exact versions. `pnpm install --ignore-scripts` (only after approval); if native platform loading fails, stop and inspect needed lifecycle scripts, do not bypass safety. Retain generated lock. `pnpm exec turbo --version; pnpm exec nx --version; pnpm exec depcruise --version`. Set `NX_DAEMON=false NX_NO_CLOUD=true NX_ISOLATE_PLUGINS=false TURBO_TELEMETRY_DISABLED=1` for local checks; unset cloud tokens; restrict network after install. Never upload task data. `git init; git add .; git -c user.name=Specimen -c user.email=specimen@example.invalid commit -m baseline`.
2. Positive source: `pnpm exec depcruise --config .dependency-cruiser.json --output-type err packages/browser/src packages/workflow/src packages/bridge/src packages/auth/src packages/provider/src`. Both protected closure rules should pass (if they do not, inspect resolved paths and stop). Save JSON graph with `--output-type json` to a receipt. Assert actual bridge -> auth/schemas file resolution. A source scan alone is not a bundle. `pnpm exec turbo boundaries`; `pnpm exec nx conformance:check`; `pnpm exec nx graph --file=nx.receipt.json`. Record commands, versions, exit and diagnostics. Browser -> bridge -> provider is DECLARED but not actually imported initially: compare how package/project tools classify it, rather than expecting positive for every tool. The example intentionally demonstrates this granularity tension. Record whether each tool evaluates declared or actual edges. A wildcard catch-all must not waive a more specific deny: test it.
3. Mutate only packages/bridge/src/index.js to `export {server} from '@mono/auth';`. Repeat checks: file graph must report named browser/workflow closure violation with chain, even though project edges haven't changed. Next mutate to `export {database} from '@mono/auth/db';`, and then `export {provider} from '@mono/provider';`; record differences. Restore bridge via `git restore -- packages/bridge/src/index.js`. Direct negative: temporarily add provider to browser dependencies and run scratch pnpm install offline with explicit permission; change browser index to export provider. Compare expected direct project and file violation. Restore files and reinstall only in scratch. For deep/undeclared imports, use a missing subpath and `../..` cross-package path; check exact unresolved and boundary diagnostics. Do not treat generic errors as proof. Extend with type-only and literal dynamic imports in a separate TS fixture before selection.
4. Task graph: `pnpm exec turbo run test --filter=@mono/browser --dry=json`; `pnpm exec nx run @mono/browser:test --graph=nx-tasks.receipt.json`; inspect actual task graph and confirm upstream builds. Run cold/warm filtered test with cache disabled remotely; inspect outputs and cache hits. Mutate shared bridge source, inspect both native affected plans with explicit Git refs (including deleted/renamed source, untracked/dirty, invalid base, unrelated project); compare to full task baseline. Delete a generated artifact and verify warm restore; insert orphan dist/test file and verify fresh/cached task cannot report stale success. This toy build proves only its own output policy, not production tsc or Next.
5. Actual Offscreen qualification is a separate required step: isolated committed source with exact repository pnpm/Node/Next 16.3.5/Temporal 1.24.0 versions; real Web schema-positive and root/db/barrel/dynamic negative build; Temporal worker bundle/replay with pure workflow positive and Node/activity/provider transitive negative; real API/Web Dockerfile prune/frozen installs and CI lane parity. No service or migration operation follows from this specimen. Record NOT RUN for unavailable tests. Do not commission construction based on this toy alone.
''')
print(root)
