import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { expect, test, vi } from 'vitest';
import { scriptedDatabase, type Statement } from '@offscreen/db/testing';
import { StoredTextRepository } from './stored-text.repository.js';
import { TextStoreService } from './text-store.service.js';
import type { ChainRow, PreparedText, StoredBaseRow } from './store.types.js';
import {
  calculateDigest,
  CHAIN_POLICY,
  CodecBusyError,
  createTextEncoding,
} from '../index.js';
import { TextEncodingService } from '../encoding/text-encoding.service.js';
import { prose } from '../../test/fixtures/prose.js';
const encoding = createTextEncoding();
const encodeFull = (text: string) => encoding.encodeFull(text);
const encodeDelta = (text: string, baseText: string) =>
  encoding.encodeDelta(text, baseText);

const store = new TextStoreService(new StoredTextRepository(), encoding);
const prepareText = store.prepareText.bind(store);
const putTexts = store.putTexts.bind(store);
const readTexts = store.readTexts.bind(store);
const eraseScope = store.eraseScope.bind(store);
const findLiveTextsByDigest = store.findLiveTextsByDigest.bind(store);

const scopeId = randomUUID();

const has = (statement: Statement, fragment: string) =>
  statement.text.includes(fragment);

/** The store's own statements for putTexts; `bases` are read only when a text names a base. */
function putServer({
  erased = false,
  bases,
  stores = true,
}: {
  erased?: boolean;
  bases?: readonly StoredBaseRow[];
  stores?: boolean;
} = {}) {
  return scriptedDatabase([
    { statement: 'insert into text_scope', values: [scopeId] },
    {
      statement: 'select erased_at is not null',
      values: [scopeId],
      answer: [{ erased }],
    },
    ...(bases === undefined
      ? []
      : [
          {
            statement: 'from stored_text b',
            values: [scopeId],
            times: 1,
            answer: bases,
          },
        ]),
    ...(stores
      ? [
          {
            statement: 'insert into "stored_text"',
            values: [scopeId],
            times: 1,
          },
        ]
      : []),
  ]);
}

async function put(
  server: ReturnType<typeof scriptedDatabase>,
  prepared: readonly PreparedText[],
) {
  return server.db.transaction((tx) => putTexts(tx, scopeId, prepared));
}

const inserts = (server: ReturnType<typeof scriptedDatabase>) =>
  server.statements.filter((s) => has(s, 'insert into "stored_text"'));

/** The values of the one insert. */
function inserted(server: ReturnType<typeof scriptedDatabase>) {
  const [insert, ...more] = inserts(server);
  assert.ok(insert);
  assert.equal(more.length, 0);
  return insert.values;
}

const frames = (values: readonly unknown[]) =>
  values.filter((v) => Buffer.isBuffer(v));

const baseRow = (
  id: string,
  text: string,
  overrides: Partial<StoredBaseRow> = {},
): StoredBaseRow => ({
  id,
  digest: calculateDigest(text),
  depth: 0,
  chain_bytes: 0,
  live_dependents: '0',
  ...overrides,
});

test('TV-28 TV-58 prepareText of a text with no base prepares the full frame, digest and byte length without a database', async () => {
  const text = 'héllo wörld';
  const prepared = await prepareText(text);
  assert.equal(prepared.digest, calculateDigest(text));
  assert.equal(prepared.byteLength, Buffer.byteLength(text, 'utf8'));
  assert.equal(prepared.base, undefined);
  assert.deepEqual(prepared.full, await encodeFull(text));
});

test('TV-28 TV-58 prepareText of a text equal to its base prepares only the full frame', async () => {
  const text = prose(2000);
  const prepared = await prepareText(text, { id: randomUUID(), text });
  assert.equal(prepared.base, undefined);
  assert.ok(prepared.full);
});

test('TV-28 TV-79 prepareText of a small edit keeps the delta alone, and of a large edit also prepares the full frame', async () => {
  const id = randomUUID();
  const base = prose(40_000);
  const small = await prepareText(`${base}!`, { id, text: base });
  assert.equal(small.base?.id, id);
  assert.equal(small.base.digest, calculateDigest(base));
  assert.equal(small.full, undefined);

  const large = await prepareText(randomBytes(20_000).toString('hex'), {
    id,
    text: base,
  });
  assert.equal(large.base?.id, id);
  assert.ok(large.full);
});

