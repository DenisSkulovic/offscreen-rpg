#!/usr/bin/env python3
"""MONO-D01 cycle-2 discriminator: N (nx core + dependency-cruiser) vs T (turbo + dependency-cruiser).
Owner-authorized 2026-12-06: disposable source, public registry with scrubbed env, offline phase B, 20 min budget."""
import json, os, shutil, subprocess, sys, time, signal, pathlib, yaml
REV='aae1a11f1d'  # resolved below
REPO='<REPO>'
W=pathlib.Path(sys.argv[1]); W.mkdir(parents=True, exist_ok=True)
T0=time.monotonic(); BUDGET=20*60
PINS={'nx':'24.1.1','dependency-cruiser':'18.9.0'}
NODE='<HOME>/.local/share/mise/installs/node/24.19.0/bin'
PNPM='<HOME>/.local/share/mise/installs/pnpm/11.19.0'
STORE='<HOME>/.local/share/pnpm/store'
(W/'home').mkdir(exist_ok=True)
ENV={'PATH':f'{NODE}:{PNPM}:/usr/bin:/bin:/usr/sbin','HOME':str(W/'home'),'LANG':'C.UTF-8',
     'npm_config_store_dir':STORE,'CI':'1','NX_DAEMON':'false','NX_NO_CLOUD':'true','NX_TUI':'false',
     'NX_SKIP_NX_CACHE':'false','TURBO_TELEMETRY_DISABLED':'1','DO_NOT_TRACK':'1','TURBO_NO_UPDATE_NOTIFIER':'1',
     'npm_config_update_notifier':'false','FORCE_COLOR':'0','NO_COLOR':'1'}
R={'pins':PINS,'commands':[],'obs':{},'notes':[]}
NETNS=['unshare','--user','--map-root-user','--net','--','sh','-c','ip link set lo up && exec "$@"','x']
def left(): return BUDGET-(time.monotonic()-T0)
def run(label,argv,cwd,timeout=240,offline=False):
    t=min(timeout,max(5,left()))
    if left()<5: R['commands'].append({'label':label,'skipped':'budget'}); return None
    cmd=(NETNS+argv) if offline else argv
    s=time.monotonic()
    p=subprocess.Popen(cmd,cwd=cwd,env=ENV,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,start_new_session=True)
    try: out,_=p.communicate(timeout=t); err=None
    except subprocess.TimeoutExpired:
        os.killpg(p.pid,signal.SIGKILL); out,_=p.communicate(); err='timeout'
    d=round(time.monotonic()-s,1)
    (W/'logs').mkdir(exist_ok=True); (W/'logs'/f'{label}.log').write_text(out or '')
    rec={'label':label,'code':p.returncode,'err':err,'seconds':d,'offline':offline}
    R['commands'].append(rec); print(json.dumps(rec),flush=True)
    return (p.returncode if err is None else None), (out or '')
def must(label,*a,**k):
    r=run(label,*a,**k)
    if not r or r[0]!=0: R['blocker']=label; save(); sys.exit(f'FAIL-FAST at {label}')
    return r[1]
def save(): (W/'summary.json').write_text(json.dumps(R,indent=1))
def fresh(name):
    d=W/name
    if d.exists(): shutil.rmtree(d)
    d.mkdir(); subprocess.run(f'git -C {REPO} archive {REV} | tar -x -C {d}',shell=True,check=True); return d
def gitinit(d):
    for a in (['git','init','-q'],['git','add','-A'],['git','-c','user.name=spec','-c','user.email=spec@example.invalid','-c','commit.gpgSign=false','commit','-qm','specimen']):
        subprocess.run(a,cwd=d,env=ENV,check=True,stdout=subprocess.DEVNULL)
def add_dev(d,deps):
    p=d/'package.json'; j=json.loads(p.read_text()); j['devDependencies'].update(deps); p.write_text(json.dumps(j,indent=2)+'\n')
# ---- lock analysis
def lock(d): return yaml.safe_load((d/'pnpm-lock.yaml').read_text())
def reach(L,importer,fields=('dependencies',)):
    imp=L['importers'][importer]; snaps=L.get('snapshots',{}); seen=set(); st=[]
    for f in fields:
        for name,v in (imp.get(f) or {}).items():
            ver=v['version'] if isinstance(v,dict) else v
            if ver.startswith('link:'): continue
            st.append(f'{name}@{ver}')
    while st:
        k=st.pop()
        if k in seen: continue
        seen.add(k); s=snaps.get(k) or {}
        for f in ('dependencies','optionalDependencies'):
            for n,v in (s.get(f) or {}).items(): st.append(f'{n}@{v}')
    return seen
