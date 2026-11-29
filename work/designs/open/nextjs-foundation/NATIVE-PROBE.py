#!/usr/bin/env python3
"""Owner-run synthetic native Next specimen; not product or deployment proof.

No install, live stack, Docker, DB, credentials or providers. One temporary
ignored fixture, one build, sequential loopback processes; logs outside repo.
"""
import hashlib
import http.client
import http.server
import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess
import tempfile
import threading
import time


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


root = Path(subprocess.check_output(['git', 'rev-parse', '--show-toplevel'], text=True).strip()).resolve()
web = root / 'apps/web'
modules = web / 'node_modules'
next_cli = modules / 'next/dist/bin/next'
require(next_cli.is_file(), 'Installed Next missing; do not install for this probe.')
for pkg, pin in [('next', '16.3.5'), ('react', '19.3.0'), ('react-dom', '19.3.0')]:
    actual = json.loads((modules / pkg / 'package.json').read_text())['version']
    require(actual == pin, f'{pkg} expected {pin}, got {actual}')
base = root / '.offscreen'
require(base.resolve() == base, 'Refuse symlinked fixture parent')
require(subprocess.run(['git', 'check-ignore', '-q', '.offscreen/next-e1-native-probe/example'], cwd=root).returncode == 0,
        'Fixture must be in ignored .offscreen; no fallback location')
if Path('/proc/meminfo').is_file():
    available = re.search(r'^MemAvailable:\s+(\d+) kB', Path('/proc/meminfo').read_text(), re.M)
    require(available and int(available.group(1)) >= 4 * 1024 * 1024,
            'Less than 4 GiB available; do not start a build')
base.mkdir(exist_ok=True)
report = Path(tempfile.mkdtemp(prefix='offscreen-next-native-'))
print(f'Evidence directory: {report}', flush=True)
fixture = Path(tempfile.mkdtemp(prefix='next-e1-native-', dir=base))
# Do not inherit provider tokens, database config, auth secrets, or NODE_OPTIONS.
env = {k: os.environ[k] for k in ('PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR') if k in os.environ}
env.update(NEXT_TELEMETRY_DISABLED='1', NODE_OPTIONS='--max-old-space-size=2048')
node = shutil.which('node', path=env.get('PATH'))
require(node is not None, 'node not found')
children = []
servers = []
results = []


def note(message):
    results.append(message)
    (report / 'receipt.txt').write_text('\n'.join(results) + '\n')
    print(message, flush=True)


def put(path, body):
    dest = fixture / path
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(body)


def launch(args, cwd, variables, name):
    with (report / f'{name}.log').open('wb') as log:
        p = subprocess.Popen(args, cwd=cwd, env={**env, **variables}, stdout=log,
                             stderr=subprocess.STDOUT, start_new_session=True)
    children.append(p)
    return p