test.each([
  { which: 'text', text: 'lone \ud800', base: 'fine' },
  { which: 'base text', text: 'fine', base: 'lone \ud800' },
])(
  'TV-59 prepareText refuses a $which that is not well-formed',
  async ({ text, base }) => {
    const prepared = prepareText(text, { id: randomUUID(), text: base });

    await expect(prepared).rejects.toThrow(RangeError);
  },
);

test('TV-78 a read is one statement on the executor it was given, and opens no transaction', async () => {
  const { db, statements } = scriptedDatabase([
    { statement: 'stored_text', answer: [], times: 1 },
  ]);

  const read = await readTexts(db, scopeId, ['absent']);

  expect(read).toStrictEqual([{ id: 'absent', state: 'missing' }]);
  expect(statements).toHaveLength(1);
});

test('TV-78 a write leaves the caller to begin and commit', async () => {
  const server = putServer();

  await put(server, [await prepareText('one')]);

  const control = server.statements
    .map(({ text }) => text)
    .filter((text) => /^(begin|commit|rollback|savepoint|release)/.test(text));
  expect(control).toStrictEqual(['begin', 'commit']);
});

test('TV-81 a read the database refuses rejects with its error', async () => {
  const refused = new Error('connection lost');
  const { db } = scriptedDatabase([
    { statement: 'stored_text', answer: refused, times: 1 },
  ]);

  const read = readTexts(db, scopeId, ['one']);

  await expect(read).rejects.toMatchObject({ cause: refused });
});

test('TV-29 TV-60 putTexts with nothing to store creates the scope, inserts no texts and returns no ids', async () => {
  const server = putServer({ stores: false });
  assert.deepEqual(await put(server, []), { erased: false, ids: [] });
});

test('TV-29 putTexts stores a text without a base as a full frame in one insert and returns the ids in input order', async () => {
  const server = putServer();
  const prepared = [await prepareText('one'), await prepareText('two')];
  const result = await put(server, prepared);
  assert.equal(result.erased, false);
  assert.equal(result.ids.length, 2);
  assert.notEqual(result.ids[0], result.ids[1]);
  const [insert] = inserts(server);
  assert.ok(insert);
  assert.ok(insert.values.includes(result.ids[0]));
  assert.ok(insert.values.includes(result.ids[1]));
  assert.ok(insert.values.includes(calculateDigest('one')));
});

async function deltaPrepared(baseId: string) {
  const base = prose(40_000);
  const prepared = await prepareText(`${base}!`, { id: baseId, text: base });
  assert.ok(prepared.base);
  return { base, prepared, delta: prepared.base.delta.payload };
}

test('TV-29 TV-61 putTexts keeps a prepared delta against a live base of the scope with the prepared digest', async () => {
  const baseId = randomUUID();
  const { base, prepared, delta } = await deltaPrepared(baseId);
  const server = putServer({ bases: [baseRow(baseId, base)] });
  await put(server, [prepared]);
  const values = inserted(server);
  assert.ok(values.includes(baseId));
  assert.ok(frames(values).some((v) => v.equals(delta)));
});

test('TV-29 TV-61 TV-62 putTexts falls back to the full frame when the base is missing, erased or of another digest', async () => {
  const baseId = randomUUID();
  const { base, prepared, delta } = await deltaPrepared(baseId);
  const cases = {
    'missing or erased base (no live row)': [],
    'base with another digest': [baseRow(baseId, base, { digest: 'other' })],
  };
  for (const [name, bases] of Object.entries(cases)) {
    const server = putServer({ bases });
    await put(server, [prepared]);
    const values = inserted(server);
    assert.ok(!values.includes(baseId), name);
    assert.ok(
      frames(values).some((v) => !v.equals(delta)),
      name,
    );
  }
});

test('TV-29 TV-61 TV-62 putTexts falls back to the full frame at the depth limit, at the dependent limit and over the chain-bytes limit', async () => {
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
    assert.ok(!inserted(server).includes(baseId), name);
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
  assert.ok(inserted(server).includes(baseId));
});

