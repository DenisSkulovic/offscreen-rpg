import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { submitE2Marker } from '../e2-marker-transport.mjs';

const context = 'kind-offscreen-dev';
const namespace = 'offscreen-dev-observability';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const ca = Buffer.from('fixture-ca');
function fixture(t, opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'e2-proxy-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const snapshotPath = join(dir, 'snapshot.json');
  const config = {
    contexts: [{ name: context, context: { cluster: context, user: 'u' } }],
    clusters: [{ name: context, cluster: { server: 'https://127.0.0.1:24443', 'certificate-authority-data': ca.toString('base64'), ...opts.cluster } }],
    users: [{ name: 'u', user: { 'client-certificate-data': Buffer.from('fixture-cert').toString('base64'), 'client-key-data': Buffer.from('fixture-key').toString('base64') } }],
  };
  const bytes = JSON.stringify(config);
  writeFileSync(snapshotPath, bytes, { mode: 0o600 });
  const calls = [];
  const trace = [];
  const clusterIdentity = {
    profileId: 'dev', contextName: context, namespace, snapshotPath, snapshotSha256: hash(bytes),
    tuple: { contextName: context, profileId: 'dev', port: 24443, caSha256: hash(ca) },
  };
  const input = {
    custody: { mode: 'exclusive', fd: 7, assertPreIntentClear(name) { assert.equal(name, context); return true; } },
    clusterIdentity, verifyIdentity: () => opts.guard?.(calls.length) ?? true,
    probePath: '/fixture/probe.py',
    startChild(command, args, options) {
      assert.equal(command, '/usr/bin/python3');
      assert.deepEqual(options.fds, [7]);
      assert.equal(args[3], '/fixture/probe.py');
      const marker = JSON.parse(args[4]);
      assert.equal(BigInt(marker.now) % 1_000_000n, 0n);
      const payloads = Object.fromEntries(['traces', 'logs', 'metrics'].map(kind => [kind, { marker: marker.run, kind }]));
      const outcome = Promise.resolve({ ok: true, stdout: JSON.stringify(payloads) });
      return { outcome, closed: outcome };
    },
    requestImpl(url, options, callback) {
      const kind = url.pathname.split('/').at(-1);
      const req = new EventEmitter();
      req.destroy = () => queueMicrotask(() => req.emit('close'));
      req.end = body => {
        calls.push({ url, options, body: JSON.parse(body) });
        trace.push(`post:${kind}`);
        queueMicrotask(() => {
          const behavior = opts.reply?.(kind) ?? {};
          if (behavior.error) {
            req.emit('error', new Error('fixture-private-error'));
          } else {
            const res = new EventEmitter();
            res.statusCode = behavior.status ?? 200;
            res.complete = behavior.complete ?? true;
            callback(res);
            res.emit('data', Buffer.from(behavior.body ?? '{}'));
            if (behavior.aborted) res.emit('aborted');
            else res.emit('end');
          }
          trace.push(`close:${kind}`);
          req.emit('close');
        });
      };
      return req;
    },
  };
  return { input, calls, trace, snapshotPath };
}

test('E2 submits exactly the three fixed proxy POSTs in settled order, with explicit mTLS and JSON', async t => {
  const f = fixture(t);
  const result = await submitE2Marker(f.input);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(f.trace, ['post:traces', 'close:traces', 'post:logs', 'close:logs', 'post:metrics', 'close:metrics']);
  for (const [i, call] of f.calls.entries()) {
    const kind = ['traces', 'logs', 'metrics'][i];
    assert.equal(call.url.href, `https://127.0.0.1:24443/api/v1/namespaces/${namespace}/services/obs-collector:4318/proxy/v1/${kind}`);
    assert.equal(call.options.method, 'POST');
    assert.equal(call.options.headers['Content-Type'], 'application/json');
    assert.equal(call.options.rejectUnauthorized, true);
    assert.equal(call.options.agent, false);
    assert.deepEqual(call.options.ca, ca);
    assert.equal(call.body.marker, result.markerIds.run);
  }
});

test('E2 refuses wrong profile/context, unsafe TLS, changed snapshot and nonexclusive custody before POST', async t => {
  for (const mode of ['profile', 'context', 'unsafe', 'hash', 'shared', 'foreign-custody']) {
    const f = fixture(t, mode === 'unsafe' ? { cluster: { 'insecure-skip-tls-verify': true } } : {});
    if (mode === 'profile') f.input.clusterIdentity.profileId = 'release';
    if (mode === 'context') f.input.clusterIdentity.contextName = 'other';
    if (mode === 'hash') writeFileSync(f.snapshotPath, '{}');
    if (mode === 'shared') f.input.custody.mode = 'shared';
    if (mode === 'foreign-custody') f.input.custody.assertPreIntentClear = () => { throw new Error('foreign'); };
    assert.equal((await submitE2Marker(f.input)).ok, false, mode);
    assert.equal(f.calls.length, 0, mode);
  }
});

test('E2 stops after the first failed/ambiguous response, does not retry or publish raw errors', async t => {
  for (const reply of [
    { status: 415 }, { status: 307 }, { body: '{' }, { body: '{"partialSuccess":{"rejectedLogRecords":"1"}}' },
    { body: '{"partialSuccess":{"errorMessage":"fixture-private-error"}}' }, { error: true },
    { aborted: true }, { complete: false }, { body: 'x'.repeat(65_537) },
  ]) {
    const f = fixture(t, { reply: kind => kind === 'logs' ? reply : {} });
    const result = await submitE2Marker(f.input);
    assert.equal(result.ok, false, JSON.stringify(reply).slice(0, 100));
    assert.deepEqual(f.calls.map(c => c.body.kind), ['traces', 'logs']);
    assert.ok(result.reasonCode.startsWith('submit-logs-'));
    assert.ok(!JSON.stringify(result).includes('fixture-private-error'));
  }
});

test('E2 refuses identity drift between signal submissions', async t => {
  const f = fixture(t, { guard: count => count === 0 });
  assert.equal((await submitE2Marker(f.input)).ok, false);
  assert.deepEqual(f.calls.map(c => c.body.kind), ['traces']);
});
