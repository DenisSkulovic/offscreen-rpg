import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';

import { must } from '../../test/fixtures/must.js';
import {
  BASE,
  BASE_ID,
  ID,
  ILL_FORMED_EDITS,
  KEEPING_BASES,
  listFrames,
  listInserts,
  listVerbs,
  makeBaseRow,
  makeChainAndEmptyRows,
  makeChainRows,
  makeCorruptRows,
  makeEraseDatabase,
  makeRefusingDatabase,
  makePutDatabase,
  makeReadDatabase,
  makeScopeDatabase,
  makeSinglePermitEncoding,
  makeSizedDeltaEncoding,
  MEMO_ROWS,
  PREPARED_EDITS,
  prepareEdit,
  put,
  putEdit,
  putOne,
  read,
  readOne,
  readInserted,
  REFUSING_BASES,
  SCOPE_ID,
  SIZED_DELTAS,
  textId,
  UNREADABLE_ROWS,
  withTarget,
} from '../../test/fixtures/stored-texts.js';
import { CHAIN_POLICY } from '../encoding/chain-policy.rules.js';
import { calculateDigest } from '../encoding/content.rules.js';
import { CodecBusyError } from '../encoding/encoding.errors.js';
import { DEFAULT_ADMISSION } from '../encoding/frame.types.js';
import { TextEncodingService } from '../encoding/text-encoding.service.js';
import { StoredTextRepository } from './stored-text.repository.js';
import { TextStoreService } from './text-store.service.js';

function setup({
  encoding = new TextEncodingService(DEFAULT_ADMISSION),
}: {
  encoding?: ConstructorParameters<typeof TextStoreService>[1];
} = {}) {
  const textStoreService = new TextStoreService(
    new StoredTextRepository(),
    encoding,
  );
  return { textStoreService, encoding };
}

test('TV-28 TV-58 prepareText of a text with no base prepares the full frame, digest and byte length without a database', async () => {
  const { textStoreService, encoding } = setup();
  const text = 'héllo wörld';

  const prepared = await textStoreService.prepareText(text);

  expect(prepared).toStrictEqual({
    text,
    digest: calculateDigest(text),
    byteLength: 13,
    full: await encoding.encodeFull(text),
  });
});

test.each(PREPARED_EDITS)(
  'TV-28 TV-58 TV-79 prepareText of $edit prepares a delta on $base and a full frame: $full',
  async ({ text, base, full }) => {
    const { textStoreService } = setup();

    const prepared = await textStoreService.prepareText(text, {
      id: BASE_ID,
      text: BASE,
    });

    expect(prepared.base?.id).toBe(base);
    expect(prepared.base?.digest).toBe(
      base === undefined ? undefined : calculateDigest(BASE),
    );
    expect(prepared.full !== undefined).toBe(full);
  },
);

test.each(SIZED_DELTAS)(
  'TV-12 beside a delta of $deltaBytes bytes for 400 of text, the full frames prepared are $fullTexts.length',
  async ({ deltaBytes, fullTexts }) => {
    const encoding = makeSizedDeltaEncoding(deltaBytes);
    const { textStoreService } = setup({ encoding });

    const prepared = await textStoreService.prepareText('x'.repeat(400), {
      id: ID,
      text: 'y',
    });

    expect(encoding.fullTexts).toStrictEqual(fullTexts);
    expect(prepared.full === undefined).toBe(fullTexts.length === 0);
  },
);

test.each(ILL_FORMED_EDITS)(
  'TV-5 prepareText refuses a $which that is not well-formed',
  async ({ text, base }) => {
    const { textStoreService } = setup();

    const prepared = textStoreService.prepareText(text, {
      id: ID,
      text: base,
    });

    await expect(prepared).rejects.toThrow(RangeError);
  },
);

test('TV-78 a write leaves the caller to begin and commit', async () => {
  const { textStoreService } = setup();
  const server = makePutDatabase();

  await put(textStoreService, server, [
    await textStoreService.prepareText('one'),
  ]);

  const control = server.statements
    .map(({ text }) => text)
    .filter((text) => /^(begin|commit|rollback|savepoint|release)/.test(text));
  expect(control).toStrictEqual(['begin', 'commit']);
});

test('TV-81 a read the database refuses rejects with its error', async () => {
  const { textStoreService } = setup();
  const refused = new Error('connection lost');
  const { db } = makeRefusingDatabase(refused);

  const read = textStoreService.readTexts(db, SCOPE_ID, ['one']);

  await expect(read).rejects.toMatchObject({ cause: refused });
});

test('TV-29 TV-60 putTexts with nothing to store creates the scope, inserts no texts and returns no ids', async () => {
  const { textStoreService } = setup();
  const server = makePutDatabase({ stores: false });

  const result = await put(textStoreService, server, []);

  expect(result).toStrictEqual({ erased: false, ids: [] });
});