test('TV-29 TV-61 dependents added earlier in one batch count against the same base', async () => {
  const baseId = randomUUID();
  const { base, prepared, delta } = await deltaPrepared(baseId);
  const server = putServer({
    bases: [
      baseRow(baseId, base, {
        live_dependents: String(CHAIN_POLICY.maxDependents - 1),
      }),
    ],
  });
  const { ids } = await put(server, [prepared, prepared]);
  assert.equal(ids.length, 2);
  const values = inserted(server);
  const [first, second, ...more] = frames(values);
  assert.ok(first && second && more.length === 0);
  // The first kept the delta (the base id appears once); the second was stored in full.
  assert.equal(values.filter((v) => v === baseId).length, 1);
  assert.ok(first.equals(delta));
  assert.ok(!second.equals(delta));
});

test('TV-29 TV-61 a kept delta is stored one deeper than its base, with its bytes added to the chain', async () => {
  const baseId = randomUUID();
  const { base, prepared, delta } = await deltaPrepared(baseId);
  const server = putServer({
    bases: [baseRow(baseId, base, { depth: 7, chain_bytes: 1_234 })],
  });
  await put(server, [prepared]);
  const values = inserted(server);
  assert.ok(values.includes(8));
  assert.ok(values.includes(1_234 + delta.length));
});

test('TV-29 TV-61 TV-62 putTexts encodes the full frame itself when the prepared delta is refused and none was prepared', async () => {
  const baseId = randomUUID();
  const { base, prepared } = await deltaPrepared(baseId);
  assert.equal(prepared.full, undefined);
  const server = putServer({ bases: [baseRow(baseId, base, { depth: 32 })] });
  await put(server, [prepared]);
  const full = await encodeFull(prepared.text);
  assert.ok(frames(inserted(server)).some((v) => v.equals(full.payload)));
});

test('TV-30 TV-34 TV-63 putTexts into an erased scope stores tombstones with no frame and no base, and reports the scope erased', async () => {
  const baseId = randomUUID();
  const { prepared } = await deltaPrepared(baseId);
  // The bases of an erased scope are not even read: such a statement would be refused.
  const server = putServer({ erased: true });
  const result = await put(server, [prepared, await prepareText('plain')]);
  assert.equal(result.erased, true);
  assert.equal(result.ids.length, 2);
  const values = inserted(server);
  assert.ok(!values.some((v) => Buffer.isBuffer(v)), 'no frame is stored');
  assert.ok(!values.includes(baseId), 'no base is kept');
  assert.ok(values.includes(prepared.digest));
  // The scope exists before its erased mark is read, and both before the texts.
  assert.deepEqual(
    server.queries().map((q) => q.text.trim().split(/\s+/)[0]),
    ['insert', 'select', 'insert'],
  );
});

// readTexts

async function chainRows(texts: readonly string[], ids: readonly string[]) {
  // Root first: texts[0] is a full frame, each later text a delta against the one before.
  const rows: Omit<ChainRow, 'target'>[] = [];
  for (const [i, text] of texts.entries()) {
    const before = texts[i - 1];
    const frame =
      before === undefined
        ? await encodeFull(text)
        : await encodeDelta(text, before);
    rows.push({
      id: at(ids, i),
      digest: calculateDigest(text),
      base_id: ids[i - 1] ?? null,
      encoding: frame.encoding,
      payload: frame.payload,
      erased_at: null,
    });
  }
  return rows;
}

const withTarget = (
  target: string,
  rows: readonly Omit<ChainRow, 'target'>[],
) => rows.map((row) => ({ ...row, target }));

function at<T>(items: readonly T[], i: number): T {
  const item = items[i];
  assert.ok(item !== undefined);
  return item;
}

/** One statement reads every chain, bounded to 33 rows each. */
function readServer(rows: readonly Record<string, unknown>[]) {
  return scriptedDatabase([
    {
      statement: 'with recursive',
      values: [scopeId, 32],
      times: 1,
      answer: rows,
    },
  ]);
}

