#!/usr/bin/env python3
"""One-off MONO design specimen: exact committed inventory + lexical caller leads.
No repo script execution, no filesystem writes (stdout only), no network.
Run in Offscreen checkout: python3 .../mono-d01-static-census.py --ref <SHA> > /tmp/mono-census.json
The receipt is private: inspect before sharing. Not a dependency resolver/deletion oracle.
"""
import argparse
import json
import re
import subprocess
from collections import defaultdict
from pathlib import PurePosixPath


def git(*args):
    return subprocess.check_output(['git', *args])


def collect(ref):
    sha = git('rev-parse', '--verify', ref + '^{commit}').decode().strip()
    rows = []
    for raw in git('ls-tree', '-r', '-l', '-z', sha).split(b'\0'):
        if not raw:
            continue
        meta, name = raw.split(b'\t', 1)
        mode, kind, oid, size = meta.decode().split()
        if kind == 'blob' and mode in ('100644', '100755'):
            rows.append(dict(path=name.decode('utf-8'), sha=oid, bytes=int(size)))
    manifests, scripts, edges = {}, [], []
    by_path = {r['path']: r for r in rows}
    manifest_re = re.compile(r'^(?:package\.json|(?:apps|tools)/[^/]+/package\.json|packages/(?:[^/]+|(?:domain|ai|commerce|platform|foundation|web)/[^/]+)/package\.json)$')
    for row in rows:
        if not manifest_re.fullmatch(row['path']):
            continue
        obj = json.loads(git('cat-file', 'blob', row['sha']))
        manifests[row['path']] = {k: obj.get(k) for k in ('name', 'scripts', 'exports', 'dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies')}
        for name, command in obj.get('scripts', {}).items():
            scripts.append(dict(manifest=row['path'], name=name, command=command))
        for field in ('dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'):
            for name, value in obj.get(field, {}).items():
                if name.startswith('@offscreen/') or str(value).startswith('workspace:'):
                    edges.append(dict(source=obj.get('name'), target=name, field=field, specifier=value))
    tools = [r for r in rows if r['path'].startswith(('tools/', 'scripts/'))]
    # Full and unique basenames are lexical candidates, not proof of actual calls.
    needles = defaultdict(set)
    for row in tools:
        path = row['path']
        needles[path].add('file:' + path)
        base = PurePosixPath(path).name
        if '.' in base and base not in ('README.md', 'package.json', 'tsconfig.json'):
            needles[base].add('file:' + path)
    for script in scripts:
        name = script['name']
        if ':' in name:
            needles[name].add('command:' + script['manifest'] + ':' + name)
    pattern = re.compile('|'.join(re.escape(x) for x in sorted(needles, key=len, reverse=True)))
    refs = defaultdict(list)
    skipped = []
    # Read each tracked blob at most once via cat-file. Never emit matched source lines.
    suffixes = ('.md','.mjs','.cjs','.js','.ts','.tsx','.json','.yaml','.yml','.sh','.py','.ps1','.toml','.html','.tpl','.txt')
    proc = subprocess.Popen(['git', 'cat-file', '--batch'], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    try:
        for row in rows:
            path = row['path']
            if path == 'pnpm-lock.yaml' or not (path.endswith(suffixes) or PurePosixPath(path).name.startswith('Dockerfile')):
                continue
            if row['bytes'] > 2_000_000:
                skipped.append(path)
                continue
            proc.stdin.write((row['sha'] + '\n').encode()); proc.stdin.flush()
            header = proc.stdout.readline().decode().split()
            if len(header) != 3 or header[1] != 'blob' or int(header[2]) != row['bytes']:
                raise RuntimeError('unexpected Git blob response: ' + path)
            raw = proc.stdout.read(int(header[2]))
            if proc.stdout.read(1) != b'\n':
                raise RuntimeError('truncated Git response')
            try:
                text = raw.decode('utf-8')
            except UnicodeDecodeError:
                skipped.append(path)
                continue
            for i, line in enumerate(text.splitlines(), 1):
                for match in pattern.finditer(line):
                    for key in sorted(needles[match.group()]):
                        if key != 'file:' + path:
                            refs[key].append([path, i])
    finally:
        proc.stdin.close()
        proc.wait()
    return dict(ref=sha, root_commands=len(manifests['package.json']['scripts']), nonroot_manifests=len(manifests)-1,
                tool_files=len(tools), tool_bytes=sum(r['bytes'] for r in tools), manifests=manifests,
                scripts=scripts, declared_internal_edges=edges, tools=tools, lexical_callers=dict(refs),
                skipped_text=skipped, limitations=['lexical substring matches include declarations/tests/docs and false positives',
                'no actual indirect execution, computed command, alias or AST resolution proof', 'untracked/dirty state not included'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--ref', default='a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6')
    args = parser.parse_args()
    print(json.dumps(collect(args.ref), indent=2, ensure_ascii=False))
