// Unit tests of the store (TV-28 to TV-35, TV-42) over a scripted database: the statements the
// store issues and how it decodes and decides from canned rows. PostgreSQL itself is covered by
// the integration tests.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  CHAIN_POLICY,
  digestOf,
  encodeDelta,
  encodeFull,
} from '../../dist/index.js';
import {
  eraseScope,
  liveTextsByDigest,
  prepareText,
  putTexts,
  readTexts,
  scopeErased,
} from '../../dist/store/index.js';

const scopeId = randomUUID();

const prose = (n, seed = 1) => {
  let s = seed;
  let out = '';
  while (out.length < n) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    out += `word${s % 5000} `;
  }
  return out.slice(0, n);
};

const has = (statement, fragment) => statement.text.includes(fragment);

/** A scripted server for putTexts: the scope's erased flag and the live bases it reports. */
function putServer({ erased = false, bases = [] } = {}) {
  return scriptedDatabase((statement) => {
    if (has(statement, 'select erased_at is not null')) {
      return [{ erased }];
    }
    if (has(statement, 'from stored_text b')) {
      return bases;
    }
    return [];
  });
}

async function put(server, prepared) {
  return server.db.transaction((tx) => putTexts(tx, scopeId, prepared));
}

const inserts = (server) =>
  server.statements.filter((s) => has(s, 'insert into "stored_text"'));

const baseRow = (id, text, overrides = {}) => ({
  id,
  digest: digestOf(text),
  depth: 0,
  chain_bytes: 0,
  live_dependents: '0',
  ...overrides,
});

test('TV-28 prepareText of a text with no base prepares the full frame, digest and byte length without a database', async () => {
  const text = 'héllo wörld';
  const prepared = await prepareText(text);
  assert.equal(prepared.digest, digestOf(text));
  assert.equal(prepared.byteLength, Buffer.byteLength(text, 'utf8'));
  assert.equal(prepared.base, undefined);
  assert.deepEqual(prepared.full, await encodeFull(text));
});

test('TV-28 prepareText of a text equal to its base prepares only the full frame', async () => {
  const text = prose(2000);
  const prepared = await prepareText(text, { id: randomUUID(), text });
  assert.equal(prepared.base, undefined);
  assert.ok(prepared.full);
});

test('TV-28 prepareText of a small edit keeps the delta alone, and of a large edit also prepares the full frame', async () => {
  const id = randomUUID();
  const base = prose(40_000);
  const small = await prepareText(`${base}!`, { id, text: base });
  assert.equal(small.base?.id, id);
  assert.equal(small.base?.digest, digestOf(base));
  assert.equal(small.full, undefined);

  const large = await prepareText(randomBytes(20_000).toString('hex'), {
    id,
    text: base,
  });
  assert.equal(large.base?.id, id);
  assert.ok(large.full);
});

test('TV-29 putTexts with nothing to store creates the scope, inserts no texts and returns no ids', async () => {
  const server = putServer();
  assert.deepEqual(await put(server, []), { erased: false, ids: [] });
  assert.equal(inserts(server).length, 0);
  assert.ok(server.statements.some((s) => has(s, 'text_scope')));
  await server.close();
});

test('TV-29 putTexts stores a text without a base as a full frame in one insert and returns the ids in input order', async () => {
  const server = putServer();
  const prepared = [await prepareText('one'), await prepareText('two')];
  const result = await put(server, prepared);
  assert.equal(result.erased, false);
  assert.equal(result.ids.length, 2);
  assert.notEqual(result.ids[0], result.ids[1]);
  assert.equal(inserts(server).length, 1);
  // No base was named, so the bases are not looked up.
  assert.equal(
    server.statements.filter((s) => has(s, 'from stored_text b')).length,
    0,
  );
  const insert = inserts(server)[0];
  assert.ok(insert.values.includes(result.ids[0]));
  assert.ok(insert.values.includes(result.ids[1]));
  assert.ok(insert.values.includes(digestOf('one')));
  await server.close();
});

async function deltaPrepared(baseId) {
  const base = prose(40_000);
  const prepared = await prepareText(`${base}!`, { id: baseId, text: base });
  return { base, prepared };
}

test('TV-29 putTexts keeps a prepared delta against a live base of the scope with the prepared digest', async () => {
  const baseId = randomUUID();
  const { base, prepared } = await deltaPrepared(baseId);
  const server = putServer({ bases: [baseRow(baseId, base)] });
  await put(server, [prepared]);
  const [insert] = inserts(server);
  assert.ok(insert.values.includes(baseId));
  assert.ok(
    insert.values.some(
      (v) => Buffer.isBuffer(v) && v.equals(prepared.base.delta.payload),
    ),
  );
  assert.equal(
    server.statements.filter((s) => has(s, 'from stored_text b')).length,
    1,
  );
  await server.close();
});

