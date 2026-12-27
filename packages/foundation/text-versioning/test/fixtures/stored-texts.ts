import { createHash } from 'node:crypto';

import { scriptedDatabase } from '@offscreen/db/testing';
import type { ScriptedDatabase, Statement } from '@offscreen/db/testing';

import { CHAIN_POLICY } from '../../src/encoding/chain-policy.rules.js';
import { calculateDigest } from '../../src/encoding/content.rules.js';
import { DEFAULT_ADMISSION } from '../../src/encoding/frame.types.js';
import { TextEncodingService } from '../../src/encoding/text-encoding.service.js';
import { createTextEncoding } from '../../src/text-encoding.module.js';
import type { TextStoreService } from '../../src/store/text-store.service.js';
import type {
  ChainRow,
  PreparedText,
  StoredBaseRow,
} from '../../src/store/store.types.js';
import { must } from './must.js';
import { prose } from './prose.js';

export const SCOPE_ID = '00000000-0000-4000-8000-0000000000a0';

/** A fixed, distinct text id for each number. */
export function textId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

export const BASE_ID = textId(1);
export const BASE = prose(40_000);
export const ID = textId(2);
/** Hex of chained digests: nothing in it repeats, so it does not compress against the base. */
export const NOISE = Array.from({ length: 625 }, (_, i) =>
  createHash('sha256').update(String(i)).digest('hex'),
).join('');

/** A base row of the scope that holds `text`, with what the case changes. */
export function makeBaseRow(
  id: string,
  text: string,
  changes: Partial<StoredBaseRow> = {},
): StoredBaseRow {
  return {
    id,
    digest: calculateDigest(text),
    depth: 0,
    chain_bytes: 0,
    live_dependents: '0',
    ...changes,
  };
}

/** A chain as stored, root first: a full frame, then a delta against the text before. */
export async function makeChainRows(
  texts: readonly string[],
  ids: readonly string[],
): Promise<Omit<ChainRow, 'target'>[]> {
  const encoding = createTextEncoding();
  const rows: Omit<ChainRow, 'target'>[] = [];
  for (const [i, text] of texts.entries()) {
    const before = texts[i - 1];
    const frame =
      before === undefined
        ? await encoding.encodeFull(text)
        : await encoding.encodeDelta(text, before);
    rows.push({
      id: must(ids[i]),
      digest: calculateDigest(text),
      base_id: ids[i - 1] ?? null,
      encoding: frame.encoding,
      payload: frame.payload,
      erased_at: null,
    });
  }
  return rows;
}

export function withTarget(
  target: string,
  rows: readonly Omit<ChainRow, 'target'>[],
) {
  return rows.map((row) => ({ ...row, target }));
}

/** One statement reads every chain, bounded to 33 rows each. */
export function makeReadDatabase(
  rows: readonly Record<string, unknown>[],
): ScriptedDatabase {
  return scriptedDatabase([
    {
      statement: 'WITH RECURSIVE',
      values: [SCOPE_ID, 32],
      times: 1,
      answer: rows,
    },
  ]);
}

/** The store's own statements for putTexts; `bases` are read only when a text names a base. */
export function makePutDatabase({
  erased = false,
  bases,
  stores = true,
}: {
  readonly erased?: boolean;
  readonly bases?: readonly StoredBaseRow[];
  readonly stores?: boolean;
} = {}): ScriptedDatabase {
  return scriptedDatabase([
    { statement: 'INSERT INTO text_scope', values: [SCOPE_ID] },
    {
      statement: 'SELECT erased_at IS NOT NULL',
      values: [SCOPE_ID],
      answer: [{ erased }],
    },
    ...(bases === undefined
      ? []
      : [
          {
            statement: 'FROM stored_text AS base',
            values: [SCOPE_ID],
            times: 1,
            answer: bases,
          },
        ]),
    ...(stores
      ? [
          {
            statement: 'insert into "stored_text"',
            values: [SCOPE_ID],
            times: 1,
          },
        ]
      : []),
  ]);
}

export function listInserts(server: ScriptedDatabase): Statement[] {
  return server.statements.filter((statement) =>
    statement.text.includes('insert into "stored_text"'),
  );
}

/** The values of the one insert. */
export function readInserted(server: ScriptedDatabase): readonly unknown[] {
  const [insert, ...more] = listInserts(server);
  if (more.length > 0) {
    throw new Error('expected one insert of texts');
  }
  return must(insert, 'an insert of texts').values;
}

export function listFrames(values: readonly unknown[]): Buffer[] {
  return values.filter((value) => Buffer.isBuffer(value));
}

/** A real encoding whose delta is `deltaBytes` long, noting the texts it encodes in full. */
export function makeSizedDeltaEncoding(deltaBytes: number) {
  const fullTexts: string[] = [];
  const real = new TextEncodingService(DEFAULT_ADMISSION);
  return {
    fullTexts,
    encodeFull: async (text: string) => {
      fullTexts.push(text);
      return await real.encodeFull(text);
    },
    encodeDelta: () =>
      Promise.resolve({
        encoding: 'zstd-delta' as const,
        payload: Buffer.alloc(deltaBytes),
      }),
    decodeChain: real.decodeChain.bind(real),
    decodeFrom: real.decodeFrom.bind(real),
  };
}