test('TV-31 TV-32 TV-64 readTexts decodes a chain root first and reads present texts, including the empty text', async () => {
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  const texts = [prose(3000), `${prose(3000)} edit`, `${prose(3000)} edit two`];
  const [, , last] = ids;
  const empty = randomUUID();
  const emptyFrame = await encodeFull('');
  const rows = [
    ...withTarget(at(ids, 2), await chainRows(texts, ids)),
    {
      target: empty,
      id: empty,
      digest: calculateDigest(''),
      base_id: null,
      encoding: emptyFrame.encoding,
      payload: emptyFrame.payload,
      erased_at: null,
    },
  ];
  const server = readServer(rows);
  const read = await readTexts(server.db, scopeId, [at(ids, 2), empty]);
  assert.deepEqual(read, [
    { id: last, state: 'present', text: texts[2] },
    { id: empty, state: 'present', text: '' },
  ]);
});

test('TV-31 readTexts of no ids issues no statement', async () => {
  const { db } = scriptedDatabase();
  assert.deepEqual(await readTexts(db, scopeId, []), []);
});

test('TV-31 TV-65 readTexts answers duplicate ids in input order and an unknown id as missing', async () => {
  const id = randomUUID();
  const unknown = randomUUID();
  const [row] = await chainRows(['abc'], [id]);
  assert.ok(row);
  const server = readServer(withTarget(id, [row]));
  assert.deepEqual(await readTexts(server.db, scopeId, [unknown, id, id]), [
    { id: unknown, state: 'missing' },
    { id, state: 'present', text: 'abc' },
    { id, state: 'present', text: 'abc' },
  ]);
});

test('TV-31 TV-65 readTexts reads a text whose chain does not end in it as missing', async () => {
  const id = randomUUID();
  const other = randomUUID();
  const [row] = await chainRows(['abc'], [other]);
  assert.ok(row);
  const server = readServer(withTarget(id, [row]));
  assert.deepEqual(await readTexts(server.db, scopeId, [id]), [
    { id, state: 'missing' },
  ]);
});

test('TV-31 readTexts reads an erased target as erased without decoding', async () => {
  const id = randomUUID();
  const server = readServer([
    {
      target: id,
      id,
      digest: calculateDigest('x'),
      base_id: null,
      encoding: 'raw',
      payload: null,
      erased_at: '2026-01-01T00:00:00Z',
    },
  ]);
  assert.deepEqual(await readTexts(server.db, scopeId, [id]), [
    { id, state: 'erased' },
  ]);
});