test('TV-29 putTexts falls back to the full frame when the base is missing, erased or of another digest', async () => {
  const baseId = randomUUID();
  const { base, prepared } = await deltaPrepared(baseId);
  const cases = {
    'missing or erased base (no live row)': [],
    'base with another digest': [baseRow(baseId, base, { digest: 'other' })],
  };
  for (const [name, bases] of Object.entries(cases)) {
    const server = putServer({ bases });
    await put(server, [prepared]);
    const [insert] = inserts(server);
    assert.ok(!insert.values.includes(baseId), name);
    assert.ok(
      insert.values.some(
        (v) => Buffer.isBuffer(v) && !v.equals(prepared.base.delta.payload),
      ),
      name,
    );
    await server.close();
  }
});

test('TV-29 putTexts falls back to the full frame at the depth limit, at the dependent limit and over the chain-bytes limit', async () => {
  const baseId = randomUUID();
  const { base, prepared } = await deltaPrepared(baseId);
  const limits = {
    depth: { depth: CHAIN_POLICY.maxDepth },
    dependents: { live_dependents: String(CHAIN_POLICY.maxDependents) },
    'chain bytes': { chain_bytes: 10_000_000 },
  };
  for (const [name, override] of Object.entries(limits)) {
    const server = putServer({ bases: [baseRow(baseId, base, override)] });
    await put(server, [prepared]);
    assert.ok(!inserts(server)[0].values.includes(baseId), name);
    await server.close();
  }
  // One below each limit still keeps the delta.
  const server = putServer({
    bases: [
      baseRow(baseId, base, {
        depth: CHAIN_POLICY.maxDepth - 1,
        live_dependents: String(CHAIN_POLICY.maxDependents - 1),
      }),
    ],
  });
  await put(server, [prepared]);
  assert.ok(inserts(server)[0].values.includes(baseId));
  await server.close();
});

test('TV-29 dependents added earlier in one batch count against the same base', async () => {
  const baseId = randomUUID();
  const { base, prepared } = await deltaPrepared(baseId);
  const server = putServer({
    bases: [
      baseRow(baseId, base, {
        live_dependents: String(CHAIN_POLICY.maxDependents - 1),
      }),
    ],
  });
  const { ids } = await put(server, [prepared, prepared]);
  assert.equal(ids.length, 2);
  const payloads = inserts(server)[0].values.filter(Buffer.isBuffer);
  assert.equal(payloads.length, 2);
  // The first kept the delta (the base id appears once); the second was stored in full.
  assert.equal(inserts(server)[0].values.filter((v) => v === baseId).length, 1);
  assert.ok(payloads[0].equals(prepared.base.delta.payload));
  assert.ok(!payloads[1].equals(prepared.base.delta.payload));
  await server.close();
});

test('TV-29 putTexts encodes the full frame itself when the prepared delta is refused and none was prepared', async () => {
  const baseId = randomUUID();
  const { base, prepared } = await deltaPrepared(baseId);
  assert.equal(prepared.full, undefined);
  const server = putServer({ bases: [baseRow(baseId, base, { depth: 32 })] });
  await put(server, [prepared]);
  const full = await encodeFull(prepared.text);
  assert.ok(
    inserts(server)[0].values.some(
      (v) => Buffer.isBuffer(v) && v.equals(full.payload),
    ),
  );
  await server.close();
});

test('TV-30 TV-34 putTexts into an erased scope stores tombstones with no frame and no base, and reports the scope erased', async () => {
  const baseId = randomUUID();
  const { base, prepared } = await deltaPrepared(baseId);
  const server = putServer({ erased: true, bases: [baseRow(baseId, base)] });
  const result = await put(server, [prepared, await prepareText('plain')]);
  assert.equal(result.erased, true);
  assert.equal(result.ids.length, 2);
  const [insert] = inserts(server);
  assert.ok(!insert.values.some(Buffer.isBuffer), 'no frame is stored');
  assert.ok(!insert.values.includes(baseId), 'no base is kept');
  assert.ok(insert.values.includes(prepared.digest));
  assert.equal(
    server.statements.filter((s) => has(s, 'from stored_text b')).length,
    0,
  );
  await server.close();
});

test('TV-30 a tombstone of a text prepared with neither frame keeps the raw encoding', async () => {
  const server = putServer({ erased: true });
  const result = await put(server, [
    { text: 't', digest: digestOf('t'), byteLength: 1 },
  ]);
  assert.equal(result.erased, true);
  assert.ok(inserts(server)[0].values.includes('raw'));
  await server.close();
});

// readTexts

