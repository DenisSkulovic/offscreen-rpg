// DOC-D01-01 T04 (portability): known physical keys copied byte-exact into fresh LocalObjectStorage roots and read by a
// fresh child process through the BUILT packages. Local adapter is fixture-only: no fsync or power-loss claim is made here.
// Expected refs/bytes are hand-built header strings plus exact UTF-8 text hashed with node:crypto, never produced by the encoder under test.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LocalObjectStorage } from '@offscreen/object-storage/testing';
import { TextVersioning } from '../../dist/index.js';
import { DOC, createMemoryOrigin, keyOf, largeBody, record } from '../fixtures/memory-origin.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const builtRoot = pathToFileURL(resolve(here, '../../dist/index.js')).href;
const builtStorage = import.meta.resolve('@offscreen/object-storage/testing');
const sha = (b) => createHash('sha256').update(b).digest('hex');

const owned = [];
const freshRoot = async (label) => {
  const dir = await mkdtemp(join(tmpdir(), `text-v2-portability-${label}-`));
  owned.push(dir);
  return dir;
};
after(async () => {
  for (const dir of owned) await rm(dir, { recursive: true, force: true });
});

const CHILD = `
import { createHash } from 'node:crypto';
const [rootUrl, storageUrl, storageRoot, textId, ...revs] = process.argv.slice(1);
const { TextVersioning } = await import(rootUrl);
const { LocalObjectStorage } = await import(storageUrl);
const svc = new TextVersioning(new LocalObjectStorage(storageRoot));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const out = [];
for (const spec of revs) {
  const [generation, revisionId] = spec.split(':');
  const ref = { format: 'text-v2', textId, generation: Number(generation), revisionId };
  try {
    const { ref: got, parent, text } = await svc.read(ref);
    const body = Buffer.from(text, 'utf8');
    const header = '["offscreen.text-revision.v2","' + got.textId + '",' + got.generation + ',' + (parent ? '"' + parent.revisionId + '"' : 'null') + ']\\n';
    const logical = Buffer.concat([Buffer.from(header, 'ascii'), body]);
    out.push({ ref: got, parent, bodySha: sha(body), logicalSha: sha(logical), length: body.length });
  } catch (e) {
    out.push({ ref, error: e.code });
  }
}
process.stdout.write(JSON.stringify(out) + '\\n');
`;

/** Deterministic small large-Markdown history through the public service on the instrumented origin. */
async function buildFixture(doc = DOC) {
  const origin = createMemoryOrigin();
  const svc = new TextVersioning(origin.store);
  const exp = [];
  let parent = null;
  for (let v = 0; v < 3; v += 1) {
    const body = largeBody(v);
    const rec = record(doc, v + 1, parent, body);
    const ref = v === 0 ? await svc.create(doc, body) : await svc.revise(parent, body);
    assert.deepEqual(ref, rec.ref);
    exp.push(rec);
    parent = ref;
  }
  const [g1, g2, g3] = exp;
  assert.equal(origin.tag(keyOf(g1.ref)), 0, 'genesis is a snapshot');
  assert.equal(origin.tag(keyOf(g2.ref)), 1, 'g2 is a delta');
  assert.equal(origin.tag(keyOf(g3.ref)), 1, 'g3 is a delta');
  assert.equal(origin.anchorOf(keyOf(g3.ref)).revisionId, g1.ref.revisionId, 'anchor is genesis');
  assert.equal(origin.map.size, 3, 'exactly the three known physical keys');
  return { origin, svc, g1, g2, g3 };
}

async function copyKeys(origin, keys, root) {
  const local = new LocalObjectStorage(root);
  for (const key of keys) {
    assert.equal(await local.putIfAbsent(key, origin.raw(key), 'application/octet-stream'), 'written');
  }
  return local;
}

function runChild(script, args) {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script, ...args], {
    timeout: 10_000,
    maxBuffer: 64 * 1024,
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '' },
  });
  assert.equal(r.error, undefined);
  assert.equal(r.signal, null);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const lines = r.stdout.split('\n').filter((l) => l.length > 0);
  assert.equal(lines.length, 1, 'exactly one receipt line');
  return JSON.parse(lines[0]);
}

const specOf = (rec) => `${rec.ref.generation}:${rec.ref.revisionId}`;

