#!/usr/bin/env python3
"""MONO-D01: isolated native task/ESLint specimen. No repository edits/install.
Run from the primary main checkout. Receipt is written beside this script.
Only an isolated temporary Git repository, local workspace links and synthetic
JS tasks are used. No database, provider, registry dependency, remote cache,
production task, secret or network-dependent proof is required.
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

BASE = 'fc4c013ab2b8d8c11ea7bca22aef848a68912ba3'
PINS = {'node':'v24.19.0','pnpm':'11.19.0','turbo':'2.10.13','eslint':'v10.10.0'}
SOURCE_PATHS = ('package.json','pnpm-workspace.yaml','turbo.json','pnpm-lock.yaml',
                '.node-version','apps/web/package.json','packages/web/authn/package.json',
                'packages/platform/authn/package.json','packages/foundation/config/package.json')
REPORT = {'specimen':'MONO-D01 native task and direct-import proof v1','design_base':BASE,
          'results':[], 'commands':[]}

def git_read(*args, cwd=None):
    p = subprocess.run(['git', *args], cwd=cwd, text=True, capture_output=True, timeout=20)
    if p.returncode: raise RuntimeError('git ' + ' '.join(args) + ': ' + p.stderr.strip())
    return p.stdout.strip()

def note(name, status, **details):
    REPORT['results'].append(dict(name=name,status=status,**details))
    print(f'{status}: {name}', flush=True)

def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(data, encoding='utf-8')

def jwrite(path, data):
    write(path,json.dumps(data,indent=2)+'\n')

def preflight():
    root = Path(git_read('rev-parse','--show-toplevel')).resolve()
    if Path.cwd().resolve()!=root or git_read('symbolic-ref','--short','HEAD',cwd=root)!='main':
        raise RuntimeError('Run at the primary repository root on main.')
    origin=git_read('remote','get-url','origin',cwd=root).removesuffix('.git').rstrip('/')
    if origin not in ('https://github.com/DenisSkulovic/offscreen-rpg','git@github.com:DenisSkulovic/offscreen-rpg','ssh://git@github.com/DenisSkulovic/offscreen-rpg'):
        raise RuntimeError('Unexpected origin; refusing.')
    git_read('merge-base','--is-ancestor',BASE,'HEAD',cwd=root)
    REPORT['head']=git_read('rev-parse','HEAD',cwd=root)
    for path in SOURCE_PATHS:
        expected=git_read('rev-parse',f'{BASE}:{path}',cwd=root)
        actual=git_read('rev-parse',f'HEAD:{path}',cwd=root)
        if actual!=expected or git_read('status','--porcelain','--',path,cwd=root):
            raise RuntimeError(f'Relevant toolchain/source changed: {path}. Revalidate specimen before running.')
    REPORT['verified_source_paths']=list(SOURCE_PATHS)
    return root

def fixture(root):
    jwrite(root/'package.json',{'name':'mono-proof','private':True,'packageManager':'pnpm@11.19.0'})
    write(root/'pnpm-workspace.yaml','packages:\n  - apps/*\n  - packages/*\n')
    write(root/'.gitignore','node_modules/\n.turbo/\ndist/\n')
    write(root/'.node-version','24.19.0\n')
    # Actual topology analogue: compiled AuthN, source-consumed AuthN-Web, shared buildless config.
    def package(path,name,scripts=None,dependencies=None,dev=None,exports=None):
        data={'name':name,'version':'0.0.0','private':True,'type':'module'}
        if scripts: data['scripts']=scripts
        if dependencies: data['dependencies']=dependencies
        if dev: data['devDependencies']=dev
        if exports: data['exports']=exports
        jwrite(root/path/'package.json',data)
    config={'@mono/config':'workspace:*'}
    auth={'@mono/authn':'workspace:*'}
    tasks={'build':'node build.mjs','test':'node test.mjs','typecheck':'node test.mjs'}
    package('packages/config','@mono/config',exports={'.':'./settings.mjs'})
    write(root/'packages/config/settings.mjs','export const setting = "config-v1";\n')
    package('packages/authn','@mono/authn',tasks,dev=config,exports={'.':'./dist/index.mjs','./schemas':'./dist/schemas.mjs'})
    write(root/'packages/authn/src/index.mjs','export const secret = "server";\n')
    write(root/'packages/authn/src/schemas.mjs','export const schema = "schema-v1";\n')
    write(root/'packages/authn/build.mjs',"import {mkdirSync,copyFileSync} from 'node:fs';\nmkdirSync('dist',{recursive:true});\nfor(const f of ['index.mjs','schemas.mjs'])copyFileSync('src/'+f,'dist/'+f);\nconsole.log('EXECUTED compiled build');\n")
    write(root/'packages/authn/test.mjs',"import {schema} from './dist/schemas.mjs'; if(!schema)throw Error('missing schema'); console.log('EXECUTED compiled test');\n")
    package('packages/authn-web','@mono/authn-web',{'test':'node test.mjs','typecheck':'node test.mjs'},auth,config,{'.':'./index.mjs'})
    write(root/'packages/authn-web/index.mjs',"import {schema} from '@mono/authn/schemas'; export const label = schema+':ui-v1';\n")
    write(root/'packages/authn-web/test.mjs',"import {label} from './index.mjs'; if(!label)throw Error('missing label'); console.log('EXECUTED UI test');\n")
    package('apps/web','@mono/web',tasks,{**auth,'@mono/authn-web':'workspace:*'},config)
    write(root/'apps/web/build.mjs',"import {mkdirSync,writeFileSync} from 'node:fs'; import {label} from '@mono/authn-web'; import {setting} from '@mono/config'; mkdirSync('dist',{recursive:true}); writeFileSync('dist/result.txt',label+':'+setting); console.log('EXECUTED web build');\n")
    write(root/'apps/web/test.mjs',"import {label} from '@mono/authn-web'; import {setting} from '@mono/config'; if(!label||!setting)throw Error('missing input'); console.log('EXECUTED web test');\n")
    package('apps/other','@mono/other',{'test':'node test.mjs'})
    write(root/'apps/other/test.mjs',"console.log('EXECUTED unrelated test');\n")
    old={'tasks':{'build':{'dependsOn':['^build'],'outputs':['dist/**']},'test':{'dependsOn':['build'],'outputs':[]},'typecheck':{'dependsOn':['^build'],'outputs':[]}}}
    target={'globalDependencies':['.node-version'],'tasks':{'transit':{'dependsOn':['^transit']},'build':{'dependsOn':['^build','transit'],'outputs':['dist/**']},'test':{'dependsOn':['^build','transit'],'outputs':[]},'typecheck':{'dependsOn':['^build','transit'],'outputs':[]},'@mono/authn#test':{'dependsOn':['build','transit'],'outputs':[]}}}
    jwrite(root/'turbo.json',old)
    return old,target

class Run:
    def __init__(self,root,repo):
        self.root=root
        home=root.parent/'home'; home.mkdir()
        # Do not inherit auth tokens, provider configuration, DB URLs, user Git hooks,
        # remote cache credentials, or arbitrary Node preloads.
        self.env={'PATH':os.environ['PATH'],'HOME':str(home),'XDG_CONFIG_HOME':str(home/'config'),
                  'XDG_CACHE_HOME':str(home/'cache'),'XDG_DATA_HOME':str(home/'data'),
                  'GIT_CONFIG_NOSYSTEM':'1','GIT_CONFIG_GLOBAL':'/dev/null','CI':'true',
                  'COREPACK_ENABLE_NETWORK':'0','COREPACK_ENABLE_AUTO_PIN':'0',
                  'DO_NOT_TRACK':'1','TURBO_TELEMETRY_DISABLED':'1','NO_COLOR':'1',
                  'npm_config_registry':'http://127.0.0.1:9', 'npm_config_offline':'true',
                  'npm_config_update_notifier':'false','npm_config_ignore_scripts':'true'}
        # A corepack shim may require its already-installed read-only package-manager cache.
        cache=os.environ.get('COREPACK_HOME') or str(Path.home()/'.cache/node/corepack')
        if Path(cache).is_dir(): self.env['COREPACK_HOME']=cache
        self.tools={'node':shutil.which('node'),'pnpm':shutil.which('pnpm'),
                    'turbo':str(repo/'node_modules/.bin/turbo'),
                    'eslint':str(repo/'node_modules/.bin/eslint')}
    def call(self,args,*,ok=True,extra=None,label=None,timeout=90):
        command=[str(x) for x in args]
        p=subprocess.run(command,cwd=self.root,env={**self.env,**(extra or {})},text=True,capture_output=True,timeout=timeout)
        REPORT['commands'].append({'label':label or ' '.join(command),'exit':p.returncode,
                                   'stdout_tail':p.stdout[-7000:],'stderr_tail':p.stderr[-3000:]})
        if ok and p.returncode: raise RuntimeError(f'{label or command[0]} returned {p.returncode}: {p.stderr[-500:]}')
        return p
    def git(self,*args): return self.call(['git','-c','core.hooksPath=/dev/null','-c','commit.gpgsign=false',*args]).stdout.strip()
    def turbo(self,*args,extra=None,ok=True,label=None):
        return self.call([self.tools['turbo'],'run',*args,'--cache=local:rw',f'--cache-dir={self.root}/.turbo/cache'],extra=extra,ok=ok,label=label)
    def plan(self,*args,extra=None,label=None):
        p=self.turbo(*args,'--dry=json',extra=extra,label=label)
        data=json.loads(p.stdout)
        return {t['taskId']:{'hash':t.get('hash'),'dependencies':t.get('dependencies',[]),'command':t.get('command'),'cache':t.get('cache')} for t in data['tasks']}
    def versions(self):
        for name,expected in PINS.items():
            path=self.tools[name]
            if not path or not Path(path).exists(): raise RuntimeError(f'Installed {name} not found. No install attempted.')
            actual=self.call([path,'--version'],label=f'{name} version').stdout.strip()
            if actual!=expected: raise RuntimeError(f'{name} expected {expected}, got {actual}')
        note('Pinned toolchain','PASS',versions=PINS)

def target_hashes(plan):
    return {k:v['hash'] for k,v in plan.items() if k.startswith('@mono/web#')}

def mutations(run,variant):
    base=run.plan('build','test','typecheck','--filter=@mono/web',label=f'{variant}: baseline plan')
    results={}
    for path,append in [('packages/authn-web/index.mjs','\n// JIT source edit\n'),('packages/config/settings.mjs','\n// config edit\n'),('.node-version','\n')]:
        f=run.root/path; previous=f.read_bytes()
        try:
            f.write_bytes(previous+append.encode())
            plan=run.plan('build','test','typecheck','--filter=@mono/web',label=f'{variant}: hash after {path}')
            results[path]={key:target_hashes(base).get(key)!=v for key,v in target_hashes(plan).items()}
        finally: f.write_bytes(previous)
    REPORT[f'{variant}_plan']=base
    REPORT[f'{variant}_hash_changes']=results
    return results

def selected(plan): return sorted(k for k,v in plan.items() if v.get('command') and v.get('command')!='<NONEXISTENT>')

def affected(run):
    root=run.root
    base=run.git('rev-parse','HEAD')
    def observe(label,base,head='HEAD'):
        try:
            p=run.plan('test','--affected',extra={'TURBO_SCM_BASE':base,'TURBO_SCM_HEAD':head},label='affected: '+label)
            result=selected(p)
            note('Affected '+label,'OBSERVED',tasks=result,web_selected='@mono/web#test' in result)
        except Exception as e: note('Affected '+label,'BLOCKED',reason=str(e))
    observe('clean',base)
    f=root/'packages/authn-web/index.mjs'; original=f.read_text()
    write(f,original+'// dirty\n')
    observe('unstaged JIT edit',base)
    run.git('add','packages/authn-web/index.mjs'); observe('staged JIT edit',base)
    run.git('commit','-m','synthetic JIT edit'); observe('committed JIT edit',base)
    newbase=run.git('rev-parse','HEAD')
    f=root/'packages/authn-web/new.mjs'; write(f,'export const added=1;\n')
    observe('untracked JIT file',newbase); f.unlink()
    f=root/'packages/authn-web/index.mjs'; original=f.read_bytes(); f.unlink()
    try: observe('deleted tracked JIT file',newbase)
    finally: f.write_bytes(original)
    observe('missing base ref','refs/heads/mono-intentionally-missing')


def eslint_specimen(run):
    # Direct static import restrictions only: no assertion of transitive/runtime safety.
    folder=run.root/'lint-specimen'; folder.mkdir()
    jwrite(folder/'package.json',{'private':True,'type':'module'})
    config="""export default [{files:['**/*.mjs'],rules:{'no-restricted-imports':['error',{paths:[{name:'@mono/authn',message:'server only'},{name:'@mono/authn/db',message:'server only'},{name:'fs',message:'Node only'},{name:'node:fs',message:'Node only'}]}]}}];\n"""
    write(folder/'eslint.config.mjs',config)
    samples={'allowed-schema':("import {schema} from '@mono/authn/schemas';",False),
             'forbidden-root':("import {secret} from '@mono/authn';",True),
             'forbidden-db':("export * from '@mono/authn/db';",True),
             'forbidden-node':("import fs from 'node:fs';",True),
             'forbidden-bare-node':("import fs from 'fs';",True),
             'dynamic-import':("const server = import('@mono/authn');",None),
             'require':("const server = require('@mono/authn');",None),
             'transitive-barrel':("import {secret} from './barrel.mjs';",None)}
    write(folder/'barrel.mjs',"export * from '@mono/authn';\n")
    for name,(src,expected) in samples.items():
        path=folder/(name+'.mjs'); write(path,src+'\n')
        p=run.call([run.tools['eslint'],'--no-config-lookup','--config',str(folder/'eslint.config.mjs'),'--format','json',str(path)],ok=False,label='ESLint '+name)
        try:
            data=json.loads(p.stdout); rules=[m.get('ruleId') for f in data for m in f.get('messages',[])]
            denied='no-restricted-imports' in rules
            if expected is None: status='OBSERVED' if p.returncode in (0,1) and not any(r is None for r in rules) else 'BLOCKED'
            else: status='PASS' if denied==expected and p.returncode==(1 if expected else 0) and all(r=='no-restricted-imports' for r in rules) else 'FAIL'
            note('ESLint '+name,status,denied=denied,rules=rules,expected_denial=expected)
        except Exception as e: note('ESLint '+name,'BLOCKED',reason=str(e),exit=p.returncode)


def execute(repo,temp):
    root=temp/'workspace'; root.mkdir(); old,target=fixture(root)
    run=Run(root,repo); run.versions()
    run.git('init','-q'); run.git('config','user.name','MONO disposable specimen'); run.git('config','user.email','mono-specimen@example.invalid')
    # Only workspace:* dependencies. No registry packages or lifecycle scripts.
    run.call([run.tools['pnpm'],'install','--offline','--ignore-scripts','--no-frozen-lockfile','--store-dir',str(temp/'store')],label='isolated local workspace linking')
    run.git('add','.'); run.git('commit','-qm','synthetic baseline')
    mutations(run,'baseline')
    jwrite(root/'turbo.json',target); run.git('add','turbo.json'); run.git('commit','-qm','native transit candidate')
    changes=mutations(run,'candidate')
    for path,values in changes.items():
        note('Candidate hashes: '+path,'PASS' if len(values)==3 and all(values.values()) else 'FAIL',changed=values)
    p=run.plan('test','--filter=@mono/web',label='candidate cold web test graph')
    ids=selected(p); note('Web test schedules compiled prerequisite, not its own build','PASS' if '@mono/authn#build' in ids and '@mono/web#build' not in ids and '@mono/web#test' in ids else 'FAIL',tasks=ids)
    run.turbo('test','--filter=@mono/web',label='cold web test')
    note('Cold source-consumed web test','PASS',scope='synthetic JS import, not Next/TypeScript')
    run.turbo('build','--filter=@mono/web',label='cold web build')
    out=root/'apps/web/dist/result.txt'; expected='schema-v1:ui-v1:config-v1'
    note('Cold build output','PASS' if out.read_text()==expected else 'FAIL',actual=out.read_text())
    out.unlink()  # only synthetic output, to distinguish cache restoration from existence
    warm=run.turbo('build','--filter=@mono/web',label='warm build, output removed')
    # Require both restored expected bytes and native hit evidence for web task.
    text=warm.stdout+'\n'+warm.stderr
    web_hit=any('@mono/web:build' in line and 'cache hit' in line.lower() for line in text.splitlines())
    note('Warm build restores cached output','PASS' if out.is_file() and out.read_text()==expected and web_hit else 'FAIL',web_cache_hit=web_hit,restored=out.is_file())
    f=root/'packages/authn-web/index.mjs'; write(f,f.read_text().replace('ui-v1','ui-v2'))
    run.turbo('build','--filter=@mono/web',label='rebuild after JIT input changes')
    note('JIT source edit invalidates cached Web output','PASS' if out.read_text()=='schema-v1:ui-v2:config-v1' else 'FAIL',actual=out.read_text())
    write(f,f.read_text().replace('ui-v2','ui-v1'))
    f=root/'packages/config/settings.mjs'; write(f,f.read_text().replace('config-v1','config-v2'))
    run.turbo('build','--filter=@mono/web',label='rebuild after shared config changes')
    note('Shared config edit invalidates cached Web output','PASS' if out.read_text()=='schema-v1:ui-v1:config-v2' else 'FAIL',actual=out.read_text())
    write(f,f.read_text().replace('config-v2','config-v1'))
    affected(run)
    eslint_specimen(run)


def main():
    try:
        repo=preflight()
        with tempfile.TemporaryDirectory(prefix='mono-d01-native-') as name: execute(repo,Path(name))
    except Exception as e:
        note('Specimen execution','BLOCKED',reason=str(e)); print(str(e),file=sys.stderr)
    finally:
        REPORT['limitations']=['Synthetic native graph; not repository build or CI execution.','No catalog migration, dependency-cruiser, Next production bundle, Temporal workflow/replay, or real database test performed.','Affected observations do not authorize retiring existing fallback.','No repository files or dependencies changed.']
        with tempfile.NamedTemporaryFile(mode='w',encoding='utf-8',prefix='mono-d01-native-receipt-',suffix='.json',dir=Path(__file__).resolve().parent,delete=False) as out:
            json.dump(REPORT,out,indent=2); out.write('\n'); receipt=out.name
        print('\nRECEIPT: '+receipt,flush=True)
    return int(any(r['status'] in ('BLOCKED','FAIL') for r in REPORT['results']))

if __name__=='__main__': sys.exit(main())
