import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CHAIN_POLICY,
  CorruptContentError,
  digestOf,
  encodeDelta,
  encodeFull,
  type Frame,
} from '@offscreen/text-versioning';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase, type Statement } from '@offscreen/db/testing';
import { must } from '../fixtures/must.js';
import { readTexts, writeContents } from '../../src/content/content.js';

const COLLECTION = '00000000-0000-4000-8000-000000000001';

interface Stored {
  digest: string;
  base: string | null;
  frame: Frame;
  depth?: number;
  chainBytes?: number;
}

const body = (n: number) => `line ${String(n)}\n`.repeat(400);

/** Builds a root-first chain of stored rows for the given texts. */
async function storeChain(texts: string[]): Promise<Stored[]> {
  const rows: Stored[] = [];
  for (const [i, text] of texts.entries()) {
    const frame =
      i === 0
        ? await encodeFull(text)
        : await encodeDelta(text, must(texts[i - 1]));
    rows.push({
      digest: digestOf(text),
      base: i === 0 ? null : digestOf(must(texts[i - 1])),
      frame,
      depth: i,
      chainBytes: 0,
    });
  }
  return rows;
}

/**
 * A scripted database that answers the module's statements from a row set, recognising each by
 * its SQL text. It records the statements and the rows each INSERT wrote (the column list of
 * the statement zipped with its bound values).
 */
function fakeTx(
  stored: Stored[],
  searchText: Record<string, string> = {},
  // Replaces the frame a chain row reports for one target (to prove which frames are applied).
  tamper: (target: string, row: Stored) => Frame = (_t, r) => r.frame,
) {
  const byDigest = new Map(stored.map((r) => [r.digest, r]));
  const { db, statements } = scriptedDatabase((statement) => {
    const sql = statement.text;
    if (/^\s*(begin|commit|rollback)\b/i.test(sql)) {
      return [];
    }
    if (/^\s*insert\b/i.test(sql)) {
      return [];
    }
    const digests = must(
      statement.values.find((value): value is string[] => Array.isArray(value)),
    );
    if (sql.includes('from collection_search_text')) {
      return digests
        .filter((d) => d in searchText)
        .map((d) => ({ digest: d, text: searchText[d] }));
    }
    if (sql.includes('with recursive')) {
      // Follows bases as far as the statement's own level bound allows.
      const maxLevel = must(
        statement.values.find((value) => typeof value === 'number'),
      );
      const rows = [];
      for (const target of digests) {
        let lvl = 0;
        for (
          let r = byDigest.get(target);
          r && lvl <= maxLevel;
          r = r.base ? byDigest.get(r.base) : undefined
        ) {
          rows.push({
            target,
            digest: r.digest,
            base_digest: r.base,
            encoding: tamper(target, r).encoding,
            payload: tamper(target, r).payload,
            lvl,
          });
          lvl += 1;
        }
      }
      // order by target, lvl desc
      return rows.sort((a, b) => {
        if (a.target === b.target) {
          return b.lvl - a.lvl;
        }
        return a.target < b.target ? -1 : 1;
      });
    }
    if (sql.includes('group by base_digest')) {
      const counts = new Map<string, number>();
      for (const r of stored) {
        if (r.base && digests.includes(r.base)) {
          counts.set(r.base, (counts.get(r.base) ?? 0) + 1);
        }
      }
      return [...counts].map(([baseDigest, n]) => ({
        base_digest: baseDigest,
        n: String(n),
      }));
    }
    if (sql.includes('select digest, depth, chain_bytes')) {
      return digests.flatMap((d) => {
        const r = byDigest.get(d);
        return r
          ? [{ digest: d, depth: r.depth ?? 0, chain_bytes: r.chainBytes ?? 0 }]
          : [];
      });
    }
    if (sql.includes('select digest from collection_content')) {
      return digests
        .filter((d) => byDigest.has(d))
        .map((digest) => ({ digest }));
    }
    return new Error(`unexpected statement: ${sql}`);
  });
  return {
    within: <T>(run: (tx: Tx) => Promise<T>) => db.transaction(run),
    get statements() {
      return statements.map((statement) => statement.text);
    },
    get inserted() {
      return statements
        .filter((statement) => /^\s*insert\b/i.test(statement.text))
        .flatMap(insertedRows);
    },
  };
}