def compare(base,cand):
    out={'packages':len(cand.get('packages',{})),'snapshots':len(cand.get('snapshots',{}))}
    added=sorted(set(cand['packages'])-set(base['packages'])); removed=sorted(set(base['packages'])-set(cand['packages']))
    out['added_packages']=len(added); out['removed_packages']=removed[:50]
    ch=[]
    for imp,b in base['importers'].items():
        c=cand['importers'].get(imp,{})
        for f in ('dependencies','devDependencies','optionalDependencies'):
            for n,v in (b.get(f) or {}).items():
                cv=(c.get(f) or {}).get(n)
                if cv!=v: ch.append({'importer':imp,'field':f,'name':n,'base':v if isinstance(v,str) else v.get('version'),'cand':cv if (cv is None or isinstance(cv,str)) else cv.get('version')})
    out['existing_importer_changes']=ch
    prod={}
    for imp in ('apps/api','apps/web'):
        if imp in base['importers']:
            a=reach(base,imp); b2=reach(cand,imp)
            prod[imp]={'base':len(a),'cand':len(b2),'added':sorted(b2-a)[:40],'removed':sorted(a-b2)[:40]}
    out['production_closure']=prod
    return out
def pruned(dirp):
    L=yaml.safe_load((dirp/'json'/'pnpm-lock.yaml').read_text()) if (dirp/'json'/'pnpm-lock.yaml').exists() else yaml.safe_load((dirp/'pnpm-lock.yaml').read_text())
    root=L['importers'].get('.',{}); dev=root.get('devDependencies') or {}
    return {'packages':len(L.get('packages',{})),'importers':sorted(L['importers']),'root_tools':sorted(k for k in dev if k in ('nx','dependency-cruiser','turbo')),
            'nx_in_packages':any(k.startswith('nx@') for k in L.get('packages',{})),'depcruise_in_packages':any(k.startswith('dependency-cruiser@') for k in L.get('packages',{}))}
# ---- main
REV=subprocess.run(['git','-C',REPO,'rev-parse','aae1a11f1'],capture_output=True,text=True,check=True).stdout.strip(); R['source']=REV
base=fresh('base'); BL=lock(base); R['obs']['baseline']={'packages':len(BL['packages']),'snapshots':len(BL.get('snapshots',{}))}
cands={'N':{'nx':PINS['nx'],'dependency-cruiser':PINS['dependency-cruiser']},'T':{'dependency-cruiser':PINS['dependency-cruiser']}}
dirs={}
for k,deps in cands.items():   # A: lock resolution (online, normal policy)
    d=fresh(k.lower()); add_dev(d,deps)
    must(f'A-{k}-resolve',['pnpm','install','--lockfile-only','--ignore-scripts'],d,timeout=300)
    R['obs'][f'lock_{k}']=compare(BL,lock(d)); dirs[k]=d; save()
for k in ('T','N'):            # installs for phase B (online, frozen)
    must(f'I-{k}-install',['pnpm','install','--frozen-lockfile','--ignore-scripts'],dirs[k],timeout=300)
TURBO=str(dirs['T']/'node_modules/.bin/turbo')
for name,d in (('base',base),('T',dirs['T']),('N',dirs['N'])):   # D-structural prune (offline)
    gitinit(d)
    for app in ('api','web'):
        out=W/f'prune-{name}-{app}'
        if out.exists(): shutil.rmtree(out)
        r=run(f'P-{name}-{app}',[TURBO,'prune',f'@offscreen/{app}','--docker','--out-dir',str(out)],d,timeout=120,offline=True)
        if r and r[0]==0: R['obs'][f'prune_{name}_{app}']=pruned(out)
    save()