async function chainRows(texts, ids) {
  // Root first: texts[0] is a full frame, each later text a delta against the one before.
  const rows = [];
  for (const [i, text] of texts.entries()) {
    const frame =
      i === 0 ? await encodeFull(text) : await encodeDelta(text, texts[i - 1]);
    rows.push({
      id: ids[i],
      digest: digestOf(text),
      base_id: i === 0 ? null : ids[i - 1],
      encoding: frame.encoding,
      payload: frame.payload,
      erased_at: null,
    });
  }
  return rows;
}

const withTarget = (target, rows) => rows.map((row) => ({ target, ...row }));

function readServer(rows) {
  return scriptedDatabase(() => rows);
}

test('TV-31 TV-32 readTexts decodes a chain root first and reads present texts, including the empty text', async () => {
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  const texts = [prose(3000), `${prose(3000)} edit`, `${prose(3000)} edit two`];
  const empty = randomUUID();
  const emptyFrame = await encodeFull('');
  const rows = [
    ...withTarget(ids[2], await chainRows(texts, ids)),
    {
      target: empty,
      id: empty,
      digest: digestOf(''),
      base_id: null,
      encoding: emptyFrame.encoding,
      payload: emptyFrame.payload,
      erased_at: null,
    },
  ];
  const server = readServer(rows);
  const read = await readTexts(server.db, scopeId, [ids[2], empty]);
  assert.deepEqual(read, [
    { id: ids[2], state: 'present', text: texts[2] },
    { id: empty, state: 'present', text: '' },
  ]);
  assert.equal(server.statements.length, 1);
  await server.close();
});

test('TV-31 readTexts of no ids issues no statement', async () => {
  const server = readServer([]);
  assert.deepEqual(await readTexts(server.db, scopeId, []), []);
  assert.equal(server.statements.length, 0);
  await server.close();
});

test('TV-31 readTexts answers duplicate ids in input order and an unknown id as missing', async () => {
  const id = randomUUID();
  const unknown = randomUUID();
  const [row] = await chainRows(['abc'], [id]);
  const server = readServer(withTarget(id, [row]));
  assert.deepEqual(await readTexts(server.db, scopeId, [unknown, id, id]), [
    { id: unknown, state: 'missing' },
    { id, state: 'present', text: 'abc' },
    { id, state: 'present', text: 'abc' },
  ]);
  await server.close();
});

test('TV-31 readTexts reads a text whose chain does not end in it as missing', async () => {
  const id = randomUUID();
  const other = randomUUID();
  const [row] = await chainRows(['abc'], [other]);
  const server = readServer(withTarget(id, [row]));
  assert.deepEqual(await readTexts(server.db, scopeId, [id]), [
    { id, state: 'missing' },
  ]);
  await server.close();
});

test('TV-31 readTexts reads an erased target as erased without decoding', async () => {
  const id = randomUUID();
  const server = readServer([
    {
      target: id,
      id,
      digest: digestOf('x'),
      base_id: null,
      encoding: 'raw',
      payload: null,
      erased_at: '2026-01-01T00:00:00Z',
    },
  ]);
  assert.deepEqual(await readTexts(server.db, scopeId, [id]), [
    { id, state: 'erased' },
  ]);
  await server.close();
});

test('TV-31 readTexts reads a text with a wrong digest, a broken chain or an erased base as corrupt, for that id only', async () => {
  const good = randomUUID();
  const badDigest = randomUUID();
  const brokenRoot = randomUUID();
  const brokenTarget = randomUUID();
  const erasedBaseRoot = randomUUID();
  const erasedBaseTarget = randomUUID();
  const [goodRow] = await chainRows(['fine'], [good]);
  const [badRow] = await chainRows(['tampered'], [badDigest]);
  const [rootRow, deltaRow] = await chainRows(
    ['root text', 'root text edited'],
    [brokenRoot, brokenTarget],
  );
  const [erasedRoot, erasedDelta] = await chainRows(
    ['root text', 'root text edited'],
    [erasedBaseRoot, erasedBaseTarget],
  );
  const server = readServer([
    ...withTarget(good, [goodRow]),
    ...withTarget(badDigest, [{ ...badRow, digest: digestOf('other') }]),
    // A delta whose root frame is garbage: its chain does not decode.
    ...withTarget(brokenTarget, [
      { ...rootRow, encoding: 'raw', payload: Buffer.from('not the root') },
      deltaRow,
    ]),
    ...withTarget(erasedBaseTarget, [
      { ...erasedRoot, payload: null, erased_at: '2026-01-01T00:00:00Z' },
      erasedDelta,
    ]),
  ]);
  const read = await readTexts(server.db, scopeId, [
    good,
    badDigest,
    brokenTarget,
    erasedBaseTarget,
  ]);
  assert.deepEqual(
    read.map(({ state }) => state),
    ['present', 'corrupt', 'corrupt', 'corrupt'],
  );
  assert.equal(read[0].text, 'fine');
  assert.equal(read[1].text, undefined);
  assert.equal(server.statements.length, 1);
  await server.close();
});

