import json, os, sys, shutil, pathlib, subprocess, time, signal
sys.argv=[sys.argv[0], sys.argv[1]]
W=pathlib.Path(sys.argv[1]); R=json.load(open(W/'summary.json'))
NODE='<HOME>/.local/share/mise/installs/node/24.19.0/bin'; PNPM='<HOME>/.local/share/mise/installs/pnpm/11.19.0'
SHORT=pathlib.Path('<SCRATCH>/nxd'); SHORT.mkdir(exist_ok=True)
ENV={'PATH':f'{NODE}:{PNPM}:/usr/bin:/bin:/usr/sbin','HOME':str(W/'home'),'LANG':'C.UTF-8','CI':'1','NX_DAEMON':'false','NX_NO_CLOUD':'true','NX_TUI':'false',
     'NX_WORKSPACE_DATA_DIRECTORY':str(SHORT),'NX_ISOLATE_PLUGINS':'false','NX_ALLOW_INSECURE_DIRECTORIES':'true','DO_NOT_TRACK':'1','FORCE_COLOR':'0','NO_COLOR':'1'}
NETNS=['unshare','--user','--map-root-user','--net','--','sh','-c','ip link set lo up && exec "$@"','x']
T0=time.monotonic(); BUDGET=float(os.environ.get('REMAINING','900'))
def run(label,argv,cwd,timeout=240):
    t=min(timeout,BUDGET-(time.monotonic()-T0))
    if t<5: R['commands'].append({'label':label,'skipped':'budget'}); return None
    s=time.monotonic(); p=subprocess.Popen(NETNS+argv,cwd=cwd,env=ENV,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,start_new_session=True)
    try: out,_=p.communicate(timeout=t); err=None
    except subprocess.TimeoutExpired: os.killpg(p.pid,signal.SIGKILL); out,_=p.communicate(); err='timeout'
    rec={'label':label,'code':p.returncode,'err':err,'seconds':round(time.monotonic()-s,1),'offline':True,'rerun':'nx-socket-fix'}
    (W/'logs'/f'{label}.log').write_text(out or ''); R['commands'].append(rec); print(json.dumps(rec),flush=True)
    return (p.returncode if err is None else None), (out or '')
d=W/'n'; a=d/'packages/platform/authn'; NX=str(d/'node_modules/.bin/nx')
r=run('B-N-preflight',[NX,'show','project','@offscreen/authn','--json'],d,120)
if not r or r[0]!=0: R['blocker']='B-N-preflight'; json.dump(R,open(W/'summary.json','w'),indent=1); sys.exit('nx preflight failed')
R['obs']['nx_authn_targets']=sorted(json.loads(r[1][r[1].index('{'):]).get('targets',{}).keys())
SS='export const zzSentinel = 1;\n'; ST="import test from 'node:test';\ntest('zz-sentinel executed', () => {});\n"
for x in ('dist','build'): shutil.rmtree(a/x,ignore_errors=True)
shutil.rmtree(d/'.nx',ignore_errors=True); shutil.rmtree(SHORT,ignore_errors=True); SHORT.mkdir()
res=[]
for step,present in (('s1',True),('s2',False),('s3',True),('s4',False)):
    for f,txt in ((a/'src/zz-sentinel.ts',SS),(a/'test/zz-sentinel.test.ts',ST)):
        if present: f.write_text(txt)
        elif f.exists(): f.unlink()
    r=run(f'B-N2-{step}',[NX,'run-many','-t','test','-p','@offscreen/authn','--outputStyle=static'],d)
    if r is None: break
    code,out=r
    res.append({'step':step,'sentinels_present':present,'code':code,'seconds':R['commands'][-1]['seconds'],'sentinel_test_in_output':'zz-sentinel executed' in out,
      'orphan_dist':sorted(str(p.relative_to(a)) for p in (a/'dist').rglob('zz-sentinel*')) if (a/'dist').exists() else [],
      'cache_hit_markers':sum(out.count(m) for m in ('[local cache]','[existing outputs match the cache','Nx read the output from the cache'))})
R['obs']['B_N']=res
shutil.rmtree(SHORT,ignore_errors=True); SHORT.mkdir()
nb=[NX,'run-many','-t','build','-p','@offscreen/api','--outputStyle=static']
run('C-N2-cold',nb,d,300); run('C-N2-warm',nb,d,300)
json.dump(R,open(W/'summary.json','w'),indent=1); print('DONE',round(time.monotonic()-T0,1))