test('TV-31 TV-66 TV-67 readTexts reads a text with a wrong digest, a broken chain or an erased base as corrupt, for that id only', async () => {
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
  assert.ok(goodRow && badRow && rootRow && deltaRow);
  assert.ok(erasedRoot && erasedDelta);
  const server = readServer([
    ...withTarget(good, [goodRow]),
    ...withTarget(badDigest, [{ ...badRow, digest: calculateDigest('other') }]),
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
  assert.equal(read[0]?.text, 'fine');
  assert.equal(read[1]?.text, undefined);
});

test('TV-31 TV-42 TV-66 a chain whose walk stopped at 33 rows and still names a base reads as corrupt', async () => {
  const id = randomUUID();
  const [row] = await chainRows(['abc'], [id]);
  assert.ok(row);
  const server = readServer(
    withTarget(id, [{ ...row, base_id: randomUUID() }]),
  );
  assert.deepEqual(await readTexts(server.db, scopeId, [id]), [
    { id, state: 'corrupt' },
  ]);
});

test('TV-42 TV-77 readTexts asks for at most 33 rows per chain and issues one statement for many ids', async () => {
  const ids = Array.from({ length: 50 }, () => randomUUID());
  const server = readServer([]);
  const read = await readTexts(server.db, scopeId, ids);
  assert.equal(read.length, 50);
  assert.ok(read.every(({ state }) => state === 'missing'));
});

test('TV-12 a full frame is prepared beside a delta only from a quarter of the text on', async () => {
  const text = 'x'.repeat(400);
  const full = vi.spyOn(encoding, 'encodeFull');
  for (const [length, frames] of [
    [99, 0],
    [100, 1],
  ] as const) {
    full.mockClear();
    const delta = vi.spyOn(encoding, 'encodeDelta').mockImplementation(() =>
      Promise.resolve({
        encoding: 'zstd-delta' as const,
        payload: Buffer.alloc(length),
      }),
    );
    const prepared = await prepareText(text, { id: randomUUID(), text: 'y' });
    assert.equal(full.mock.calls.length, frames, String(length));
    assert.equal(prepared.full !== undefined, frames === 1);
    delta.mockRestore();
  }
});

test('TV-76 readTexts decodes a shared ancestor once, from the memo, for its dependents', async () => {
  const ids = [randomUUID(), randomUUID(), randomUUID()] as const;
  const texts = [
    'root '.repeat(400),
    'root '.repeat(400) + 'one',
    'root '.repeat(400) + 'two',
  ] as const;
  const [root, one] = await chainRows(texts.slice(0, 2), ids.slice(0, 2));
  const [, two] = await chainRows([texts[0], texts[2]], [ids[0], ids[2]]);
  assert.ok(root && one && two);
  // The second chain's copy of the root does not decode: only the memo can supply it.
  const server = readServer([
    ...withTarget(ids[1], [root, one]),
    ...withTarget(ids[2], [{ ...root, payload: Buffer.from('junk') }, two]),
  ]);
  const read = await readTexts(server.db, scopeId, [ids[1], ids[2]]);
  assert.deepEqual(
    read.map((r) => r.text),
    [texts[1], texts[2]],
  );
});

test('TV-76 readTexts decodes shorter chains first, so a longer one starts from their texts', async () => {
  const ids = [randomUUID(), randomUUID(), randomUUID()] as const;
  const texts = ['ancestor', 'ancestor one', 'ancestor one two'] as const;
  const [a, b, c] = await chainRows(texts, ids);
  assert.ok(a && b && c);
  const junk = Buffer.from('junk');
  const server = readServer([
    ...withTarget(ids[2], [
      { ...a, payload: junk },
      { ...b, payload: junk },
      c,
    ]),
    ...withTarget(ids[1], [a, b]),
  ]);
  const read = await readTexts(server.db, scopeId, [ids[2], ids[1]]);
  assert.deepEqual(
    read.map((r) => r.text),
    [texts[2], texts[1]],
  );
});

test('TV-31 TV-68 readTexts throws CodecBusyError when the codec is full, and reports no text corrupt', async () => {
  const busy = new TextEncodingService({
    thresholdBytes: 0,
    permits: 1,
    maxWaiters: 0,
  });
  const id = randomUUID();
  const [row] = await chainRows(['abc'], [id]);
  assert.ok(row);
  const server = readServer(withTarget(id, [row]));
  const held = busy.encodeFull('the only permit');
  await assert.rejects(
    new TextStoreService(new StoredTextRepository(), busy).readTexts(
      server.db,
      scopeId,
      [id],
    ),
    CodecBusyError,
  );
  await held;
});

// scope

test('TV-34 the store answers whether the scope is erased', async () => {
  const server = scriptedDatabase([
    {
      statement: 'from text_scope',
      values: [scopeId],
      times: 1,
      answer: [{ erased: true }],
    },
  ]);
  assert.equal(await store.isScopeErased(server.db, scopeId), true);
});

test('TV-33 findLiveTextsByDigest of no digests issues no statement', async () => {
  const { db } = scriptedDatabase();
  assert.equal((await findLiveTextsByDigest(db, scopeId, [])).size, 0);
});

test('TV-33 findLiveTextsByDigest maps each digest the store reports to its id in one statement and omits the rest', async () => {
  const id = randomUUID();
  const server = scriptedDatabase([
    {
      statement: 'order by digest, created_at, id',
      values: [scopeId],
      times: 1,
      answer: [{ digest: 'd1', id }],
    },
  ]);
  const found = await findLiveTextsByDigest(server.db, scopeId, ['d1', 'd2']);
  assert.deepEqual([...found], [['d1', id]]);
});

test('TV-35 TV-71 eraseScope marks the scope then erases its live texts in two statements and does no codec work', async () => {
  const server = scriptedDatabase([
    { statement: 'insert into text_scope', values: [scopeId], times: 1 },
    { statement: 'update stored_text', values: [scopeId], times: 1 },
  ]);
  await server.db.transaction((tx) => eraseScope(tx, scopeId));
  assert.match(server.queries()[0]?.text ?? '', /text_scope/);
});