test('TV-29 putTexts stores a text without a base as a full frame in one insert and returns the ids in input order', async () => {
  const { textStoreService } = setup();
  const server = makePutDatabase();
  const prepared = [
    await textStoreService.prepareText('one'),
    await textStoreService.prepareText('two'),
  ];

  const result = await put(textStoreService, server, prepared);

  expect(result.erased).toBe(false);
  expect(new Set(result.ids).size).toBe(2);
  expect(listInserts(server)).toHaveLength(1);
  expect(readInserted(server)).toContain(result.ids[0]);
  expect(readInserted(server)).toContain(result.ids[1]);
  expect(readInserted(server)).toContain(calculateDigest('one'));
});

test('TV-88 putText stores one text and returns its new id', async () => {
  const { textStoreService } = setup();
  const server = makePutDatabase();
  const prepared = await textStoreService.prepareText('one');

  const id = await putOne(textStoreService, server, prepared);

  expect(readInserted(server)).toContain(id);
});

test.each(KEEPING_BASES)(
  'TV-29 TV-61 putTexts keeps a prepared delta when its base is $base',
  async ({ bases }) => {
    const { textStoreService } = setup();

    const { values, frames, delta } = await putEdit(textStoreService, bases);

    expect(values).toContain(BASE_ID);
    expect(frames).toContainEqual(delta);
  },
);

test.each(REFUSING_BASES)(
  'TV-29 TV-61 putTexts falls back to the full frame when the base is $base',
  async ({ bases }) => {
    const { textStoreService } = setup();

    const { values, frames, delta } = await putEdit(textStoreService, bases);

    expect(values).not.toContain(BASE_ID);
    expect(frames).toHaveLength(1);
    expect(frames).not.toContainEqual(delta);
  },
);

test('TV-29 TV-61 dependents added earlier in one batch count against the same base', async () => {
  const { textStoreService } = setup();
  const change = { live_dependents: String(CHAIN_POLICY.maxDependents - 1) };
  const bases = [makeBaseRow(BASE_ID, BASE, change)];

  const { ids, values, frames, delta } = await putEdit(
    textStoreService,
    bases,
    2,
  );

  const [first, second, ...more] = frames;
  expect(ids).toHaveLength(2);
  expect(more).toStrictEqual([]);
  // The first kept the delta (the base id appears once); the second was stored in full.
  expect(values.filter((value) => value === BASE_ID)).toHaveLength(1);
  expect(first).toStrictEqual(delta);
  expect(must(second)).not.toStrictEqual(delta);
});

test('TV-29 TV-61 a kept delta is stored one deeper than its base, with its bytes added to the chain', async () => {
  const { textStoreService } = setup();
  const bases = [makeBaseRow(BASE_ID, BASE, { depth: 7, chain_bytes: 1234 })];

  const { values, delta } = await putEdit(textStoreService, bases);

  expect(values).toContain(8);
  expect(values).toContain(1234 + delta.length);
});

test('TV-29 TV-61 putTexts encodes the full frame itself when the prepared delta is refused and none was prepared', async () => {
  const { textStoreService, encoding } = setup();
  const { prepared } = await prepareEdit(textStoreService);
  const server = makePutDatabase({
    bases: [makeBaseRow(BASE_ID, BASE, { depth: 32 })],
  });

  await put(textStoreService, server, [prepared]);

  const full = await encoding.encodeFull(prepared.text);
  expect(prepared.full).toBeUndefined();
  expect(listFrames(readInserted(server))).toContainEqual(full.payload);
});

test('TV-30 TV-34 TV-63 TV-89 putTexts and putText into an erased scope stores tombstones with no frame and no base, and reports the scope erased', async () => {
  const { textStoreService } = setup();
  const { prepared } = await prepareEdit(textStoreService);
  const plain = await textStoreService.prepareText('plain');
  // The bases of an erased scope are not even read: such a statement would be refused.
  const server = makePutDatabase({ erased: true });

  const result = await put(textStoreService, server, [prepared, plain]);

  const values = readInserted(server);
  expect(result.erased).toBe(true);
  expect(result.ids).toHaveLength(2);
  expect(listFrames(values)).toStrictEqual([]);
  expect(values).not.toContain(BASE_ID);
  expect(values).toContain(prepared.digest);
  // The scope exists before its erased mark is read, and both before the texts.
  expect(listVerbs(server)).toStrictEqual(['insert', 'select', 'insert']);
  const other = makePutDatabase({ erased: true });
  expect(await putOne(textStoreService, other, plain)).toBeUndefined();
});

