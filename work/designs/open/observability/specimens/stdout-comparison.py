#!/usr/bin/env python3
"""Design-only Pino destination comparison; uses an existing disposable npm install.
No network, Kubernetes, repository source writes, production credentials or npm install.
"""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile
import time

FIXTURE = r'''
const pino = require('pino');
if (process.versions.node !== '24.19.0' || pino.version !== '10.4.0') {
  process.stderr.write('Wrong Node or Pino version\n'); process.exit(2);
}
const mode = process.argv[2];
const blocked = process.argv[3] === 'blocked';
const opts = { base: null, level: 'info' };
let sink;
let dropped = 0;
if (mode === 'async-capped') sink = pino.destination({ dest: 1, sync: false, maxLength: 65536 });
if (mode === 'sync-capped') sink = pino.destination({ dest: 1, sync: true, maxLength: 65536 });
if (mode === 'native-stdout') sink = process.stdout;
if (mode === 'guarded-stdout') {
  let failed = false;
  process.stdout.on('error', () => { failed = true; });
  sink = { write(line) {
    if (failed || process.stdout.writableNeedDrain ||
        process.stdout.writableLength + Buffer.byteLength(line) > 65536) {
      dropped++; return;
    }
    try { process.stdout.write(line); } catch { failed = true; }
  }};
}
if (sink && typeof sink.on === 'function') sink.on('drop', () => { dropped++; });
const logger = sink ? pino(opts, sink) : pino(opts);
function report(phase) {
  process.stderr.write(JSON.stringify({phase, rss: process.memoryUsage.rss(),
    pending: process.stdout.writableLength, dropped}) + '\n');
}
report('ready');
const value = 'x'.repeat(1024);
for (let i=0; i<(blocked ? 100000 : 12); i++) logger.info({ sample: value, i }, 'fixture');
report('emitted');
if (blocked) setTimeout(() => { report('exit-intent'); process.exit(0); }, 200);
'''
MODES = ('default', 'async-capped', 'sync-capped', 'native-stdout', 'guarded-stdout')


def run_blocked(fixture, mode, stderr_path):
    start = time.monotonic()
    peak = 0
    with stderr_path.open('wb') as err:
        proc = subprocess.Popen(['node', str(fixture), mode, 'blocked'], stdout=subprocess.PIPE, stderr=err)
        timed_out = False
        try:
            while proc.poll() is None:
                try:
                    for line in Path(f'/proc/{proc.pid}/status').read_text().splitlines():
                        if line.startswith('VmHWM:'):
                            peak = max(peak, int(line.split()[1]) * 1024)
                except FileNotFoundError:
                    pass
                if time.monotonic() - start > 5:
                    timed_out = True
                    proc.kill()
                    break
                time.sleep(.01)
            proc.wait(timeout=2)
        finally:
            if proc.poll() is None:
                proc.kill(); proc.wait()
            proc.stdout.close()  # never drain while child is alive
    reports = []
    for line in stderr_path.read_text().splitlines():
        try: reports.append(json.loads(line))
        except json.JSONDecodeError: pass
    phases = {r['phase']: r for r in reports}
    base = phases.get('ready', {}).get('rss')
    high = max([peak] + [r['rss'] for r in reports])
    growth = None if base is None else round(max(0, high-base)/1048576, 2)
    bounded = growth is not None and growth <= 64
    if mode in ('native-stdout', 'guarded-stdout'):
        bounded = bounded and all(r['pending'] <= 65536 for r in reports)
    passed = not timed_out and proc.returncode == 0 and 'exit-intent' in phases and bounded
    return {'mode':mode, 'blocked_pass':passed, 'timeout':timed_out, 'exit':proc.returncode,
            'elapsed_ms':round((time.monotonic()-start)*1000), 'peak_growth_mib':growth,
            'phases':reports, 'stderr_non_json':[l for l in stderr_path.read_text().splitlines() if not l.startswith('{')]}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('installed', type=Path, help='existing isolated specimen directory with node_modules/pino')
    args = ap.parse_args()
    root = args.installed.resolve(strict=True)
    manifest = root / 'node_modules/pino/package.json'
    if json.loads(manifest.read_text())['version'] != '10.4.0':
        raise SystemExit('Expected pinned Pino 10.4.0')
    if subprocess.check_output(['node','-p','process.versions.node'], text=True).strip() != '24.19.0':
        raise SystemExit('Expected Node 24.19.0')
    with tempfile.TemporaryDirectory(prefix='stdout-comparison-', dir=root) as work:
        fixture = Path(work)/'fixture.cjs'
        fixture.write_text(FIXTURE)
        results=[]
        for mode in MODES:
            normal = subprocess.run(['node',str(fixture),mode,'normal'], capture_output=True, timeout=5, text=True)
            try:
                records = [json.loads(l) for l in normal.stdout.splitlines()]
                normal_pass = normal.returncode == 0 and [r.get('i') for r in records] == list(range(12))
            except (ValueError, TypeError): normal_pass=False
            for attempt in range(1,3):
                result = run_blocked(fixture,mode,Path(work)/'stderr.log')
                result.update(attempt=attempt,normal_pass=normal_pass)
                results.append(result)
                print(json.dumps(result),flush=True)
        eligible = [mode for mode in MODES if all(r['blocked_pass'] and r['normal_pass'] for r in results if r['mode']==mode)]
        print(json.dumps({'eligible_in_this_experiment':eligible,'first_experiment_pass':eligible[0] if eligible else None,
                          'limits':'5s process exit, 64 MiB incremental peak RSS, 64 KiB observed native stdout pending; finite sample only, not a guaranteed native cap, OTLP or app lifecycle proof'}))
        # Distinguish an invalid comparison/control from normal rejection of alternatives.
        if 'guarded-stdout' not in eligible and not eligible:
            raise SystemExit('No candidate passed; return all results, do not select a sink')

if __name__ == '__main__':
    main()