/** The rows one INSERT wrote: its column list zipped with its bound values, keys in camelCase. */
function insertedRows(statement: Statement): Record<string, unknown>[] {
  const columns = /\(([^()]*)\)\s*values/i
    .exec(statement.text)?.[1]
    ?.split(',')
    .map((name) =>
      name
        .trim()
        .replaceAll('"', '')
        .replace(/_(\w)/g, (_m, c: string) => c.toUpperCase()),
    );
  const tuples = [
    ...statement.text
      .slice(statement.text.search(/values/i))
      .matchAll(/\(([^()]*)\)/g),
  ];
  return tuples.map(([, tuple]) =>
    Object.fromEntries(
      must(tuple)
        .split(',')
        .map((token, i): [string, unknown] => {
          const placeholder = /^\s*\$(\d+)\s*$/.exec(token);
          return [
            must(columns?.[i]),
            placeholder
              ? statement.values[Number(placeholder[1]) - 1]
              : undefined,
          ];
        }),
    ),
  );
}

test('readTexts decodes a chain root first and verifies every step', async () => {
  const texts = [body(1), `${body(1)}tail\n`, `${body(1)}tail\nmore\n`];
  const chain = await storeChain(texts);
  const fake = fakeTx(chain);
  const got = await fake.within((tx) =>
    readTexts(tx, COLLECTION, [digestOf(must(texts[2]))]),
  );
  assert.equal(got.get(digestOf(must(texts[2]))), texts[2]);
  assert.equal(
    fake.statements.filter((s) => s.includes('with recursive')).length,
    1,
  );
});

test('DC-94 readTexts follows a chain at the deepest depth the chain policy permits', async () => {
  const texts = Array.from(
    { length: CHAIN_POLICY.maxDepth + 1 },
    (_, i) => `${body(5)}${'edit\n'.repeat(i)}`,
  );
  const fake = fakeTx(await storeChain(texts));
  const deepest = must(texts[CHAIN_POLICY.maxDepth]);
  const got = await fake.within((tx) =>
    readTexts(tx, COLLECTION, [digestOf(deepest)]),
  );
  assert.equal(got.get(digestOf(deepest)), deepest);
});

test('readTexts serves an indexed text stored under its own digest without the chain query', async () => {
  const text = body(2);
  const fake = fakeTx([], { [digestOf(text)]: text });
  const got = await fake.within((tx) =>
    readTexts(tx, COLLECTION, [digestOf(text), digestOf(text)]),
  );
  assert.deepEqual([...got], [[digestOf(text), text]]);
  assert.equal(
    fake.statements.some((s) => s.includes('with recursive')),
    false,
  );
});

test('readTexts reuses a decoded ancestor for a sibling and verifies siblings independently', async () => {
  const root = body(3);
  const mid = `${root}mid\n`;
  const a = `${mid}a\n`;
  const b = `${mid}b\n`;
  const rows = await storeChain([root, mid, a]);
  rows.push({
    digest: digestOf(b),
    base: digestOf(mid),
    frame: await encodeDelta(b, mid),
  });
  const fake = fakeTx(rows);
  const got = await fake.within((tx) =>
    readTexts(tx, COLLECTION, [digestOf(a), digestOf(b), digestOf(mid)]),
  );
  assert.equal(got.get(digestOf(a)), a);
  assert.equal(got.get(digestOf(b)), b);
  assert.equal(got.get(digestOf(mid)), mid);
  // `b` is read second; its ancestors report undecodable frames, so it succeeds only by
  // starting from the memoized `mid` and applying its own last frame.
  const garbage: Frame = { encoding: 'zstd', payload: Buffer.from([1, 2, 3]) };
  const reuse = fakeTx(rows, {}, (target, row) =>
    target === digestOf(b) && row.digest !== digestOf(b) ? garbage : row.frame,
  );
  const reused = await reuse.within((tx) =>
    readTexts(tx, COLLECTION, [digestOf(a), digestOf(b)]),
  );
  assert.equal(reused.get(digestOf(b)), b);
  // Without the memoized ancestor the same tampering is detected.
  await assert.rejects(
    reuse.within((tx) => readTexts(tx, COLLECTION, [digestOf(b)])),
    CorruptContentError,
  );
});

test('readTexts: a missing target and a chain whose deepest row has a base are corrupt', async () => {
  const texts = [body(4), `${body(4)}x\n`];
  const chain = await storeChain(texts);
  await assert.rejects(
    fakeTx(chain).within((tx) =>
      readTexts(tx, COLLECTION, [digestOf('absent')]),
    ),
    CorruptContentError,
  );
  // Drop the root: the deepest remaining row still names a base.
  const headless = chain.slice(1);
  await assert.rejects(
    fakeTx(headless).within((tx) =>
      readTexts(tx, COLLECTION, [digestOf(must(texts[1]))]),
    ),
    (error: unknown) =>
      error instanceof CorruptContentError &&
      error.message.includes('full frame'),
  );
});

