#!/usr/bin/env python3
"""DEV-D01-04 G01 evidence specimen. No repository edits, installs, Docker or real services.
Run from the primary main checkout. All application processes are synthetic and isolated.
"""
import hashlib
import http.client
import html
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import signal
import socket
import subprocess as sp
import sys
import tempfile
import time

BASE = 'e3a68577876a09d71a0d57753dd2ffc5f25be8c1'
REPO = 'DenisSkulovic/offscreen-rpg'
PATTERN = r'DEV_API_ORIGIN|API_INTERNAL_URL|OFFSCREEN_DEV_CLEAN|dev:host|dev:setup|scripts/dev\.sh|tsc-watch|env-file-if-exists|@offscreen/api.*start|apps/api/dist/src/main\.js'
WEB, API = 3100, 3101
COOKIE, BODY = 'fixture_cookie=synthetic-only', 'g01-synthetic-body'


def note(s):
    print(s, flush=True)


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def cmd(args, *, cwd=None, env=None, timeout=15, allowed=(0,)):
    r = sp.run([str(x) for x in args], cwd=cwd, env=env, text=True,
               stdout=sp.PIPE, stderr=sp.PIPE, timeout=timeout)
    if r.returncode not in allowed:
        raise RuntimeError(f'{Path(str(args[0])).name} exit={r.returncode}: {r.stderr[-1200:]}')
    return r.stdout.strip()


def clean_env(home=None):
    env = {'PATH': os.environ['PATH'], 'LANG': 'C.UTF-8', 'LC_ALL': 'C.UTF-8',
           'COREPACK_ENABLE_NETWORK': '0', 'NEXT_TELEMETRY_DISABLED': '1',
           'CI': 'true', 'GIT_OPTIONAL_LOCKS': '0'}
    if home is not None:
        env['HOME'] = str(home)
        env['TMPDIR'] = str(home)
        env['XDG_CACHE_HOME'] = str(home / 'cache')
    return env


def git(*args, allowed=(0,)):
    return cmd(['git', *args], env=clean_env(Path.home()), allowed=allowed, timeout=45)


def outer():
    root = Path(git('rev-parse', '--show-toplevel')).resolve()
    require(Path.cwd().resolve() == root, 'Run at repository root')
    origin = git('remote', 'get-url', 'origin')
    require(re.fullmatch(r'(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)DenisSkulovic/offscreen-rpg(?:\.git)?/?', origin, re.I), 'Unexpected repository origin (not printed)')
    require(git('symbolic-ref', '--short', 'HEAD') == 'main', 'Expected attached main')
    git('merge-base', '--is-ancestor', BASE, 'HEAD')
    head = git('rev-parse', 'HEAD')
    note(f'G01 repository={REPO} branch=main HEAD={head}')
    note(f'helper sha256={hashlib.sha256(Path(__file__).read_bytes()).hexdigest()}')
    note('--- WORKTREE CENSUS (metadata only) ---')
    worktrees=git('worktree', 'list', '--porcelain').split('\n\n')
    note(f'Total worktrees: {len(worktrees)} (historical unrelated worktrees omitted)')
    for entry in worktrees:
        if any(line.startswith(('branch refs/heads/main','branch refs/heads/implementation/development-platform-services','branch refs/heads/change/dev-d01-04-','branch refs/heads/implementation/ui-foundation','branch refs/heads/change/ui-d01-01-')) for line in entry.splitlines()):
            note(entry)
    note('--- STATUS (path names only) ---')
    note(git('status', '--short'))
    note('--- TRACKED CALLER CENSUS AT HEAD ---')
    note(git('grep', '-n', '-I', '-E', PATTERN, head, '--', ':!work/**', ':!docs/history/**', ':!**/.env*', ':!.env*', ':!pnpm-lock.yaml', allowed=(0, 1)))
    note('--- END CENSUS ---')
    # Git grep of committed files only. No ignored role files, shell env dumps, or daemon contact.
    for binary in ('node', 'pnpm', 'openssl', 'unshare', 'ip', 'bash', 'mount'):
        require(shutil.which(binary), f'Missing required existing executable: {binary}; NOT RUN')
    # Parent cleanup owns precisely this new sibling scratch directory. The private
    # pid namespace kills all remaining descendants even if the test times out.
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix='.dev-g01-', dir=root.parent) as tmp:
        scratch = Path(tmp).resolve()
        home = scratch / 'home'
        home.mkdir(mode=0o700)
        env = clean_env(home)
        env['FIXTURE_PARENT_NET'] = os.readlink('/proc/self/ns/net')
        env['FIXTURE_PARENT_PID'] = os.readlink('/proc/self/ns/pid')
        argv = ['unshare', '--user', '--map-root-user', '--net', '--pid', '--fork', '--mount-proc', '--propagation', 'private', '--kill-child=SIGKILL',
                sys.executable, '-I', str(Path(__file__).resolve()), '--inner', str(root), str(scratch)]
        note('--- PRIVATE PINNED RUNTIME SPECIMEN ---')
        p = sp.Popen(argv, cwd=scratch, env=env, start_new_session=True)
        try:
            rc = p.wait(timeout=300)
        except (sp.TimeoutExpired, KeyboardInterrupt):
            os.killpg(p.pid, signal.SIGKILL)
            p.wait(timeout=10)
            raise RuntimeError('Fixture interrupted/deadline; private namespace terminated; NOT PASS')
        require(rc == 0, f'Isolated fixture exit={rc}; G01 remains held')
    note('G01 SYNTHETIC MECHANISM PASS; caller census awaits planner disposition; actual application/native qualification NOT RUN')


