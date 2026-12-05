#!/usr/bin/env python3
"""Offscreen scoped text handoff engine v2. Linux/WSL, Git, Python 3.9+, Node commit check.

Self-contained deliveries embed a reviewed PAYLOAD below. Edits are exact, unique text
anchors applied to whatever the target branch holds *now*; a moving branch tip is normal
and is not a conflict. Only a real overlap (anchor missing/ambiguous), a conflicting
addition, dirty or staged foreign content in an owned path, or an explicitly pinned
dependency change stops. No dynamic code or shell from the payload; no removals, moves,
binary edits, merge, reset, rebase, stash or force push.
"""
import argparse
import difflib
import fcntl
import hashlib
import os
from pathlib import Path, PurePosixPath
import json
import re
import stat
import subprocess
import sys
import tempfile
import time

PAYLOAD = None  # PACK_PAYLOAD_V1

ORIGINS = {'https://github.com/DenisSkulovic/offscreen-rpg', 'https://github.com/DenisSkulovic/offscreen-rpg.git',
           'git@github.com:DenisSkulovic/offscreen-rpg.git', 'ssh://git@github.com/DenisSkulovic/offscreen-rpg.git'}
VALIDATOR = 'scripts/repo-tools/check-commit-message.mjs'
LEGACY_IGNORED = ('ancestors', 'base_blobs', 'strict')


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def configure(payload):
    global BASE, BRANCH, ADDITIONS, EDITS, DEPS, OWNED, MESSAGE
    require(isinstance(payload, dict), 'missing embedded payload; use --pack PAYLOAD.json OUTPUT.py')
    known = {'version', 'base', 'branch', 'additions', 'edits', 'dependencies', 'message', *LEGACY_IGNORED}
    require(set(payload) <= known, f'unknown payload fields: {sorted(set(payload) - known)}')
    require(payload.get('version') in (1, 2), 'unsupported payload version')
    BASE = payload.get('base') or ''
    BRANCH = payload.get('branch')
    require(isinstance(BRANCH, str) and re.fullmatch(r'[a-z0-9][a-z0-9._/-]*', BRANCH) is not None
            and '..' not in BRANCH and '//' not in BRANCH and not BRANCH.endswith(('/', '.', '.lock')), 'unsupported branch name')
    ADDITIONS = payload.get('additions') or {}
    EDITS = payload.get('edits') or {}
    DEPS = payload.get('dependencies') or {}
    MESSAGE = payload.get('message')
    require(all(isinstance(x, dict) for x in (ADDITIONS, EDITS, DEPS)), 'additions, edits and dependencies must be objects')
    require(not (set(ADDITIONS) & set(EDITS)), 'a path cannot be both added and edited')
    require(all(isinstance(x, str) and re.fullmatch(r'[0-9a-f]{40}', x) for x in DEPS.values()), 'dependency values must be full blob SHAs')
    OWNED = sorted(set(ADDITIONS) | set(EDITS))
    require(OWNED and len(OWNED) <= 1000, 'empty or excessive scope')
    for p in set(OWNED) | set(DEPS):
        require(isinstance(p, str) and re.fullmatch(r'[A-Za-z0-9_.@+()/ -]+', p) is not None and not p.startswith('-')
                and all(x not in ('', '.', '..', '.git') for x in p.split('/')) and not PurePosixPath(p).is_absolute(), f'unsafe path: {p!r}')
    for p, text in ADDITIONS.items():
        require(isinstance(text, str) and text, f'addition must be nonempty text: {p}')
        if not text.endswith('\n'):
            ADDITIONS[p] = text + '\n'
    for p, anchors in EDITS.items():
        require(isinstance(anchors, list) and anchors, f'missing anchors: {p}')
        for pair in anchors:
            require(isinstance(pair, (list, tuple)) and len(pair) == 2 and all(isinstance(x, str) for x in pair)
                    and pair[0] and pair[0] != pair[1], f'invalid anchor pair (old must be nonempty and differ from new): {p}')
    require(isinstance(MESSAGE, str) and MESSAGE.strip(), 'missing commit message')
    MESSAGE = MESSAGE.strip()
    ignored = [k for k in LEGACY_IGNORED if payload.get(k)]
    return ignored