test('readTexts refuses a payload that does not match its digest', async () => {
  const chain = await storeChain([body(5), `${body(5)}y\n`]);
  const swapped = chain.map((r, i) =>
    i === 1 ? { ...r, digest: digestOf('other') } : r,
  );
  await assert.rejects(
    fakeTx(swapped).within((tx) =>
      readTexts(tx, COLLECTION, [digestOf('other')]),
    ),
    CorruptContentError,
  );
});

test('writeContents writes a delta against a stored base and a full frame without one', async () => {
  const base = body(6);
  const next = `${base}added\n`;
  const [root] = await storeChain([base]);
  const fake = fakeTx([must(root)]);
  const fresh = body(7);
  await fake.within((tx) =>
    writeContents(tx, COLLECTION, [
      { digest: digestOf(next), text: next, baseDigest: digestOf(base) },
      { digest: digestOf(fresh), text: fresh },
      { digest: digestOf(next), text: next, baseDigest: digestOf(base) },
      { digest: digestOf(base), text: base },
    ]),
  );
  assert.equal(fake.inserted.length, 2);
  const byDigest = new Map(fake.inserted.map((r) => [r.digest, r]));
  const delta = must(byDigest.get(digestOf(next)));
  assert.equal(delta.encoding, 'zstd-delta');
  assert.equal(delta.baseDigest, digestOf(base));
  assert.equal(delta.depth, 1);
  assert.ok(typeof delta.chainBytes === 'number' && delta.chainBytes > 0);
  assert.equal(delta.byteLength, Buffer.byteLength(next));
  const full = must(byDigest.get(digestOf(fresh)));
  assert.equal(full.baseDigest, null);
  assert.equal(full.depth, 0);
  assert.equal(full.chainBytes, 0);
  assert.deepEqual(
    fake.inserted.map((r) => r.digest),
    [...fake.inserted.map((r) => String(r.digest))].sort(),
  );
  // game_runtime has no UPDATE on collection_content, which any row lock requires.
  assert.equal(
    fake.statements.some((s) =>
      /\bfor (no key )?update\b|\bfor (key )?share\b/.test(s),
    ),
    false,
  );
});

test('writeContents falls back to a full frame when the policy refuses a delta', async () => {
  const base = body(8);
  const next = `${base}added\n`;
  const [root] = await storeChain([base]);
  const fake = fakeTx([must(root)]);
  await fake.within((tx) =>
    writeContents(
      tx,
      COLLECTION,
      [{ digest: digestOf(next), text: next, baseDigest: digestOf(base) }],
      { ...CHAIN_POLICY, maxDependents: 0 },
    ),
  );
  assert.equal(fake.inserted.length, 1);
  assert.notEqual(must(fake.inserted[0]).encoding, 'zstd-delta');
  assert.equal(must(fake.inserted[0]).baseDigest, null);
  assert.equal(must(fake.inserted[0]).depth, 0);
});

test('writeContents counts dependents created in the same batch', async () => {
  const base = body(9);
  const [root] = await storeChain([base]);
  const fake = fakeTx([must(root)]);
  const items = ['a', 'b', 'c'].map((s) => {
    const text = `${base}${s}\n`;
    return { digest: digestOf(text), text, baseDigest: digestOf(base) };
  });
  await fake.within((tx) =>
    writeContents(tx, COLLECTION, items, {
      ...CHAIN_POLICY,
      maxDependents: 2,
    }),
  );
  const encodings = fake.inserted.map((r) => r.encoding);
  assert.equal(encodings.filter((e) => e === 'zstd-delta').length, 2);
  assert.equal(fake.inserted.length, 3);
});

test('writeContents inserts nothing when every digest is present', async () => {
  const text = body(10);
  const [root] = await storeChain([text]);
  const fake = fakeTx([must(root)]);
  await fake.within((tx) =>
    writeContents(tx, COLLECTION, [{ digest: digestOf(text), text }]),
  );
  assert.equal(fake.inserted.length, 0);
  assert.equal(
    fake.statements.some((s) =>
      s.includes('select digest, depth, chain_bytes'),
    ),
    false,
  );
});