PEER_JS = r'''
const fs = require('node:fs');
const path = require('node:path');
const {createRequire} = require('node:module');
const root = process.env.FIXTURE_REPO;
const dir = process.env.FIXTURE_DIR;
const req = createRequire(path.join(root, 'apps/api/package.json'));
req('reflect-metadata');
const {Module} = req('@nestjs/common');
const {NestFactory} = req('@nestjs/core');
const {ExpressAdapter} = req('@nestjs/platform-express');
const express = req('express');
class FixtureModule {}
Module({})(FixtureModule);
function append(file, data) { fs.appendFileSync(path.join(dir,file),JSON.stringify(data)+'\n'); }
async function start(kind, generation) {
  const server = express();
  // Observe every HTTP request at entry, even if a rewrite used a wrong path
  // or the connection closed before a body ended. No foreign HTTP may arrive.
  server.use((request,response,next) => {
    append('requests.jsonl', {kind,generation,method:request.method,path:request.url,
      cookie:request.headers.cookie === 'fixture_cookie=synthetic-only',
      anyCookie:!!request.headers.cookie});
    let body = '';
    request.setEncoding('utf8');
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => append('bodies.jsonl', {kind,generation,
      method:request.method,body:body === 'g01-synthetic-body',anyBody:body.length > 0}));
    if (request.url === '/api/fixture') {
      request.on('end', () => response.json({marker:`PEER:${kind}:${generation}`}));
    } else if (request.url === '/healthz/ready') request.on('end', () => response.json({status:'ok'}));
    else next();
  });
  let opts;
  if (kind === 'plain') opts = {};
  else if (kind === 'no-cert') opts = {httpsOptions:{}};
  else {
    const prefix = kind === 'owned' ? 'a' : kind === 'foreign' ? 'b' : 'other';
    opts = {httpsOptions:{key:fs.readFileSync(path.join(dir,prefix+'.key')),
                        cert:fs.readFileSync(path.join(dir,prefix+'.pem'))}};
  }
  const app = await NestFactory.create(FixtureModule,new ExpressAdapter(server),
    {logger:false,bodyParser:false,abortOnError:false,...opts});
  app.enableShutdownHooks();
  await app.listen(3101,'127.0.0.1');
  append('ready.jsonl',{kind,generation,pid:process.pid});
}
module.exports.start = start;
if(require.main===module) start(process.argv[2],process.argv[3]).catch(e=>{console.error(e);process.exitCode=1;});
'''
SSR_JS = r'''
import {headers} from 'next/headers';
export const dynamic = 'force-dynamic';
export default async function Page() {
  const h = await headers();
  const trust = process.env.SSL_CERT_FILE === process.env.FIXTURE_CERT &&
    process.env.SSL_CERT_DIR === process.env.FIXTURE_EMPTY &&
    (process.env.NODE_OPTIONS || '').includes('--use-openssl-ca') &&
    !process.env.NODE_EXTRA_CA_CERTS && !process.env.NODE_USE_SYSTEM_CA &&
    !process.env.NODE_TLS_REJECT_UNAUTHORIZED;
  let result = 'SSR_UNAVAILABLE';
  try {
    const r = await fetch(process.env.API_INTERNAL_URL + '/api/fixture', {
      headers: {cookie: h.get('cookie') || ''}, cache:'no-store',
      redirect:'error', signal:AbortSignal.timeout(10000),
    });
    if (r.ok) result = 'SSR:' + (await r.json()).marker;
  } catch {}
  return <main>{`${trust?'TRUST_OK':'TRUST_BAD'} ${result}`}</main>;
}
'''


