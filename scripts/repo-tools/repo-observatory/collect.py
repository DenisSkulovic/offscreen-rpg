#!/usr/bin/env python3
"""Read-only Git tree metadata explorer. Python 3.9+, Git, browser; no packages."""
import argparse
import datetime as dt
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from zoneinfo import ZoneInfo


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--repo', default='.')
    p.add_argument('--ref', default='HEAD')
    p.add_argument('--days', type=int, default=30)
    p.add_argument('--timezone', default='Europe/Vilnius')
    a = p.parse_args()
    if not 1 <= a.days <= 365:
        p.error('--days must be 1–365')
    cwd = Path(a.repo).expanduser().resolve()
    def git(*args):
        return subprocess.check_output(['git', '-C', str(cwd), *args], stderr=subprocess.PIPE, env={**os.environ, 'GIT_OPTIONAL_LOCKS':'0', 'GIT_NO_LAZY_FETCH':'1'})
    def text(*args):
        return git(*args).decode('utf-8','replace').strip()
    root = Path(text('rev-parse','--show-toplevel')).resolve()
    head = text('rev-parse','--verify','--end-of-options',a.ref+'^{commit}')
    branch = text('rev-parse','--abbrev-ref','HEAD')
    # Avoid leaking credentials or remote URLs into a shareable report.
    repo_name = root.name
    output_dir = root / 'out' / 'repo-observatory'
    if output_dir.resolve() != output_dir:
        p.error('output directory must not redirect through a symbolic link')
    stamp = dt.datetime.now(dt.timezone.utc).strftime('%Y%m%d-%H%M%S-%fZ')
    out = output_dir / f'{stamp}-{head[:12]}.html'
    # A report must never land in tracked source or an unignored directory.
    probe = subprocess.run(
        ['git', '-C', str(root), 'check-ignore', '-q', '--',
         str(out.relative_to(root))], capture_output=True,
    )
    if probe.returncode != 0:
        p.error('out/repo-observatory/ is not covered by Git ignore rules')
    tz = ZoneInfo(a.timezone)
    now = dt.datetime.now(tz)
    today = now.date()
    # Read a day before the window for the first visible day’s comparison.
    paths, path_ids, blob_ids, cache, snapshots = [], {}, {}, {}, []
    def tree(sha):
        if sha in cache: return cache[sha]
        records = []
        for item in git('ls-tree','-r','-l','-z',sha).split(b'\0'):
            if not item: continue
            meta, rawpath = item.split(b'\t',1)
            mode, kind, oid, size = meta.split()
            if kind != b'blob': continue # gitlinks/submodules are not file blobs
            # surrogateescape preserves distinctions in unusual non-UTF8 paths.
            path = rawpath.decode('utf-8','surrogateescape')
            if path not in path_ids:
                path_ids[path] = len(paths); paths.append(path)
            if oid not in blob_ids: blob_ids[oid] = len(blob_ids)
            records.append([path_ids[path],int(size),blob_ids[oid],int(mode,8)])
        cache[sha] = records
        return records
    print(f'Repository: {repo_name}\nCheckout: {root}\nBranch: {branch}\nSelected ref: {a.ref} = {head}',file=sys.stderr)
    for offset in range(a.days, -1, -1):
        day = today-dt.timedelta(days=offset)
        end = now if offset == 0 else dt.datetime.combine(day+dt.timedelta(days=1),dt.time.min,tz)-dt.timedelta(seconds=1)
        sha = text('rev-list','--first-parent','-1',f'--before={end.isoformat()}',head)
        # Missing history is unknown, not an empty repository.
        records = tree(sha) if sha else None
        snapshots.append({'day':day.isoformat(),'sha':sha,'files':records,'partial':offset==0})
        print(f'{day}: {sha[:10] or "unavailable"} {len(records) if records is not None else "?"} files',file=sys.stderr)
    data = {'repo':repo_name,'ref':a.ref,'branch':branch,'head':head,'tz':a.timezone,'created':now.isoformat(),'paths':paths,'snapshots':snapshots,'shallow':text('rev-parse','--is-shallow-repository')=='true'}
    # Escape markup delimiters in JSON embedded in HTML. No executable input.
    payload = json.dumps(data,separators=(',',':'),ensure_ascii=True).replace('<','\\u003c').replace('>','\\u003e').replace('&','\\u0026')
    template = Path(__file__).with_name('dashboard.html').read_text(encoding='utf-8')
    if template.count('/*__DATA__*/') != 1 or template.count('/*__UI__*/') != 1:
        raise ValueError('invalid dashboard data marker')
    ui = Path(__file__).with_name('ui.js').read_text(encoding='utf-8')
    ui += '\n' + Path(__file__).with_name('intelligence.js').read_text(encoding='utf-8')
    if '</script' in ui.lower():
        raise ValueError('UI contains an unsafe inline script terminator')
    report = template.replace('/*__UI__*/', ui).replace('/*__DATA__*/', payload)
    output_dir.mkdir(parents=True, exist_ok=True)
    # Write exclusively and publish only a complete report. No existing report is replaced.
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=output_dir,
                                     prefix='.report-', delete=False) as f:
        temp = Path(f.name)
        try:
            f.write(report)
            f.flush()
            os.link(temp, out)
        finally:
            temp.unlink(missing_ok=True)
    print(f'\nReport: {out}\nSize: {out.stat().st_size/1048576:.2f} MiB')


if __name__=='__main__':
    try: main()
    except subprocess.CalledProcessError as exc:
        sys.exit('Git failed: '+exc.stderr.decode('utf-8','replace').strip())
    except (OSError, ValueError) as exc:
        sys.exit(str(exc))