# ---- B: output correctness with the same cure in both
def cure(d):
    a=d/'packages/platform/authn'
    (a/'tsconfig.build.json').write_text(json.dumps({'extends':'./tsconfig.json','include':['src/**/*.ts']},indent=2))
    (a/'tsconfig.test.json').write_text(json.dumps({'extends':'./tsconfig.json','compilerOptions':{'outDir':'build/test','declaration':False},'include':['src/**/*.ts','test/**/*.ts']},indent=2))
    p=a/'package.json'; j=json.loads(p.read_text())
    j['scripts']['build']='rm -rf dist && tsc -p tsconfig.build.json'
    j['scripts']['test']='rm -rf build/test && tsc -p tsconfig.test.json && node --test build/test/test/*.test.js'
    p.write_text(json.dumps(j,indent=2)+'\n'); return a
def nxjson(d):
    (d/'nx.json').write_text(json.dumps({'$schema':'./node_modules/nx/schemas/nx-schema.json','namedInputs':{'default':['{projectRoot}/**/*'],'production':['default']},
      'targetDefaults':{'build':{'dependsOn':['^build'],'outputs':['{projectRoot}/dist'],'cache':True},'test':{'dependsOn':['build'],'cache':True}}},indent=2))
def turbo_build_cache(d,on):
    p=d/'turbo.json'; j=json.loads(p.read_text()); j['tasks']['build']['cache']=bool(on)
    if on: j['tasks']['build'].pop('cache')
    p.write_text(json.dumps(j,indent=2))
SENT_SRC='export const zzSentinel = 1;\n'; SENT_TEST="import test from 'node:test';\ntest('zz-sentinel executed', () => {});\n"
def scenario(variant,d,cmd):
    a=d/'packages/platform/authn'
    for x in ('dist','build'): shutil.rmtree(a/x,ignore_errors=True)
    for c in ('.turbo','.nx'): shutil.rmtree(d/c,ignore_errors=True)
    res=[]
    for step,present in (('s1',True),('s2',False),('s3',True),('s4',False)):
        for f,txt in ((a/'src/zz-sentinel.ts',SENT_SRC),(a/'test/zz-sentinel.test.ts',SENT_TEST)):
            if present: f.write_text(txt)
            elif f.exists(): f.unlink()
        r=run(f'B-{variant}-{step}',cmd,d,timeout=240,offline=True)
        if r is None: res.append({'step':step,'skipped':True}); break
        code,out=r
        res.append({'step':step,'sentinels_present':present,'code':code,'seconds':R['commands'][-1]['seconds'],
          'sentinel_test_in_output':'zz-sentinel executed' in out,
          'orphan_dist':sorted(str(p.relative_to(a)) for p in (a/'dist').rglob('zz-sentinel*')) if (a/'dist').exists() else [],
          'cache_hit_markers':sum(out.count(m) for m in ('cache hit','[local cache]','[existing outputs match the cache','Nx read the output from the cache'))})
    R['obs'][f'B_{variant}']=res; save()
tdir=dirs['T']; ndir=dirs['N']
cure(tdir); cure(ndir); nxjson(ndir)
turbo_build_cache(tdir,True)
scenario('T-cache',tdir,[TURBO,'run','test','--filter=@offscreen/authn','--no-daemon','--output-logs=full'])
turbo_build_cache(tdir,False)
scenario('T-nobuildcache',tdir,[TURBO,'run','test','--filter=@offscreen/authn','--no-daemon','--output-logs=full'])
NX=str(ndir/'node_modules/.bin/nx')
scenario('N',ndir,[NX,'run-many','-t','test','-p','@offscreen/authn','--outputStyle=static'])
# ---- cost: API closure build, cold vs warm (offline)
if left()>240:
    turbo_build_cache(tdir,True); shutil.rmtree(tdir/'.turbo',ignore_errors=True)
    tb=[TURBO,'run','build','--filter=@offscreen/api','--no-daemon','--output-logs=errors-only']
    run('C-T-cold',tb,tdir,300,True); run('C-T-warm',tb,tdir,300,True)
    turbo_build_cache(tdir,False); run('C-T-nobuildcache-warm',tb,tdir,300,True); turbo_build_cache(tdir,True)
if left()>150:
    shutil.rmtree(ndir/'.nx',ignore_errors=True)
    nb=[NX,'run-many','-t','build','-p','@offscreen/api','--outputStyle=static']
    run('C-N-cold',nb,ndir,300,True); run('C-N-warm',nb,ndir,300,True)
R['elapsed']=round(time.monotonic()-T0,1); save(); print('DONE',R['elapsed'])