def pack(source, output):
    payload = json.loads(Path(source).read_text(encoding='utf-8'))
    configure(payload)
    original = Path(__file__).read_text(encoding='utf-8')
    marker = 'PAYLOAD = None  # PACK_PAYLOAD_V1\n'
    require(original.count(marker) == 1, 'not an unbundled engine')
    artifact = original.replace(marker, 'PAYLOAD = ' + repr(payload) + '  # PACK_PAYLOAD_V1\n', 1)
    compile(artifact, str(output), 'exec')
    with Path(output).open('x', encoding='utf-8') as f:
        f.write(artifact)
    print('Packed:', output)


def git(cwd, *args, data=None, allowed=(0,), env=None):
    r = subprocess.run(['git', '--literal-pathspecs', '-C', str(cwd), *args], input=data, stdout=subprocess.PIPE,
                       stderr=subprocess.PIPE, env=env)
    if r.returncode not in allowed:
        raise RuntimeError(f"git {' '.join(args[:3])} failed ({r.returncode}): {r.stderr.decode(errors='replace').strip()}")
    return r.stdout


def line(cwd, *args):
    return git(cwd, *args).decode().strip()


def blob(data):
    return hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()


def tree(cwd, rev, path):
    """(mode, oid, bytes) of a committed regular file, or (None, None, None)."""
    raw = git(cwd, 'ls-tree', '-z', rev, '--', path)
    if not raw:
        return None, None, None
    rows = raw.rstrip(b'\0').split(b'\0')
    require(len(rows) == 1, f'ambiguous tree entry: {path}')
    meta, name = rows[0].split(b'\t', 1)
    mode, kind, oid = meta.decode().split()
    require(name.decode() == path and mode in ('100644', '100755') and kind == 'blob', f'not a regular file: {path}')
    return mode, oid, git(cwd, 'cat-file', 'blob', oid)


def index(cwd, path):
    raw = git(cwd, 'ls-files', '--stage', '-z', '--', path)
    if not raw:
        return None
    rows = raw.rstrip(b'\0').split(b'\0')
    require(len(rows) == 1, f'unmerged/ambiguous index entry: {path}')
    meta, name = rows[0].split(b'\t', 1)
    mode, oid, stage = meta.decode().split()
    require(name.decode() == path and stage == '0' and mode in ('100644', '100755'), f'unexpected index entry: {path}')
    return oid


def local_file(cwd, path):
    p = cwd / path
    for parent in p.parents:
        if parent == cwd:
            break
        require(not os.path.lexists(parent) or (parent.is_dir() and not parent.is_symlink()), f'unsafe parent: {parent}')
    if not os.path.lexists(p):
        return None
    require(stat.S_ISREG(p.lstat().st_mode), f'not a regular file: {path}')
    return p.read_bytes()


def target(start):
    require(not any(os.environ.get(k) for k in ('GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR')),
            'Git environment redirects custody; unset GIT_DIR/GIT_WORK_TREE/GIT_INDEX_FILE')
    root = Path(line(start, 'rev-parse', '--show-toplevel')).resolve()
    common = Path(line(root, 'rev-parse', '--path-format=absolute', '--git-common-dir')).resolve()
    url = line(root, 'remote', 'get-url', '--push', 'origin')
    require(url in ORIGINS, f'unexpected origin: {url}')
    matches = []
    for record in git(root, 'worktree', 'list', '--porcelain', '-z').split(b'\0\0'):
        fields = record.strip(b'\0').split(b'\0')
        if b'branch refs/heads/' + BRANCH.encode() in fields:
            matches += [Path(os.fsdecode(v[9:])).resolve() for v in fields if v.startswith(b'worktree ')]
    require(len(matches) == 1, f'expected exactly one checkout of {BRANCH}; found {[str(m) for m in matches] or "none"}')
    return matches[0], common


def check_target(cwd):
    require(line(cwd, 'symbolic-ref', '--quiet', '--short', 'HEAD') == BRANCH, f'target checkout is no longer on {BRANCH}')
    for name in ('MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply'):
        require(not Path(line(cwd, 'rev-parse', '--path-format=absolute', '--git-path', name)).exists(), f'in-progress Git operation: {name}')
    return line(cwd, 'rev-parse', 'HEAD')


def apply_anchors(path, text, anchors):
    for i, (old, new) in enumerate(anchors, 1):
        if new and text.count(new) == 1 and text.replace(new, '', 1).count(old) == 0:
            continue  # already applied (also when new contains old)
        if text.count(old) == 1:
            text = text.replace(old, new, 1)
        elif text.count(old) == 0:
            raise RuntimeError(f'{path}: anchor {i} not found in current file (someone changed this exact text); first line: {old.splitlines()[0][:80]!r}')
        else:
            raise RuntimeError(f'{path}: anchor {i} occurs {text.count(old)} times; needs more surrounding text to be unique')
    return text


