#!/usr/bin/env python3
"""Read committed session history without writing a shared daily file or index."""
import argparse
import datetime as dt
import re
import subprocess
import sys

ROOT = 'work/sessions/'
LEGACY = re.compile(r'^work/sessions/(\d{4}-\d{2}-\d{2})\.md$')
ENTRY = re.compile(r'^work/sessions/entries/(\d{4}-\d{2}-\d{2})/([a-z0-9]+(?:-[a-z0-9]+)*)--([a-z0-9]+(?:-[a-z0-9]+)*)--([0-9a-f]{32})\.md$')


def git(*args):
    p = subprocess.run(['git', '--literal-pathspecs', *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    if p.returncode:
        raise ValueError(p.stderr.decode('utf-8', 'replace').strip() or 'Git failed')
    return p.stdout


def valid_date(value):
    try:
        return dt.date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def discover(ref):
    """Use one resolved committed tree. Do not mix it with a dirty checkout."""
    sha = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').decode().strip()
    rows = []
    ids = set()
    for row in git('ls-tree', '--full-tree', '-r', '-z', sha, '--', ROOT.rstrip('/')).split(b'\0'):
        if not row:
            continue
        meta, raw = row.split(b'\t', 1)
        path = raw.decode('utf-8', 'strict')
        legacy = LEGACY.fullmatch(path)
        entry = ENTRY.fullmatch(path)
        if not legacy and not entry:
            if path.startswith(ROOT + 'entries/') and path.endswith('.md'):
                raise ValueError('invalid session entry path: ' + path)
            continue
        mode, kind, oid = meta.decode().split()
        if mode != '100644' or kind != 'blob':
            raise ValueError('invalid session entry mode: ' + path)
        day = (legacy or entry).group(1)
        if not valid_date(day):
            raise ValueError('invalid session entry date: ' + path)
        scope = 'legacy' if legacy else entry.group(2)
        if entry:
            identity = entry.group(4)
            if identity in ids:
                raise ValueError('duplicate session entry identity: ' + identity)
            ids.add(identity)
        rows.append((day, bool(entry), path, scope, oid))
    return sha, sorted(rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['list', 'read'])
    parser.add_argument('--ref', default='HEAD', help='committed branch or revision')
    parser.add_argument('--date', help='YYYY-MM-DD; read defaults to latest matching day')
    parser.add_argument('--scope', help='exact entry scope (legacy for original daily files)')
    args = parser.parse_args()
    if args.date and not valid_date(args.date):
        parser.error('date must be YYYY-MM-DD')
    sha, rows = discover(args.ref)
    if args.scope:
        rows = [r for r in rows if r[3] == args.scope]
    if args.date:
        rows = [r for r in rows if r[0] == args.date]
    elif args.action == 'read' and rows:
        latest = rows[-1][0]
        rows = [r for r in rows if r[0] == latest]
    print(f'# Session notes at {sha}\n# Committed history only; deterministic path order, not a causal chronology.')
    if not rows:
        print('No matching committed entries.')
        return
    for day, _, path, scope, oid in rows:
        if args.action == 'list':
            print(f'{day}  {scope}  {path}')
        else:
            text = git('cat-file', 'blob', oid).decode('utf-8', 'strict')
            print(f'\n--- {path} (blob {oid}) ---\n{text}', end='' if text.endswith('\n') else '\n')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError) as exc:
        print('STOP:', exc, file=sys.stderr)
        sys.exit(1)