/** One sound text beside one with a wrong digest, one with a broken chain and one with an erased base. */
export async function makeCorruptRows() {
  const good = textId(10);
  const badDigest = textId(11);
  const broken = [textId(12), textId(13)] as const;
  const erased = [textId(14), textId(15)] as const;
  const texts = ['root text', 'root text edited'];
  const [goodRow] = await makeChainRows(['fine'], [good]);
  const [badRow] = await makeChainRows(['tampered'], [badDigest]);
  const [root, delta] = await makeChainRows(texts, broken);
  const [erasedRoot, erasedDelta] = await makeChainRows(texts, erased);
  return {
    ids: [good, badDigest, broken[1], erased[1]] as const,
    answers: [
      { id: good, state: 'present', text: 'fine' },
      { id: badDigest, state: 'corrupt' },
      { id: broken[1], state: 'corrupt' },
      { id: erased[1], state: 'corrupt' },
    ],
    rows: [
      ...withTarget(good, [must(goodRow)]),
      ...withTarget(badDigest, [
        { ...must(badRow), digest: calculateDigest('other') },
      ]),
      // A delta whose root frame is garbage: its chain does not decode.
      ...withTarget(broken[1], [
        {
          ...must(root),
          encoding: 'raw',
          payload: Buffer.from('not the root'),
        },
        must(delta),
      ]),
      ...withTarget(erased[1], [
        {
          ...must(erasedRoot),
          payload: null,
          erased_at: '2026-01-01T00:00:00Z',
        },
        must(erasedDelta),
      ]),
    ],
  };
}

/** Two texts over one root, where the second chain's copy of the root does not decode. */
export async function makeSharedRootRows() {
  const ids = [textId(20), textId(21), textId(22)] as const;
  const root = 'root '.repeat(400);
  const texts = [root, `${root}one`, `${root}two`] as const;
  const [first, one] = await makeChainRows(texts.slice(0, 2), ids.slice(0, 2));
  const [, two] = await makeChainRows([root, texts[2]], [ids[0], ids[2]]);
  return {
    ids: [ids[1], ids[2]],
    texts: [texts[1], texts[2]],
    rows: [
      ...withTarget(ids[1], [must(first), must(one)]),
      ...withTarget(ids[2], [
        { ...must(first), payload: Buffer.from('junk') },
        must(two),
      ]),
    ],
  };
}

/** The longer chain is asked first, and its own ancestors do not decode. */
export async function makeLongerFirstRows() {
  const ids = [textId(20), textId(21), textId(22)] as const;
  const texts = ['ancestor', 'ancestor one', 'ancestor one two'] as const;
  const [a, b, c] = await makeChainRows(texts, ids);
  const junk = Buffer.from('junk');
  return {
    ids: [ids[2], ids[1]],
    texts: [texts[2], texts[1]],
    rows: [
      ...withTarget(ids[2], [
        { ...must(a), payload: junk },
        { ...must(b), payload: junk },
        must(c),
      ]),
      ...withTarget(ids[1], [must(a), must(b)]),
    ],
  };
}

export async function put(
  textStoreService: TextStoreService,
  { db }: ScriptedDatabase,
  prepared: readonly PreparedText[],
) {
  return await db.transaction((tx) =>
    textStoreService.putTexts(tx, SCOPE_ID, prepared),
  );
}

export async function putOne(
  textStoreService: TextStoreService,
  { db }: ScriptedDatabase,
  prepared: PreparedText,
) {
  return await db.transaction((tx) =>
    textStoreService.putText(tx, SCOPE_ID, prepared),
  );
}

/** A small edit of the base, prepared as a delta against it. */
export async function prepareEdit(textStoreService: TextStoreService) {
  const prepared = await textStoreService.prepareText(`${BASE}!`, {
    id: BASE_ID,
    text: BASE,
  });
  return { prepared, delta: must(prepared.base).delta.payload };
}

/** Puts the edit of the base, `copies` times, over the base rows the database holds. */
export async function putEdit(
  textStoreService: TextStoreService,
  bases: readonly StoredBaseRow[],
  copies = 1,
) {
  const { prepared, delta } = await prepareEdit(textStoreService);
  const server = makePutDatabase({ bases });
  const { ids } = await put(
    textStoreService,
    server,
    Array.from({ length: copies }, () => prepared),
  );
  const values = readInserted(server);
  return { ids, values, frames: listFrames(values), delta };
}

/** Bases against which the prepared delta is kept. */
export const KEEPING_BASES = [
  {
    base: 'live with the prepared digest',
    bases: [makeBaseRow(BASE_ID, BASE)],
  },
  {
    base: 'one below the depth and dependent limits',
    bases: [
      makeBaseRow(BASE_ID, BASE, {
        depth: CHAIN_POLICY.maxDepth - 1,
        live_dependents: String(CHAIN_POLICY.maxDependents - 1),
      }),
    ],
  },
];