test('copied physical keys are read byte-exactly by a fresh child process through the built packages', async () => {
  const { origin, g1, g2, g3 } = await buildFixture();
  const root = await freshRoot('full');
  await copyKeys(origin, origin.map.keys(), root);
  const receipt = runChild(CHILD, [builtRoot, builtStorage, root, DOC, specOf(g3), specOf(g1), specOf(g2)]);
  const expectOne = (rec) => ({
    ref: rec.ref,
    parent: rec.parent,
    bodySha: sha(Buffer.from(rec.text, 'utf8')),
    logicalSha: sha(rec.bytes),
    length: Buffer.byteLength(rec.text, 'utf8'),
  });
  assert.deepEqual(receipt, [expectOne(g3), expectOne(g1), expectOne(g2)]);
  assert.equal(receipt[0].ref.revisionId, sha(g3.bytes));
  assert.equal(receipt[0].logicalSha, receipt[0].ref.revisionId, 'child rebuilt the exact logical bytes');
  // The delta child really needed the anchor: the copied bytes are the fixture bytes.
  for (const key of origin.map.keys()) {
    assert.deepEqual(Buffer.from(await new LocalObjectStorage(root).get(key, 1_114_112)), origin.raw(key));
  }
});

test('anchor absent from the copied root: delta child reports missing; other same-textId store is never accessed', async () => {
  const { origin, g1, g2, g3 } = await buildFixture();
  const other = await buildFixture(); // a second partition holding the same UUID and the same bytes
  other.origin.resetTrace();
  const root = await freshRoot('noanchor');
  const keys = [...origin.map.keys()].filter((k) => k !== keyOf(g1.ref));
  assert.equal(keys.length, 2);
  await copyKeys(origin, keys, root);

  const receipt = runChild(CHILD, [builtRoot, builtStorage, root, DOC, specOf(g3), specOf(g2)]);
  assert.deepEqual(receipt, [
    { ref: g3.ref, error: 'missing' },
    { ref: g2.ref, error: 'missing' },
  ]);

  // In-process: a tracing wrapper over the local adapter shows only the child's own key and the anchor probe.
  const trace = [];
  const local = new LocalObjectStorage(root);
  const traced = {
    get: async (key, max) => {
      trace.push(`get ${key}`);
      return local.get(key, max);
    },
    putIfAbsent: async (...a) => {
      trace.push(`put ${a[0]}`);
      return local.putIfAbsent(...a);
    },
  };
  await assert.rejects(new TextVersioning(traced).read(g3.ref), (e) => e.code === 'missing');
  assert.ok(trace.length > 0 && trace.every((t) => t.startsWith('get ')));
  assert.ok(trace.includes(`get ${keyOf(g1.ref)}`), 'anchor was required');
  assert.deepEqual(other.origin.trace, [], 'the other same-textId store saw zero operations');
});

test('re-encoding the same logical inputs into an independent fresh store yields equal refs and logical bytes', async () => {
  const a = await buildFixture();
  const b = await buildFixture();
  assert.notEqual(a.origin, b.origin);
  assert.notEqual(a.svc, b.svc);
  for (const rec of [a.g1, a.g2, a.g3]) {
    const ra = await a.svc.read(rec.ref);
    const rb = await b.svc.read(rec.ref);
    assert.equal(ra.text, rec.text);
    assert.equal(rb.text, rec.text);
    assert.deepEqual(ra, { ref: rec.ref, parent: rec.parent, text: rec.text });
    assert.deepEqual(ra, rb);
    // Persisted kind per key agrees; physical compressed bytes are deliberately not compared.
    assert.equal(a.origin.tag(keyOf(rec.ref)), b.origin.tag(keyOf(rec.ref)));
  }
  assert.deepEqual([...a.origin.map.keys()].sort(), [...b.origin.map.keys()].sort());
});

test('same textId in an independent fresh root is a separate namespace: a root without it reads missing while the full root reads', async () => {
  const { origin, g1 } = await buildFixture();
  const full = await freshRoot('ns-full');
  const empty = await freshRoot('ns-empty');
  await copyKeys(origin, [keyOf(g1.ref)], full);
  assert.deepEqual(runChild(CHILD, [builtRoot, builtStorage, empty, DOC, specOf(g1)]), [{ ref: g1.ref, error: 'missing' }]);
  const [ok] = runChild(CHILD, [builtRoot, builtStorage, full, DOC, specOf(g1)]);
  assert.equal(ok.logicalSha, g1.ref.revisionId);
});

test('child script is created in no repo path (inline) and a missing root yields missing receipts, not a crash', async () => {
  const { g1 } = await buildFixture();
  const root = await freshRoot('empty');
  await mkdir(join(root, 'unused'), { recursive: true });
  await writeFile(join(root, 'unused', 'note.txt'), 'x');
  const receipt = runChild(CHILD, [builtRoot, builtStorage, root, DOC, specOf(g1)]);
  assert.deepEqual(receipt, [{ ref: g1.ref, error: 'missing' }]);
});