def desired(path, before):
    if path in ADDITIONS:
        new = ADDITIONS[path].encode()
        require(before is None or before == new, f'{path}: already exists with different content')
        return new
    require(before is not None, f'{path}: file to edit does not exist on {BRANCH}')
    result = apply_anchors(path, before.decode('utf-8'), EDITS[path]).encode()
    return result if result.endswith(b'\n') else result + b'\n'


def check_dependencies(cwd, rev):
    for path, sha in DEPS.items():
        require(tree(cwd, rev, path)[1] == sha, f'pinned dependency changed: {path}; the edit was reviewed against another version')


def plan(cwd, head):
    """Map owned path -> (before, disk, want) against the local HEAD and worktree."""
    check_dependencies(cwd, head)
    result = {}
    for path in OWNED:
        _, oid, before = tree(cwd, head, path)
        want = desired(path, before)
        disk = local_file(cwd, path)
        require(disk in (before, want), f'{path}: has uncommitted local changes that are not this handoff; commit or discard them first')
        require(index(cwd, path) in (oid, blob(want)), f'{path}: has unrelated staged changes')
        result[path] = (before, disk, want)
    return result


def validate(cwd, changes):
    for path, (_, _, want) in changes.items():
        require(b'\0' not in want, f'NUL in text: {path}')
        want.decode('utf-8', errors='strict')
        if path.endswith('.py'):
            compile(want, path, 'exec')
        if path.endswith('.json'):
            json.loads(want)
    if (cwd / VALIDATOR).is_file():
        with tempfile.TemporaryDirectory(prefix='handoff-msg-') as td:
            msg = Path(td) / 'message.txt'
            msg.write_text(MESSAGE + '\n', encoding='utf-8')
            r = subprocess.run(['node', str(cwd / VALIDATOR), str(msg)], cwd=cwd, timeout=30)
            require(r.returncode == 0, 'commit message rejected by repository policy (see above)')
    print('PASS: UTF-8 text, Python/JSON syntax and commit-message policy. Behavioral checks are separate.')


def preview(changes):
    for path, (before, disk, want) in changes.items():
        if disk == want:
            print('ALREADY APPLIED', path)
            continue
        a = (disk or b'').decode().splitlines()
        b = want.decode().splitlines()
        diff = list(difflib.unified_diff(a, b, lineterm=''))[2:]
        print('ADD' if before is None else 'EDIT', path, f'(+{sum(l.startswith("+") for l in diff)} -{sum(l.startswith("-") for l in diff)})')


def write_file(cwd, path, data):
    p = cwd / path
    if data is None:
        p.unlink()
        return
    p.parent.mkdir(parents=True, exist_ok=True)
    local_file(cwd, path)
    mode = p.stat().st_mode & 0o777 if p.exists() else 0o644
    with tempfile.NamedTemporaryFile(dir=p.parent, prefix='.handoff-', delete=False) as t:
        tmp = Path(t.name)
        t.write(data)
    try:
        os.chmod(tmp, mode)
        os.replace(tmp, p)
    finally:
        if tmp.exists():
            tmp.unlink()


def fetch_remote(cwd):
    git(cwd, 'fetch', '--quiet', 'origin', f'+refs/heads/{BRANCH}:refs/remotes/origin/{BRANCH}')
    return line(cwd, 'rev-parse', f'refs/remotes/origin/{BRANCH}')


def build_commit(cwd, parent):
    """Apply the same guarded anchors to the remote tip and create a commit on it (no worktree change)."""
    check_dependencies(cwd, parent)
    entries = []
    for path in OWNED:
        mode, oid, before = tree(cwd, parent, path)
        want = desired(path, before)
        if want != before:
            new = git(cwd, 'hash-object', '-w', '--stdin', data=want).decode().strip()
            entries.append(f'{mode or "100644"} {new}\t{path}')
    if not entries:
        return None
    with tempfile.TemporaryDirectory(prefix='handoff-index-') as td:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(td) / 'index'))
        git(cwd, 'read-tree', parent, env=env)
        git(cwd, 'update-index', '--index-info', data=('\n'.join(entries) + '\n').encode(), env=env)
        tree_id = git(cwd, 'write-tree', env=env).decode().strip()
    return git(cwd, 'commit-tree', tree_id, '-p', parent, data=(MESSAGE + '\n').encode()).decode().strip()


