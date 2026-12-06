#!/usr/bin/env python3
"""Owner-operated MONO-D01 investigation: scratch install and native observations.
No repo edits, Git fetch/push, services, provider calls, or cloud cache. Linux/WSL.
Only the public-registry install uses network. Native commands use a separate netns.
The receipt records observations, NOT automatic architecture acceptance.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import zipfile

BASE = 'cb38bcaeab1b45b0cb7bf0fe8f1fda319d21efaf'
DOSSIER = 'work/designs/open/monorepo-engineering/specimens/'
PINS = {'native-comparison-v2.py': '69c5bc75771025fdf497db574803e4ba0700714a',
        'static-census-v2.py': 'e27877189efec1723abb241902963321b7098e8d'}
ORIGINS = {'https://github.com/DenisSkulovic/offscreen-rpg', 'https://github.com/DenisSkulovic/offscreen-rpg.git',
           'git@github.com:DenisSkulovic/offscreen-rpg.git', 'ssh://git@github.com/DenisSkulovic/offscreen-rpg.git'}


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def read_git(cwd, *args):
    return subprocess.check_output(['git', '-C', str(cwd), *args], stderr=subprocess.PIPE)


def git_blob(data):
    return hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--install', action='store_true', help='Authorize exact-pinned public npm scratch install, scripts disabled.')
    args = parser.parse_args()
    require(args.install, 'Use --install to explicitly approve the isolated public-registry download.')
    require(sys.platform.startswith('linux'), 'Run under Linux/WSL.')
    require(not any(os.environ.get(k) for k in ('GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR')), 'Redirected Git environment; refuse.')
    repo = Path(read_git(Path.cwd(), 'rev-parse', '--show-toplevel').decode().strip()).resolve()
    require(read_git(repo, 'remote', 'get-url', 'origin').decode().strip() in ORIGINS, 'Unexpected repository origin.')
    head = read_git(repo, 'rev-parse', 'HEAD').decode().strip()
    require(read_git(repo, 'symbolic-ref', '--short', 'HEAD').decode().strip() == 'main', 'Run from the main checkout, no branch switch performed.')
    require(subprocess.run(['git','-C',str(repo),'merge-base','--is-ancestor',BASE,head]).returncode == 0, 'Published checkpoint not in local main history.')
    sources = {}
    for name, expected in PINS.items():
        data = read_git(repo, 'show', BASE + ':' + DOSSIER + name)
        require(git_blob(data) == expected, 'Specimen blob differs: ' + name)
        sources[name] = data
    scratch = Path(tempfile.mkdtemp(prefix='mono-d01-proof-')).resolve()
    require(not scratch.is_relative_to(repo), 'Scratch directory must be outside repository.')
    logs = scratch / 'receipt'; logs.mkdir()
    for name in ('home','tmp','cache','config','data','state','store'):
        (scratch / name).mkdir()
    env = {'PATH': os.environ['PATH'], 'HOME': str(scratch/'home'), 'TMPDIR': str(scratch/'tmp'),
           'XDG_CACHE_HOME': str(scratch/'cache'), 'XDG_CONFIG_HOME': str(scratch/'config'),
           'XDG_DATA_HOME': str(scratch/'data'), 'XDG_STATE_HOME': str(scratch/'state'),
           'LANG':'C.UTF-8','LC_ALL':'C.UTF-8','CI':'true','NO_COLOR':'1','FORCE_COLOR':'0',
           'GIT_CONFIG_NOSYSTEM':'1','GIT_CONFIG_GLOBAL':'/dev/null','GIT_TERMINAL_PROMPT':'0',
           'npm_config_userconfig':'/dev/null','npm_config_globalconfig':'/dev/null',
           'npm_config_registry':'https://registry.npmjs.org/',
           'NX_DAEMON':'false','NX_NO_CLOUD':'true','NX_ISOLATE_PLUGINS':'false',
           'NX_TASKS_RUNNER_DYNAMIC_OUTPUT':'false','TURBO_TELEMETRY_DISABLED':'1'}
    net = ['unshare','--user','--map-root-user','--net','--']
    receipt = {'checkpoint': BASE, 'local_main': head, 'specimen_blobs': PINS,
               'standing':'native observations only; no production qualification',
               'network':'public registry scratch install only; native tools in isolated network namespace',
               'commands':[], 'output_observations':[], 'blocker':None}
    print('Scratch:', scratch, flush=True)
    print('Local main:', head, flush=True)

    def save():
        (logs/'summary.json').write_text(json.dumps(receipt, indent=2)+'\n')

    def run(label, argv, cwd, *, online=False, timeout=90, extra=None):
        e = dict(env, **(extra or {}))
        if not online:
            e['COREPACK_ENABLE_NETWORK'] = '0'
        cmd = argv if online else net + argv
        start = time.monotonic()
        code = None
        err = None
        with (logs/(label+'.stdout')).open('wb') as out, (logs/(label+'.stderr')).open('wb') as stderr:
            try:
                code = subprocess.run(cmd, cwd=cwd, env=e, stdin=subprocess.DEVNULL, stdout=out, stderr=stderr, timeout=timeout).returncode
            except (OSError, subprocess.TimeoutExpired) as exc:
                err = str(exc)
        rec = {'label':label,'argv':argv,'network_allowed':online,'exit':code,'error':err,'seconds':round(time.monotonic()-start,3)}
        receipt['commands'].append(rec); save()
        print(f'{label}: exit={code}' + (' ('+err+')' if err else ''), flush=True)
        return code

    def output(label):
        return (logs/(label+'.stdout')).read_text(errors='replace')

    def record(label, value):
        receipt['output_observations'].append({'label':label, 'value':value}); save()

    def require_success(label, argv, cwd, **kw):
        require(run(label,argv,cwd,**kw) == 0, label+' failed; see receipt.')

    try:
        require_success('netns-preflight',['true'],scratch)
        # Execute only the two specifically reviewed, blob-verified design specimens.
        for name,data in sources.items():
            (scratch/name).write_bytes(data)
        require_success('materialize',[sys.executable,str(scratch/'native-comparison-v2.py')],scratch)
        root = Path(output('materialize').strip()).resolve()
        require(root.parent == scratch/'tmp' and root.name.startswith('mono-d01-v2-') and (root/'package.json').is_file(), 'Unexpected generated workspace.')
        # Read-only committed census; independently useful even if install fails.
        run('static-census',[sys.executable,str(scratch/'static-census-v2.py'),'--ref',head],repo,timeout=180)
        if (logs/'static-census.stdout').stat().st_size:
            try:
                census=json.loads(output('static-census'))
                record('census-counts',{k:census[k] for k in ('ref','root_commands','nonroot_manifests','tool_files','tool_bytes')})
            except (ValueError, KeyError):
                record('census-counts','unavailable; see raw log')
        require_success('node-version',['node','--version'],root)
        require(output('node-version').strip() == 'v24.19.0','Expected Node v24.19.0.')
        require_success('pnpm-version',['pnpm','--version'],root)
        require(output('pnpm-version').strip() == '11.19.0','Expected pnpm 11.19.0.')
        require_success('scratch-install',['pnpm','install','--ignore-scripts','--registry=https://registry.npmjs.org/','--store-dir',str(scratch/'store')],root,online=True,timeout=300)
        shutil.copyfile(root/'pnpm-lock.yaml',logs/'synthetic-pnpm-lock.yaml')
        for tool, version in [('turbo','2.10.13'),('nx','24.1.1'),('depcruise','18.9.0')]:
            require_success(tool+'-version',['pnpm','exec',tool,'--version'],root)
            require(version in output(tool+'-version'), 'Unexpected '+tool+' version.')
        require_success('git-init',['git','init','-b','main'],root)
        require_success('git-add',['git','add','--all'],root)
        require_success('git-baseline',['git','-c','core.hooksPath=/dev/null','-c','commit.gpgSign=false','-c','user.name=MONO specimen','-c','user.email=specimen@example.invalid','commit','-m','synthetic baseline'],root)
        require_success('git-ref',['git','rev-parse','HEAD'],root)
        base=output('git-ref').strip()
        tools=['pnpm','exec']
        dep=tools+['depcruise','--config','.dependency-cruiser.json']
        scan=['packages/browser/src','packages/workflow/src','packages/bridge/src','packages/auth/src','packages/provider/src']
        turbo=tools+['turbo']; nx=tools+['nx']
        bridge=root/'packages/bridge/src/index.js'
        original=bridge.read_text()

        def boundary(label):
            run(label+'-file',dep+['--output-type','err']+scan,root)
            run(label+'-turbo',turbo+['boundaries'],root)
            run(label+'-nx',nx+['conformance:check'],root)

        # A nonzero exit is not adjudicated here. Capture exact diagnostics and resolved graph.
        boundary('safe-schema')
        run('safe-file-graph',dep+['--output-type','json']+scan,root)
        run('safe-nx-graph',nx+['graph','--file='+str(logs/'nx-project-graph.json')],root)
        for label, src in [('server-root',"export {server} from '@mono/auth';\n"),
                           ('server-db',"export {database} from '@mono/auth/db';\n"),
                           ('provider-transitive',"export {provider} from '@mono/provider';\n"),
                           ('dynamic-provider',"export const load = () => import('@mono/provider');\n")]:
            bridge.write_text(src)
            boundary(label)
        bridge.write_text(original)
        browser=root/'packages/browser/src/index.js'; browser_original=browser.read_text()
        for label,src in [('direct-server-root',"export {server} from '@mono/auth';\n"),
                          ('private-subpath',"export {schema} from '@mono/auth/src/schemas.js';\n"),
                          ('relative-cross-package',"export {schema} from '../../auth/src/schemas.js';\n"),
                          ('undeclared-provider',"export {provider} from '@mono/provider';\n")]:
            browser.write_text(src); boundary(label)
        browser.write_text(browser_original)
        # Direct tagged project denial with existing declared imports: classifying the whole auth
        # package as node-only intentionally creates a coarse false positive for safe schemas.
        auth_manifest=root/'packages/auth/package.json'; auth_turbo=root/'packages/auth/turbo.json'
        am,at=auth_manifest.read_bytes(),auth_turbo.read_bytes()
        a=json.loads(am); a['nx']['tags']=['node-only']; auth_manifest.write_text(json.dumps(a,indent=2)+'\n')
        a=json.loads(at); a['tags']=['node-only']; auth_turbo.write_text(json.dumps(a,indent=2)+'\n')
        boundary('mixed-package-tagged-node-only')
        auth_manifest.write_bytes(am); auth_turbo.write_bytes(at)
        run('turbo-test-plan',turbo+['run','test','--filter=@mono/browser','--dry=json'],root)
        run('nx-test-plan',nx+['run','@mono/browser:test','--graph='+str(logs/'nx-task-graph.json')],root)
        # Cache restore observation: do not infer production semantics from synthetic copy task.
        for name, command, test in [('turbo',turbo+['run','build','--filter=@mono/browser','--cache=local:rw'],turbo+['run','test','--filter=@mono/browser','--cache=local:rw']),
                                    ('nx',nx+['run','@mono/browser:build'],nx+['run','@mono/browser:test'])]:
            for path in (root/'packages').glob('*/dist'):
                require(path.parent.parent == root/'packages' and not path.is_symlink(),'Unexpected dist location.')
                shutil.rmtree(path)
            code=run(name+'-cold-build',command,root)
            dist=root/'packages/browser/dist'; target=dist/'index.js'
            if code != 0 or not target.is_file():
                record(name+'-cache','cold build did not create expected output; warm observation not run')
                continue
            expected=hashlib.sha256(target.read_bytes()).hexdigest()
            target.unlink(); orphan=dist/'orphan.js'; orphan.write_text('export const stale = true;\n')
            run(name+'-warm-restore',command,root)
            record(name+'-cache',{'expected_sha256':expected,'restored_sha256':hashlib.sha256(target.read_bytes()).hexdigest() if target.is_file() else None,'orphan_survived':orphan.exists()})
            run(name+'-test',test,root)
        # Affected graph comparison for dirty, committed, deleted, untracked, invalid-ref.
        def affected(label, b, h=None, explicit=None):
            t_extra={'TURBO_SCM_BASE':b,'TURBO_SCM_HEAD':h or 'HEAD'}
            run(label+'-turbo-affected',turbo+['run','test','--affected','--dry=json'],root,extra=t_extra)
            cmd=nx+['show','projects','--affected','--base='+b]
            if h: cmd+=['--head='+h]
            if explicit: cmd+=explicit
            run(label+'-nx-affected',cmd,root)
        affected('clean',base,base)
        bridge.write_text(original+'// changed source\n')
        affected('dirty',base)
        affected('dirty-nx-explicit',base,explicit=['--uncommitted'])
        require_success('git-stage-bridge',['git','add','packages/bridge/src/index.js'],root)
        require_success('git-commit-bridge',['git','-c','core.hooksPath=/dev/null','-c','commit.gpgSign=false','-c','user.name=MONO specimen','-c','user.email=specimen@example.invalid','commit','-m','bridge mutation'],root)
        require_success('git-mutated-ref',['git','rev-parse','HEAD'],root)
        changed=output('git-mutated-ref').strip(); affected('committed',base,changed)
        untracked=root/'packages/bridge/src/new.js'; untracked.write_text('export const newLeaf = true;\n'); affected('untracked',changed); untracked.unlink()
        bridge.unlink(); affected('deleted',changed); bridge.write_text(original+'// changed source\n')
        affected('missing-ref','mono-ref-does-not-exist',changed)
        record('completion','All scheduled observations attempted; inspect diagnostics, no automatic PASS classification.')
    except (RuntimeError, OSError, ValueError, subprocess.SubprocessError) as exc:
        receipt['blocker']=str(exc)
        print('STOP:',exc,flush=True)
    finally:
        save()
        # Report outside checkout, adjacent to downloaded runner. No overwrite; no automatic upload.
        out_dir=Path(__file__).resolve().parent
        require(not out_dir.is_relative_to(repo),'Place runner outside the repository before collecting a receipt.')
        archive=out_dir/(scratch.name+'.zip')
        with zipfile.ZipFile(archive,'x',compression=zipfile.ZIP_DEFLATED) as z:
            for p in sorted(logs.iterdir()):
                if p.is_file(): z.write(p,p.name)
        print('\nRECEIPT:',archive,flush=True)
        print('Scratch retained for inspection:',scratch,flush=True)
        print('Attach the ZIP to ChatGPT after reviewing it. No repository files changed by this runner.',flush=True)
    return 1 if receipt['blocker'] else 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (RuntimeError,OSError,subprocess.SubprocessError) as exc:
        print('STOP:',exc,file=sys.stderr);sys.exit(1)