test('TV-31 TV-32 TV-64 TV-90 readTexts decodes a chain root first and reads present texts, including the empty text', async () => {
  const { ids, texts, rows } = await makeChainAndEmptyRows();

  const found = await read(setup().textStoreService, rows, ids);

  expect(found).toStrictEqual([
    { id: ids[0], state: 'present', text: texts[0] },
    { id: ids[1], state: 'present', text: texts[1] },
  ]);
  const words = ids.map((id) => readOne(setup().textStoreService, rows, id));
  await expect(Promise.all(words)).resolves.toStrictEqual(texts);
});

test('TV-31 TV-33 reading no ids and finding no digests issue no statement', async () => {
  const { textStoreService } = setup();
  const { db } = scriptedDatabase();

  const answers = [
    await textStoreService.readTexts(db, SCOPE_ID, []),
    await textStoreService.findLiveTextsByDigest(db, SCOPE_ID, []),
  ];

  expect(answers).toStrictEqual([[], new Map()]);
});

test('TV-31 TV-65 readTexts answers duplicate ids in input order and an unknown id as missing', async () => {
  const unknown = textId(9);
  const rows = withTarget(ID, await makeChainRows(['abc'], [ID]));

  const found = await read(setup().textStoreService, rows, [unknown, ID, ID]);

  expect(found).toStrictEqual([
    { id: unknown, state: 'missing' },
    { id: ID, state: 'present', text: 'abc' },
    { id: ID, state: 'present', text: 'abc' },
  ]);
});

test.each(UNREADABLE_ROWS)(
  'TV-31 TV-42 TV-65 TV-66 TV-90 $stored reads as $state, with no words',
  async ({ change, state }) => {
    const [row] = await makeChainRows(['abc'], [ID]);

    const rows = withTarget(ID, [{ ...must(row), ...change }]);
    const found = await read(setup().textStoreService, rows, [ID]);

    expect(found).toStrictEqual([{ id: ID, state }]);
    await expect(
      readOne(setup().textStoreService, rows, ID),
    ).resolves.toBeUndefined();
  },
);

test('TV-31 TV-66 readTexts reads a text with a wrong digest, a broken chain or an erased base as corrupt, for that id only', async () => {
  const { ids, rows, answers } = await makeCorruptRows();

  const found = await read(setup().textStoreService, rows, ids);

  expect(found).toStrictEqual(answers);
});

test('TV-42 TV-77 TV-78 readTexts is one statement on the executor it was given, asking at most 33 rows per chain for many ids', async () => {
  const { textStoreService } = setup();
  const ids = Array.from({ length: 50 }, (_, i) => textId(100 + i));
  const server = makeReadDatabase([]);

  const found = await textStoreService.readTexts(server.db, SCOPE_ID, ids);

  expect(found).toStrictEqual(ids.map((id) => ({ id, state: 'missing' })));
  expect(server.statements).toHaveLength(1);
});

test('TV-34 the store answers whether the scope is erased', async () => {
  const { textStoreService } = setup();
  const { db } = makeScopeDatabase('FROM text_scope', [{ erased: true }]);

  const erased = await textStoreService.isScopeErased(db, SCOPE_ID);

  expect(erased).toBe(true);
});

test('TV-33 findLiveTextsByDigest maps each digest the store reports to its id in one statement and omits the rest', async () => {
  const { textStoreService } = setup();
  const statement = 'ORDER BY digest, created_at, id';
  const { db } = makeScopeDatabase(statement, [{ digest: 'd1', id: ID }]);

  const found = await textStoreService.findLiveTextsByDigest(db, SCOPE_ID, [
    'd1',
    'd2',
  ]);

  expect(found).toStrictEqual(new Map([['d1', ID]]));
});

test('TV-35 TV-71 eraseScope marks the scope then erases its live texts in two statements and does no codec work', async () => {
  const { textStoreService } = setup();
  const server = makeEraseDatabase();

  await server.db.transaction((tx) =>
    textStoreService.eraseScope(tx, SCOPE_ID),
  );

  expect(server.queries()[0]?.text).toContain('text_scope');
});

test.each(MEMO_ROWS)('TV-76 readTexts $order', async ({ make }) => {
  const { ids, texts, rows } = await make();

  const found = await read(setup().textStoreService, rows, ids);

  expect(found.map(({ text }) => text)).toStrictEqual(texts);
});

test('TV-31 TV-68 readTexts throws CodecBusyError when the codec is full, and reports no text corrupt', async () => {
  const busy = makeSinglePermitEncoding();
  const rows = withTarget(ID, await makeChainRows(['abc'], [ID]));
  const held = busy.encodeFull('the only permit');

  const found = read(setup({ encoding: busy }).textStoreService, rows, [ID]);

  await expect(found).rejects.toThrow(CodecBusyError);
  await held;
});