def sync_local(cwd, head, commit, changes):
    """Fast-forward the local branch to the published commit, keeping unrelated local work."""
    if head == commit:
        return True
    if subprocess.run(['git', '-C', str(cwd), 'merge-base', '--is-ancestor', head, commit]).returncode != 0:
        return False
    # Git refuses to fast-forward over modified files even when identical, so hand the
    # owned paths back to their committed state first and restore them if Git refuses.
    for path, (before, _, _) in changes.items():
        write_file(cwd, path, before)
    r = subprocess.run(['git', '-C', str(cwd), 'merge', '--ff-only', '--quiet', commit], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode != 0:
        for path, (_, _, want) in changes.items():
            write_file(cwd, path, want)
        return False
    return True


def run(cwd, mode):
    head = check_target(cwd)
    changes = plan(cwd, head)
    print('Target:', BRANCH, head, '\nCheckout:', cwd, flush=True)
    if BASE and BASE != head:
        print('Prepared from', BASE[:12], '- the branch has moved since; anchors were matched against the current tip.')
    preview(changes)
    validate(cwd, changes)
    if mode == 'apply':
        for path, (_, disk, want) in changes.items():
            if disk != want:
                require(local_file(cwd, path) == disk, f'{path}: changed while validating')
                write_file(cwd, path, want)
        print(git(cwd, 'status', '--short', '--', *OWNED).decode(), end='')
        print('Applied; nothing committed or pushed. Review with: git diff -- <paths above>')
        return
    require(all(disk == want for _, disk, want in changes.values()), 'apply first; the expected result is not in the worktree')
    print('\nCommit message:\n' + '\n'.join('  ' + l for l in MESSAGE.splitlines()) + '\n')
    for attempt in range(5):
        remote = fetch_remote(cwd)
        commit = build_commit(cwd, remote)
        if commit is None:
            print(f'Already published on origin/{BRANCH}:', remote)
            commit = remote
            break
        r = subprocess.run(['git', '-C', str(cwd), 'push', '--quiet', 'origin', f'{commit}:refs/heads/{BRANCH}'],
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        if r.returncode == 0:
            print('Published:', commit, f'(on top of origin/{BRANCH} {remote[:12]})')
            break
        print('Remote moved during push; retrying on the new tip.', file=sys.stderr)
        time.sleep(1 + attempt)
    else:
        raise RuntimeError('push kept being rejected; nothing was force-pushed, local work is intact')
    fetch_remote(cwd)
    if sync_local(cwd, head, commit, changes):
        print(f'Local {BRANCH} is now at', line(cwd, 'rev-parse', 'HEAD'))
    else:
        print(f'Published, but local {BRANCH} could not fast-forward (unrelated local changes overlap newer commits).\n'
              f'Your applied edits are still in the worktree; run `git pull --ff-only` there once those are settled.')


def main():
    ignored = configure(PAYLOAD)
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--apply', action='store_true', help='check and write the edits; no commit')
    group.add_argument('--publish', action='store_true', help='commit the applied edits on the current remote tip and push')
    parser.add_argument('legacy', nargs=argparse.REMAINDER, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if ignored:
        print('Note: ignoring legacy payload fields', ', '.join(ignored))
    cwd, common = target(Path.cwd())
    lockdir = common / 'offscreen-joins'
    lockdir.mkdir(exist_ok=True)
    require(lockdir.is_dir() and not lockdir.is_symlink(), 'unsafe join-lock directory')
    lock = lockdir / (re.sub(r'[^A-Za-z0-9._-]', '_', BRANCH) + '.lock')
    fd = os.open(lock, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    try:
        end = time.monotonic() + 120
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                require(time.monotonic() < end, 'another join on this branch is holding the lock; nothing changed, retry shortly')
                time.sleep(.2)
        run(cwd, 'apply' if args.apply else 'publish')
    finally:
        os.close(fd)


if __name__ == '__main__':
    try:
        if len(sys.argv) == 4 and sys.argv[1] == '--pack':
            pack(sys.argv[2], sys.argv[3])
        else:
            main()
    except (RuntimeError, ValueError, OSError, subprocess.SubprocessError) as e:
        print('STOP:', e, file=sys.stderr)
        sys.exit(1)