def inner(root, scratch):
    require(os.getpid() == 1, 'No private PID namespace')
    require(os.readlink('/proc/self/ns/net') != os.environ.get('FIXTURE_PARENT_NET'), 'Network namespace not isolated')
    require(os.readlink('/proc/self/ns/pid') != os.environ.get('FIXTURE_PARENT_PID'), 'PID namespace not isolated')
    require(set(name for _, name in socket.if_nameindex()) == {'lo'}, 'Unexpected network interface; refusing')
    env = clean_env(scratch / 'home')
    cmd(['ip', 'link', 'set', 'lo', 'up'], env=env)
    require(set(name for _, name in socket.if_nameindex()) == {'lo'}, 'Unexpected network interface after loopback setup')
    note('Network/PID isolation: PASS (loopback only)')
    # Protect the real checkout even from an unexpected dependency/cache write.
    # Bind/remount occurs only in the private mount namespace; fail if unavailable.
    cmd(['mount','--bind',str(root),str(root)],env=env)
    cmd(['mount','-o','remount,bind,ro',str(root)],env=env)
    require(os.statvfs(root).f_flag & os.ST_RDONLY, 'Checkout read-only mount not established')
    note('Checkout read-only inside private mount namespace: PASS')
    node = shutil.which('node')
    require(node is not None, 'Missing Node')
    for exe, expected in [('node', 'v24.19.0'), ('pnpm','11.19.0')]:
        actual = cmd([exe, '--version'], env=env)
        note(f'{exe}={actual}')
        require(actual == expected, f'{exe} pin mismatch: expected {expected}')
    note(cmd(['openssl','version'], env=env))
    # R3: no Docker executable, no context creation, no config lookup. R1
    # observed the inspect format and Compose version but R2 exposed unexpected
    # persistence of its fixture context name. Keep that custody question open.
    # Docker metadata is not a prerequisite for the isolated HTTPS mechanism.
    note('Docker context/Compose metadata: NOT RE-RUN (R1 observation; context custody unresolved). No Docker CLI invoked.')
    note('Real Docker container/volume inspect and daemon behavior NOT RUN')
    # Read installed package manifests directly via actual workspace dependency paths.
    specs = {'web': {'next':'16.3.5','react':'19.3.0','react-dom':'19.3.0'},
             'api': {'@nestjs/core':'12.0.3','@nestjs/common':'12.0.3','@nestjs/platform-express':'12.0.3',
                     'tsc-watch':'7.2.1','typescript':'5.9.3','better-auth':'1.7.5'}}
    for app, packages in specs.items():
        for pkg, expected in packages.items():
            path = root / 'apps' / app / 'node_modules' / pkg / 'package.json'
            require(path.is_file() and path.resolve().is_relative_to(root), f'Installed dependency missing or outside protected checkout: {app}/{pkg}; no install attempted')
            actual = json.loads(path.read_text())['version']
            note(f'{app}/{pkg}={actual}')
            require(actual == expected, f'{app}/{pkg} pin mismatch: expected {expected}')
    next_bin = root / 'apps/web/node_modules/next/dist/bin/next'
    watch_bin = root / 'apps/api/node_modules/tsc-watch/dist/lib/tsc-watch.js'
    require(next_bin.is_file() and watch_bin.is_file(), 'Pinned installed native bin missing')
    def run_ssl(*args):
        cmd(['openssl',*args], cwd=scratch, env=env, timeout=15)
    for label in ('a','b'):
        run_ssl('req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes',
                '-days','365','-config','/dev/null','-subj',f'/CN=offscreen-g01-{label}',
                '-addext','subjectAltName=IP:127.0.0.1','-addext','basicConstraints=critical,CA:FALSE',
                '-addext','keyUsage=critical,digitalSignature','-addext','extendedKeyUsage=serverAuth',
                '-keyout',f'{label}.key','-out',f'{label}.pem')
    run_ssl('req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-days','1',
            '-config','/dev/null','-subj','/CN=G01 additional root', '-addext','basicConstraints=critical,CA:TRUE',
            '-addext','keyUsage=critical,keyCertSign,cRLSign','-keyout','root.key','-out','root.pem')
    run_ssl('req','-new','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-config','/dev/null',
            '-subj','/CN=G01 other leaf','-keyout','other.key','-out','other.csr')
    (scratch/'other.ext').write_text('subjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n')
    run_ssl('x509','-req','-in','other.csr','-CA','root.pem','-CAkey','root.key','-CAcreateserial','-days','1','-extfile','other.ext','-out','other.pem')
    empty = scratch/'trust-empty'; empty.mkdir(mode=0o700)
    note('Native OpenSSL exact req flags and synthetic alternative trust chain: PASS')
    (scratch/'peer.cjs').write_text(PEER_JS)
    for f in ('ready.jsonl','requests.jsonl','bodies.jsonl'): (scratch/f).touch()
    web_dir = scratch/'web'; web_dir.mkdir()
    (web_dir/'node_modules').symlink_to(root/'apps/web/node_modules',target_is_directory=True)
    (web_dir/'package.json').write_text(json.dumps({'name':'g01-synthetic-web','private':True,'dependencies':specs['web']}))
    # Root is explicit solely to let Turbopack resolve installed pnpm symlinks.
    # No repo app source, dotenv, config or middleware is loaded by the fixture.
    (web_dir/'next.config.mjs').write_text('export default {turbopack:{root:'+json.dumps(str(root.parent))+'}, async rewrites(){return {afterFiles:[{source:"/api/:path*",destination:process.env.API_INTERNAL_URL+"/api/:path*"}]}}};\n')
    (web_dir/'app/ssr').mkdir(parents=True)
    (web_dir/'app/layout.js').write_text('export default function Layout({children}) { return <html><body>{children}</body></html>; }\n')
    (web_dir/'app/page.js').write_text('export default function Home(){return <main>G01_READY</main>}\n')
    (web_dir/'app/ssr/page.js').write_text(SSR_JS)
    # Actual tsc-watch launches an env-i child via Bash, mirroring proposed path.
    (scratch/'node_modules').symlink_to(root/'apps/api/node_modules',target_is_directory=True)
    (scratch/'tsconfig.json').write_text(json.dumps({'compilerOptions':{'target':'ES2022','module':'CommonJS','outDir':'dist','types':[],'noEmitOnError':True},'files':['watch.ts']}))
    child_env = {**env,'FIXTURE_REPO':str(root),'FIXTURE_DIR':str(scratch)}
    (scratch/'start-child.sh').write_text('#!/usr/bin/env bash\nexec env -i '+ ' '.join(shlex.quote(f'{k}={v}') for k,v in child_env.items())+' '+shlex.quote(node)+' dist/watch.js\n')
    def watch_source(generation, broken=False):
        code = 'declare function require(name: string): any;\n'
        code += 'const invalid: number = "not a number";\n' if broken else ''
        code += f'require("../peer.cjs").start("owned", {json.dumps(generation)}).catch((e:any)=>{{throw e;}});\n'
        (scratch/'watch.ts').write_text(code)
    watch_source('g1')
    all_children = []
    def launch(label, argv, *, cwd=scratch, extra=None):
        with (scratch/(label+'.log')).open('wb') as log:
            p = sp.Popen([str(x) for x in argv], cwd=cwd, env={**child_env,**(extra or {})},
                         stdout=log, stderr=sp.STDOUT, start_new_session=True)
        all_children.append((label,p))
        return p
    def stop(label,p):
        if p.poll() is None:
            os.killpg(p.pid, signal.SIGTERM)
            try: p.wait(timeout=8)
            except sp.TimeoutExpired:
                os.killpg(p.pid, signal.SIGKILL);p.wait(timeout=5)
                raise RuntimeError(f'{label} needed forced termination; proof held')
        note(f'{label} child exited={p.returncode}')
    def records(file):
        result=[]
        for line in (scratch/file).read_text().splitlines():
            try:result.append(json.loads(line))
            except json.JSONDecodeError:pass # concurrent partial final append; next poll re-reads
        return result
    def wait_for(pred,label,timeout=40,process=None):
        end=time.monotonic()+timeout
        while time.monotonic()<end:
            if process is not None and process.poll() is not None: raise RuntimeError(f'{label}: child exited early={process.returncode}')
            v=pred()
            if v:return v
            time.sleep(.25)
        raise RuntimeError(f'{label}: deadline')
    def ready(kind,gen,p):
        return wait_for(lambda:next((r for r in records('ready.jsonl') if r['kind']==kind and r['generation']==gen),None),f'{kind}/{gen} bind',process=p)
    def closed():
        try:
            with socket.create_connection(('127.0.0.1',API),timeout=.3):return False
        except ConnectionRefusedError:return True
    def request(method,path,body=None):
        c=http.client.HTTPConnection('127.0.0.1',WEB,timeout=25)
        try:
            c.request(method,path,body=body,headers={'Cookie':COOKIE,'Content-Type':'text/plain','Connection':'close'})
            r=c.getresponse();data=r.read(1024*1024)
            return r.status,data.decode('utf-8','replace')
        finally:c.close()
    def rendered_main(data):
        match=re.search(r'<main(?:\s[^>]*)?>(.*?)</main>',data,re.S)
        return html.unescape(re.sub(r'<!--.*?-->', '', match.group(1),flags=re.S)) if match else ''
    def home_ok():
        try:s,b=request('GET','/');return s==200 and rendered_main(b)=='G01_READY'
        except (OSError,http.client.HTTPException):return False
    def control_checkpoint():
        return (len(records('requests.jsonl')),len(records('bodies.jsonl')))
    def settle_control(kind,path,checkpoint):
        # Completion is a separate append from request entry. Await and validate
        # both receipts before taking the negative-test baseline. Never discard
        # a late receipt or filter a foreign request out of the audit.
        req_start,body_start=checkpoint
        wait_for(lambda: len(records('requests.jsonl'))>req_start and len(records('bodies.jsonl'))>body_start,
                 kind+' positive control receipt settlement',timeout=5)
        rs=records('requests.jsonl')[req_start:]
        bs=records('bodies.jsonl')[body_start:]
        require(len(rs)==1 and len(bs)==1 and rs[0]=={'kind':kind,'generation':'replacement','method':'GET','path':path,'cookie':False,'anyCookie':False}
                and bs[0]=={'kind':kind,'generation':'replacement','method':'GET','body':False,'anyBody':False},
                f'{kind} positive control unexpected receipts: requests={rs!r}, bodies={bs!r}')
        note(f'{kind} positive control: PASS, exact request/body receipts settled without credentials')
    def exercise(label, expected):
        before=len(records('requests.jsonl'));body_before=len(records('bodies.jsonl'))
        get=request('GET','/api/fixture');post=request('POST','/api/fixture',BODY);ssr=request('GET','/ssr')
        time.sleep(.25)
        delta=records('requests.jsonl')[before:]; bodies=records('bodies.jsonl')[body_before:]
        if expected:
            require(get[0]==200 and f'PEER:owned:{expected}' in get[1],f'{label}: GET not forwarded to authentic peer, status={get[0]}')
            require(post[0]==200 and f'PEER:owned:{expected}' in post[1],f'{label}: POST not forwarded to authentic peer, status={post[0]}')
            require(ssr[0]==200 and rendered_main(ssr[1])==f'TRUST_OK SSR:PEER:owned:{expected}',f'{label}: SSR trust or authenticated fetch failed status={ssr[0]}')
            require(len(delta)>=3 and all(r['kind']=='owned' and r['generation']==expected and r['cookie'] and r['path']=='/api/fixture' for r in delta),f'{label}: synthetic cookie/peer receipts mismatch')
            require(any(r['method']=='POST' and r['body'] and r['kind']=='owned' and r['generation']==expected for r in bodies),f'{label}: POST body not received')
        else:
            require(not delta and not bodies,f'{label}: unexpected foreign receipts: requests={delta!r}, bodies={bodies!r}')
            require(get[0]>=400 and post[0]>=400,f'{label}: foreign rewrite not refused GET={get[0]} POST={post[0]}')
            require(ssr[0]==200 and rendered_main(ssr[1])=='TRUST_OK SSR_UNAVAILABLE',f'{label}: SSR did not refuse peer status={ssr[0]}')
        note(f'{label}: PASS GET={get[0]} POST={post[0]} SSR={ssr[0]} HTTP requests={len(delta)} cookie_receipts={sum(r["anyCookie"] for r in delta)} body_receipts={sum(r["anyBody"] for r in bodies)}')
    try:
        watcher=launch('watcher',[node,watch_bin,'-p','tsconfig.json','--noClear','--noEmitOnError','--onSuccess','bash ./start-child.sh'])
        first=ready('owned','g1',watcher);note(f'Watcher initial owned generation PID={first["pid"]}')
        next_proc=launch('next',[node,next_bin,'dev','--hostname','127.0.0.1','--port',str(WEB)],cwd=web_dir,extra={
            'API_INTERNAL_URL':f'https://127.0.0.1:{API}', 'NODE_OPTIONS':'--use-openssl-ca',
            'SSL_CERT_FILE':str(scratch/'a.pem'),'SSL_CERT_DIR':str(empty),
            'FIXTURE_CERT':str(scratch/'a.pem'),'FIXTURE_EMPTY':str(empty)})
        wait_for(home_ok,'native Next dev home',timeout=65,process=next_proc)
        exercise('owned initial g1','g1')
        watch_source('broken',broken=True)
        wait_for(closed,'watcher removed old child on compile error',process=watcher)
        note('Native watcher compilation failure released owned port: PASS')
        exercise('absent API',None)
        for kind in ('foreign','plain','no-cert','other-root'):
            peer=launch(kind,[node,scratch/'peer.cjs',kind,'replacement'])
            ready(kind,'replacement',peer)
            if kind=='plain':
                checkpoint=control_checkpoint()
                c=http.client.HTTPConnection('127.0.0.1',API,timeout=5)
                try:
                    c.request('GET','/healthz/ready');r=c.getresponse();r.read()
                    require(r.status==200,'Plaintext fake health positive control failed')
                finally:c.close()
                settle_control('plain','/healthz/ready',checkpoint)
            if kind=='other-root':
                # Positive control: this leaf IS valid when its synthetic alternate root is admitted.
                checkpoint=control_checkpoint()
                control=cmd([node,'-e',"require('node:https').get('https://127.0.0.1:3101/api/fixture',r=>{r.resume();r.on('end',()=>{console.log(r.statusCode);if(r.statusCode!==200)process.exitCode=1;});}).on('error',e=>{console.error(e.code);process.exitCode=1;});"],
                            env={**child_env,'NODE_EXTRA_CA_CERTS':str(scratch/'root.pem')})
                require(control=='200','Alternate-root positive control failed')
                settle_control('other-root','/api/fixture',checkpoint)
            exercise(kind+' replacement',None)
            stop(kind,peer);wait_for(closed,kind+' port release')
        watch_source('g2')
        second=ready('owned','g2',watcher)
        require(second['pid']!=first['pid'],'Watcher did not replace child')
        exercise('owned restored g2','g2')
        note(f'Native watcher authentic replacement: PASS old_pid={first["pid"]} new_pid={second["pid"]}')
        # Distinguish plain transport errors from missing credentials; only the
        # explicit alternate-root positive control may reach any foreign peer.
        rs=records('requests.jsonl')
        foreign=[r for r in rs if r['kind']!='owned']
        foreign_bodies=[r for r in records('bodies.jsonl') if r['kind']!='owned']
        require(len(foreign)==2 and len(foreign_bodies)==2 and {r['kind'] for r in foreign}=={'plain','other-root'} and {r['kind'] for r in foreign_bodies}=={'plain','other-root'} and all(not r['anyCookie'] for r in foreign) and all(not r['anyBody'] for r in foreign_bodies),'Unexpected foreign HTTP receipts')
        note('Final foreign receipt audit: PASS (2 explicit no-credential controls; zero cookie/body; zero forwarded foreign requests)')
        stop('next',next_proc);stop('watcher',watcher);wait_for(closed,'watcher final shutdown')
        note('Pinned mechanism specimen: PASS; actual Offscreen startup/auth/DB and production regression NOT RUN')
    except BaseException:
        note('PINNED SPECIMEN NOT PASS; synthetic logs below (tail only)')
        for label,_ in all_children:
            log=scratch/(label+'.log')
            if log.exists():note(f'--- {label} ---\n'+log.read_text(errors='replace')[-3500:])
        raise
    finally:
        for _,p in reversed(all_children):
            if p.poll() is None:
                try:os.killpg(p.pid,signal.SIGKILL);p.wait(timeout=5)
                except (ProcessLookupError,sp.TimeoutExpired):pass


if __name__ == '__main__':
    try:
        if len(sys.argv)==4 and sys.argv[1]=='--inner': inner(Path(sys.argv[2]),Path(sys.argv[3]))
        elif len(sys.argv)==1: outer()
        else: raise RuntimeError('Unexpected arguments')
    except (RuntimeError, OSError, sp.TimeoutExpired, ValueError) as e:
        note(f'STOP: {e}');sys.exit(1)