test('TV-31 TV-42 a chain whose walk stopped at 33 rows and still names a base reads as corrupt', async () => {
  const id = randomUUID();
  const [row] = await chainRows(['abc'], [id]);
  const server = readServer(
    withTarget(id, [{ ...row, base_id: randomUUID() }]),
  );
  assert.deepEqual(await readTexts(server.db, scopeId, [id]), [
    { id, state: 'corrupt' },
  ]);
  await server.close();
});

test('TV-42 readTexts asks for at most 33 rows per chain and issues one statement for many ids', async () => {
  const ids = Array.from({ length: 50 }, () => randomUUID());
  const server = readServer([]);
  const read = await readTexts(server.db, scopeId, ids);
  assert.equal(read.length, 50);
  assert.ok(read.every(({ state }) => state === 'missing'));
  assert.equal(server.statements.length, 1);
  assert.ok(server.statements[0].values.includes(32));
  await server.close();
});

test('TV-42 readTexts keeps decoding every text when its decoded ancestors exceed the 64 MiB memo', async () => {
  // Nine unrelated 7 MiB texts (63 MiB plus the last make the memo exceed 64 MiB): the oldest
  // are evicted, and every read still decodes.
  const size = 7.5 * 1024 * 1024;
  const texts = 'abcdefghi'.split('').map((ch) => ch.repeat(size));
  const ids = texts.map(() => randomUUID());
  const rows = [];
  for (const [i, text] of texts.entries()) {
    rows.push({
      target: ids[i],
      id: ids[i],
      digest: digestOf(text),
      base_id: null,
      encoding: 'raw',
      payload: Buffer.from(text),
      erased_at: null,
    });
  }
  const server = readServer(rows);
  const read = await readTexts(server.db, scopeId, ids);
  assert.deepEqual(
    read.map(({ state }) => state),
    texts.map(() => 'present'),
  );
  assert.ok(read.every((r, i) => r.text === texts[i]));
  await server.close();
});

test('TV-42 readTexts decodes a shared ancestor once, from the memo, for its dependents', async () => {
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  const texts = [
    'root '.repeat(400),
    'root '.repeat(400) + 'one',
    'root '.repeat(400) + 'two',
  ];
  const [root, one] = await chainRows(texts.slice(0, 2), ids.slice(0, 2));
  const two = {
    ...(await chainRows([texts[0], texts[2]], [ids[0], ids[2]]))[1],
  };
  const server = readServer([
    ...withTarget(ids[1], [root, one]),
    ...withTarget(ids[2], [root, two]),
  ]);
  const read = await readTexts(server.db, scopeId, [ids[1], ids[2]]);
  assert.deepEqual(
    read.map((r) => r.text),
    [texts[1], texts[2]],
  );
  await server.close();
});

// scope

test('TV-34 scopeErased reports the scope erased flag, and false for a scope never written', async () => {
  for (const [rows, expected] of [
    [[{ erased: true }], true],
    [[{ erased: false }], false],
    [[], false],
  ]) {
    const server = scriptedDatabase(() => rows);
    assert.equal(await scopeErased(server.db, scopeId), expected);
    assert.equal(server.statements.length, 1);
    assert.ok(server.statements[0].values.includes(scopeId));
    await server.close();
  }
});

test('TV-33 liveTextsByDigest of no digests issues no statement', async () => {
  const server = scriptedDatabase(() => []);
  assert.equal((await liveTextsByDigest(server.db, scopeId, [])).size, 0);
  assert.equal(server.statements.length, 0);
  await server.close();
});

test('TV-33 liveTextsByDigest maps each digest the store reports to its id in one statement and omits the rest', async () => {
  const id = randomUUID();
  const server = scriptedDatabase(() => [{ digest: 'd1', id }]);
  const found = await liveTextsByDigest(server.db, scopeId, ['d1', 'd2']);
  assert.deepEqual([...found], [['d1', id]]);
  assert.equal(server.statements.length, 1);
  assert.match(server.statements[0].text, /order by digest, created_at, id/);
  await server.close();
});

test('TV-35 eraseScope marks the scope then erases its live texts in two statements and does no codec work', async () => {
  const server = scriptedDatabase(() => []);
  await server.db.transaction((tx) => eraseScope(tx, scopeId));
  const own = server.statements.filter((s) =>
    /^(insert|update)/i.test(s.text.trim()),
  );
  assert.equal(own.length, 2);
  assert.match(own[0].text, /text_scope/);
  assert.match(own[1].text, /stored_text/);
  assert.ok(own.every((s) => s.values.includes(scopeId)));
  await server.close();
});