def stop(p):
    # Only the process group created by launch(), never pre-existing processes.
    if p.poll() is None:
        try:
            os.killpg(p.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        try:
            p.wait(timeout=10)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(p.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            p.wait(timeout=5)


def request(port, path, headers=None):
    c = http.client.HTTPConnection('127.0.0.1', port, timeout=8)
    try:
        c.request('GET', path, headers=headers or {})
        r = c.getresponse()
        return r.status, r.read(2_000_000).decode('utf-8', errors='replace'), dict(r.getheaders())
    finally:
        c.close()


def fixture_api(label):
    seen = []

    class API(http.server.BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            cookie = self.headers.get('Cookie', '')
            seen.append((self.path, cookie))
            actor = {'fixture_session=a': 'ALPHA', 'fixture_session=b': 'BRAVO'}.get(cookie)
            if self.path != '/api/me' or actor is None:
                self.send_response(401 if self.path == '/api/me' else 404)
                body = b'{}'
            else:
                self.send_response(200)
                body = json.dumps({'actor': f'{label}-{actor}'}).encode()
            self.send_header('Content-Type', 'application/json')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), API)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    servers.append(server)
    return server.server_port, seen


def start_web(server_file, api_port, profile, name):
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    p = launch([node, str(server_file)], server_file.parent,
               {'HOSTNAME': '127.0.0.1', 'PORT': str(port), 'NODE_ENV': 'production',
                'OFFSCREEN_WEB_PROFILE': profile, 'FIXTURE_API_PORT': str(api_port)}, name)
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline and p.poll() is None:
        try:
            status, body, _ = request(port, '/healthz/live')
            if status == 200 and 'NATIVE_FIXTURE_LIVE' in body and p.poll() is None:
                return p, port
        except (OSError, http.client.HTTPException):
            pass
        time.sleep(.25)
    raise RuntimeError(f'{name}: own standalone server did not become live; see log')


try:
    note('HEAD ' + subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip())
    note('NODE ' + subprocess.check_output([node, '--version'], env=env, text=True).strip())
    note('PINS next=16.3.5 react=19.3.0 react-dom=19.3.0; build profile=release-edge')
    (fixture / 'node_modules').symlink_to(modules, target_is_directory=True)
    put('package.json', json.dumps({'name': 'next-e1-native-specimen', 'private': True,
                                    'dependencies': {'next': '16.3.5', 'react': '19.3.0', 'react-dom': '19.3.0'}}))
    put('next.config.mjs', f'''export default {{
  output: 'standalone', outputFileTracingRoot: {json.dumps(str(root))},
  turbopack: {{ root: {json.dumps(str(root))} }}, agentRules: false,
  env: {{ OFFSCREEN_WEB_ARTIFACT_PROFILE: 'release-edge' }},
}};
''')
    put('app/layout.js', 'export default function Layout({children}) { return <html><body>{children}</body></html>; }\n')
    put('app/page.js', 'export default function Page() { return <main>NATIVE_PUBLIC_MARKER</main>; }\n')
    put('binding.js', '''import 'server-only';
export function binding() {
  if (process.env.OFFSCREEN_WEB_PROFILE !== process.env.OFFSCREEN_WEB_ARTIFACT_PROFILE) return null;
  const port = process.env.FIXTURE_API_PORT;
  if (!port || !/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535) return null;
  return `http://127.0.0.1:${port}`;
}
''')
    put('proxy.js', '''import { NextResponse } from 'next/server';
export function proxy(request) {
  const headers = new Headers(request.headers);
  headers.set('x-offscreen-pathname', request.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}
export const config = { matcher: ['/private'] };
''')
    put('app/healthz/live/route.js', '''export const dynamic = 'force-dynamic';
export function GET() { return Response.json({status:'NATIVE_FIXTURE_LIVE'}, {headers:{'Cache-Control':'no-store'}}); }
''')
    put('app/healthz/ready/route.js', '''import { binding } from '../../../binding';
export const dynamic = 'force-dynamic';
export function GET() {
  const ok = !!binding();
  return Response.json({status:ok?'ok':'unavailable'}, {status:ok?200:503, headers:{'Cache-Control':'no-store'}});
}
''')
    put('app/private/page.js', '''import { headers } from 'next/headers';
import { binding } from '../../binding';
export const dynamic = 'force-dynamic';
export default async function Page() {
  const origin = binding();
  if (!origin) return <main>FIXTURE_BINDING_REFUSED</main>;
  const h = await headers();
  const r = await fetch(`${origin}/api/me`, {headers:{cookie:h.get('cookie') || ''},
    cache:'no-store', redirect:'manual', signal:AbortSignal.timeout(5000)});
  if (!r.ok) return <main>FIXTURE_AUTH_REFUSED</main>;
  const result = await r.json();
  return <main>{result.actor}|{h.get('x-offscreen-pathname')}</main>;
}
''')
    build = launch([node, str(next_cli), 'build'], fixture, {'OFFSCREEN_WEB_PROFILE': 'release-edge'}, 'build')
    try:
        code = build.wait(timeout=240)
    except subprocess.TimeoutExpired:
        stop(build)
        raise RuntimeError('isolated build exceeded 240s')
    require(code == 0, f'isolated build exited {code}; see build.log')
    manifest = json.loads((fixture / '.next/routes-manifest.json').read_text())
    rewrites = manifest.get('rewrites', [])
    rules = [rule for group in rewrites.values() for rule in group] if isinstance(rewrites, dict) else rewrites
    require(not any('://' in rule.get('destination', '') for rule in rules), 'unexpected external rewrite')
    standalone = fixture / '.next/standalone' / fixture.relative_to(root)
    server_file = standalone / 'server.js'
    require(server_file.is_file(), 'expected traced monorepo standalone server.js not found')
    # Next standalone does not copy static assets automatically; match runtime packaging.
    shutil.copytree(fixture / '.next/static', standalone / '.next/static', dirs_exist_ok=True)
    digest = hashlib.sha256(server_file.read_bytes()).hexdigest()
    note('PASS one native standalone build without runtime API binding; no external rewrites; server.js sha256=' + digest)
    for label in ('FIRST', 'SECOND'):
        api_port, seen = fixture_api(label)
        p, port = start_web(server_file, api_port, 'release-edge', label.lower())
        try:
            require(request(port, '/healthz/ready')[0] == 200, 'valid runtime readiness failed')
            status, body, _ = request(port, '/')
            require(status == 200 and 'NATIVE_PUBLIC_MARKER' in body and not seen, 'public render contacted API or failed')
            for actor, cookie, other in [('ALPHA', 'a', 'BRAVO'), ('BRAVO', 'b', 'ALPHA')]:
                status, body, headers = request(port, '/private', {'Cookie': f'fixture_session={cookie}', 'x-offscreen-pathname':'SPOOF'})
                require(status == 200 and f'{label}-{actor}' in body and f'{label}-{other}' not in body,
                        'private response identity mismatch')
                require('SPOOF' not in body and '/private' in body and 'fixture_session=' not in body, 'header/cookie serialization boundary failed')
                require('no-store' in next((v for k,v in headers.items() if k.lower() == 'cache-control'), ''), 'private HTML missing no-store')
            status, body, _ = request(port, '/private')
            require(status == 200 and 'FIXTURE_AUTH_REFUSED' in body and f'{label}-ALPHA' not in body and f'{label}-BRAVO' not in body, 'anonymous fixture read exposed identity')
            before = len(seen)
            require(request(port, '/api/me')[0] == 404 and len(seen) == before, 'release Next forwarded a direct browser API request')
            require(seen == [('/api/me','fixture_session=a'),('/api/me','fixture_session=b'),('/api/me','')], 'unexpected upstream request history')
            note(f'PASS {label} same standalone build, runtime loopback binding, public/private/anonymous HTML, spoof overwrite, no direct API proxy')
        finally:
            stop(p)
    api_port, seen = fixture_api('INVALID')
    p, port = start_web(server_file, api_port, 'local-compat', 'invalid')
    try:
        require(request(port, '/healthz/ready')[0] == 503, 'mismatched artifact/profile ready')
        status, body, _ = request(port, '/private', {'Cookie':'fixture_session=a'})
        require(status == 200 and 'FIXTURE_BINDING_REFUSED' in body and not seen, 'invalid binding forwarded credentials')
        require(hashlib.sha256(server_file.read_bytes()).hexdigest() == digest, 'server artifact changed')
        note('PASS mismatched profile 503 readiness, private fetch refused, same server.js bytes')
    finally:
        stop(p)
    note('PASS NATIVE SPECIMEN ONLY: no actual app, browser hydration, gateway, slot, image or live API qualification')
except BaseException as error:
    note(f'STOP {type(error).__name__}: {error}')
    raise
finally:
    for child in reversed(children):
        stop(child)
    for server in servers:
        server.shutdown()
        server.server_close()
    shutil.rmtree(fixture)
    print(f'Return {report / "receipt.txt"}; include build.log or failing server log if STOP.', flush=True)