/** Bases against which the prepared delta is refused. */
export const REFUSING_BASES = [
  { base: 'missing or erased (no live row)', bases: [] },
  {
    base: 'of another digest',
    bases: [makeBaseRow(BASE_ID, BASE, { digest: 'other' })],
  },
  {
    base: 'at the depth limit',
    bases: [makeBaseRow(BASE_ID, BASE, { depth: CHAIN_POLICY.maxDepth })],
  },
  {
    base: 'at the dependent limit',
    bases: [
      makeBaseRow(BASE_ID, BASE, {
        live_dependents: String(CHAIN_POLICY.maxDependents),
      }),
    ],
  },
  {
    base: 'over the chain-bytes limit',
    bases: [makeBaseRow(BASE_ID, BASE, { chain_bytes: 10_000_000 })],
  },
];

/** What a text prepared against the base carries. */
export const PREPARED_EDITS = [
  {
    edit: 'a text equal to its base',
    text: BASE,
    base: undefined,
    full: true,
  },
  { edit: 'a small edit', text: `${BASE}!`, base: BASE_ID, full: false },
  { edit: 'a large edit', text: NOISE, base: BASE_ID, full: true },
];

/** What one stored row is changed to, and what its text then reads as. */
export const UNREADABLE_ROWS = [
  {
    stored: 'a chain that does not end in the id',
    change: { id: textId(9) },
    state: 'missing',
  },
  {
    stored: 'an erased target, without decoding',
    change: { payload: null, erased_at: '2026-01-01T00:00:00Z' },
    state: 'erased',
  },
  {
    stored: 'a walk stopped at 33 rows that still names a base',
    change: { base_id: textId(9) },
    state: 'corrupt',
  },
];

/** Chains that only decode when an earlier read is taken from the memo. */
export const MEMO_ROWS = [
  {
    order: 'decodes a shared ancestor once, from the memo, for its dependents',
    make: makeSharedRootRows,
  },
  {
    order: 'decodes shorter chains first, so a longer one starts from them',
    make: makeLongerFirstRows,
  },
];

/** An encoding whose only permit is free and which lets nobody wait. */
export function makeSinglePermitEncoding(): TextEncodingService {
  return new TextEncodingService({
    thresholdBytes: 0,
    permits: 1,
    maxWaiters: 0,
  });
}

/** One statement over the scope, answered with `rows`. */
export function makeScopeDatabase(
  statement: string,
  rows: readonly Record<string, unknown>[],
): ScriptedDatabase {
  return scriptedDatabase([
    { statement, values: [SCOPE_ID], times: 1, answer: rows },
  ]);
}

/** A chain of three texts and a lone empty text, each under its own id. */
export async function makeChainAndEmptyRows() {
  const chain = [textId(3), textId(4), textId(5)] as const;
  const full = prose(3000);
  const texts = [full, `${full} edit`, `${full} edit two`] as const;
  const empty = textId(6);
  return {
    ids: [chain[2], empty],
    texts: [texts[2], ''],
    rows: [
      ...withTarget(chain[2], await makeChainRows(texts, chain)),
      ...withTarget(empty, await makeChainRows([''], [empty])),
    ],
  };
}

/** A text or a base that is not well-formed Unicode. */
export const ILL_FORMED_EDITS = [
  { which: 'text', text: 'lone \ud800', base: 'fine' },
  { which: 'base text', text: 'fine', base: 'lone \ud800' },
];

export const SIZED_DELTAS = [
  { deltaBytes: 99, fullTexts: [] },
  { deltaBytes: 100, fullTexts: ['x'.repeat(400)] },
];

/** A server that refuses the read of stored texts with this error. */
export function makeRefusingDatabase(refused: Error): ScriptedDatabase {
  return scriptedDatabase([
    { statement: 'stored_text', answer: refused, times: 1 },
  ]);
}

/** A server that takes one erasure of the scope: its mark, then its texts. */
export function makeEraseDatabase(): ScriptedDatabase {
  return scriptedDatabase([
    { statement: 'INSERT INTO text_scope', values: [SCOPE_ID], times: 1 },
    { statement: 'UPDATE stored_text', values: [SCOPE_ID], times: 1 },
  ]);
}

/** The first word of each query the server took, in order. */
export function listVerbs(server: ScriptedDatabase) {
  return server
    .queries()
    .map((query) => query.text.trim().split(/\s+/)[0]?.toLowerCase());
}

export async function read(
  textStoreService: TextStoreService,
  rows: readonly Record<string, unknown>[],
  ids: readonly string[],
) {
  const { db } = makeReadDatabase(rows);
  return await textStoreService.readTexts(db, SCOPE_ID, ids);
}

export async function readOne(
  textStoreService: TextStoreService,
  rows: readonly Record<string, unknown>[],
  id: string,
) {
  const { db } = makeReadDatabase(rows);
  return await textStoreService.readText(db, SCOPE_ID, id);
}
