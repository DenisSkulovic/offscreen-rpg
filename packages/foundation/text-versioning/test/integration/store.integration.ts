// Specification tests of the store in real PostgreSQL with the real migration history: its operations
// through the store, and what PostgreSQL itself enforces with raw SQL. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, test, vi } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { calculateDigest } from '../../src/encoding/content.rules.js';
import { CodecBusyError } from '../../src/encoding/encoding.errors.js';
import { TextEncodingService } from '../../src/encoding/text-encoding.service.js';
import { StoredTextRepository } from '../../src/store/stored-text.repository.js';
import { createTextStore } from '../../src/public/store.index.js';
import { must } from '../fixtures/must.js';
import { asRole, sqlState } from './role-statement.js';

let fx: TestDatabase;
beforeAll(async () => {
  fx = await createTestDatabase();
});
afterAll(async () => {
  await fx.close();
});

const textStore = createTextStore();

interface StoredRow {
  readonly id: string;
  readonly encoding: string;
  readonly base_id: string | null;
  readonly depth: number;
  readonly payload: Buffer | null;
  readonly erased_at: Date | null;
}

/** Stores the texts in one transaction of a fresh or given scope, each a delta of the one before when `chained`. */
async function put(
  texts: readonly string[],
  {
    scope = randomUUID(),
    chained = false,
  }: { readonly scope?: string; readonly chained?: boolean } = {},
) {
  return await fx.db.transaction(async (tx) => {
    const ids: string[] = [];
    let erased = false;
    let base: { text: string; id: string } | undefined;
    for (const text of texts) {
      const prepared = await textStore.prepareText(
        text,
        chained ? base : undefined,
      );
      const result = await textStore.putTexts(tx, scope, [prepared]);
      erased ||= result.erased;
      const id = must(result.ids[0]);
      ids.push(id);
      base = { text, id };
    }
    return { scope, ids, erased };
  });
}

async function read(scope: string, ids: readonly string[]) {
  return await textStore.readTexts(fx.db, scope, ids);
}

async function erase(scope: string) {
  await fx.db.transaction((tx) => textStore.eraseScope(tx, scope));
}

async function eraseTexts(scope: string, ids: readonly string[]) {
  await fx.db.transaction((tx) => textStore.eraseTexts(tx, scope, ids));
}

/** Stores one edit of a text that is stored, as a delta of it. */
async function putOnto(scope: string, baseText: string, baseId: string) {
  const text = `${baseText}\nand a branch ${randomUUID()}`;
  const prepared = await textStore.prepareText(text, {
    text: baseText,
    id: baseId,
  });
  const { ids } = await fx.db.transaction((tx) =>
    textStore.putTexts(tx, scope, [prepared]),
  );
  return { id: must(ids[0]), text };
}

async function rows(scope: string) {
  return (
    await asRole<StoredRow>(
      fx.urls.owner,
      'SELECT id, encoding, base_id, depth, payload, erased_at FROM stored_text WHERE scope_id = $1 ORDER BY created_at, id',
      [scope],
    )
  ).rows;
}

async function refused(
  url: string,
  text: string,
  params: readonly unknown[],
  code: string,
) {
  await assert.rejects(asRole(url, text, params), (error) => {
    assert.equal(sqlState(error), code, String(error));
    return true;
  });
}

function versions(n: number): string[] {
  return Array.from(
    { length: n },
    (_, i) => `chapter one\n${'a line. '.repeat(400)}\nrevision ${String(i)}`,
  );
}

describe('stored texts', () => {
  test('TV-29 TV-31 TV-64 a stored text reads back exactly under its minted id, including empty text', async () => {
    const { scope, ids } = await put(['', 'plain', ...versions(3)], {
      chained: true,
    });
    assert.equal(new Set(ids).size, ids.length);
    const got = await read(scope, ids);
    assert.deepEqual(
      got.map((r) => [r.state, r.text]),
      [
        ['present', ''],
        ['present', 'plain'],
        ...versions(3).map((v) => ['present', v]),
      ],
    );
    assert.ok(
      (await rows(scope)).some((r) => r.encoding === 'zstd-delta'),
      'a delta was kept',
    );
  });

  test('TV-29 TV-61 a delta against a base of another scope is stored as a full frame', async () => {
    const first = must(versions(1)[0]);
    const other = await put([first]);
    const prepared = await textStore.prepareText(`${first} and more`, {
      text: first,
      id: must(other.ids[0]),
    });
    const scope = randomUUID();
    const { ids } = await fx.db.transaction((tx) =>
      textStore.putTexts(tx, scope, [prepared]),
    );
    const row = must((await rows(scope))[0]);
    assert.equal(row.base_id, null);
    assert.deepEqual(
      (await read(scope, ids)).map((r) => r.text),
      [`${first} and more`],
    );
  });

  test('TV-29 TV-61 a delta against an erased base of the same scope is stored as a full frame', async () => {
    const first = must(versions(1)[0]);
    const { scope, ids } = await put([first]);
    await eraseRow(must(ids[0]));
    const onErased = await textStore.prepareText(`${first} and more`, {
      text: first,
      id: must(ids[0]),
    });
    const written = await fx.db.transaction((tx) =>
      textStore.putTexts(tx, scope, [onErased]),
    );
    const row = must((await rows(scope)).find((r) => r.id === written.ids[0]));
    assert.equal(row.base_id, null);
    assert.notEqual(row.encoding, 'zstd-delta');
    assert.deepEqual(
      (await read(scope, written.ids)).map((r) => r.text),
      [`${first} and more`],
    );
  });

  test('TV-29 TV-61 a base with sixteen stored dependents takes no seventeenth', async () => {
    const text = must(versions(1)[0]);
    const base = await put([text]);
    const edits = await Promise.all(
      Array.from({ length: 17 }, (_, i) =>
        textStore.prepareText(`${text} edit ${String(i)}`, {
          text,
          id: must(base.ids[0]),
        }),
      ),
    );
    const ids: string[] = [];
    for (const part of [edits.slice(0, 16), edits.slice(16)]) {
      const written = await fx.db.transaction((tx) =>
        textStore.putTexts(tx, base.scope, part),
      );
      ids.push(...written.ids);
    }
    const dependents = (await rows(base.scope))
      .filter((r) => r.base_id === base.ids[0])
      .map((r) => r.id);
    assert.deepEqual(dependents.sort(), ids.slice(0, 16).sort());
    assert.deepEqual(
      (await read(base.scope, ids)).map((r) => r.text),
      edits.map((e) => e.text),
    );
  });

  test('TV-30 TV-34 TV-63 a write into an erased scope stores the texts already erased and reports the scope erased', async () => {
    const scope = randomUUID();
    assert.equal(await textStore.isScopeErased(fx.db, scope), false);
    await erase(scope);
    assert.equal(await textStore.isScopeErased(fx.db, scope), true);
    const { ids, erased } = await put(['late output'], { scope });
    assert.equal(erased, true);
    assert.deepEqual(
      (await read(scope, ids)).map((r) => r.state),
      ['erased'],
    );
    const row = must((await rows(scope))[0]);
    assert.equal(row.payload, null);
    assert.equal(row.depth, 0);
    assert.equal(
      row.encoding,
      (await textStore.prepareText('late output')).full?.encoding,
    );
  });

  test('TV-31 TV-41 TV-55 TV-65 an id of another scope, or of no text, reads as missing', async () => {
    const a = await put(['in a']);
    const b = await put(['in b']);
    const got = await read(a.scope, [
      must(b.ids[0]),
      randomUUID(),
      must(a.ids[0]),
    ]);
    assert.deepEqual(
      got.map((r) => r.state),
      ['missing', 'missing', 'present'],
    );
  });

  test('TV-31 TV-32 TV-66 a chain of 32 deltas above its root reads back exactly, and a longer one as corrupt', async () => {
    // A chain no admitted write can make: a 34th row above the deepest admitted chain, whose
    // frame is valid, so only the 33-row bound makes the text unreadable.
    const long = versions(34);
    const deep = await put(long.slice(0, 33), { chained: true });
    const top = await textStore.prepareText(must(long[33]), {
      text: must(long[32]),
      id: must(deep.ids[32]),
    });
    const topId = randomUUID();
    await asRole(
      fx.urls.runtime,
      `
  INSERT INTO
    stored_text (
      id,
      scope_id,
      digest,
      byte_length,
      encoding,
      base_id,
      depth,
      chain_bytes,
      payload
    )
  VALUES
    ($1, $2, $3, $4, 'zstd-delta', $5, 32, 0, $6)
`,
      [
        topId,
        deep.scope,
        top.digest,
        top.byteLength,
        deep.ids[32],
        must(top.base).delta.payload,
      ],
    );
    assert.deepEqual(
      (await read(deep.scope, [must(deep.ids[32]), topId])).map((r) => [
        r.state,
        r.text,
      ]),
      [
        ['present', long[32]],
        ['corrupt', undefined],
      ],
    );
  });

  test('TV-33 the live text of a digest is the one stored first, and an erased text is never returned', async () => {
    const { scope, ids } = await put(['same', 'same', 'other']);
    const found = await textStore.findLiveTextsByDigest(fx.db, scope, [
      calculateDigest('same'),
      calculateDigest('absent'),
    ]);
    assert.equal(found.get(calculateDigest('same')), ids[0]);
    assert.equal(found.has(calculateDigest('absent')), false);
    await erase(scope);
    assert.equal(
      (
        await textStore.findLiveTextsByDigest(fx.db, scope, [
          calculateDigest('same'),
        ])
      ).size,
      0,
    );
  });
});

describe('erasure', () => {
  test('TV-35 TV-69 erasure of raw, compressed and multi-level delta texts removes every frame and base and keeps identity', async () => {
    const scope = randomUUID();
    await put(['tiny'], { scope });
    await put(['compressible '.repeat(2000)], { scope });
    await put(versions(4), { scope, chained: true });
    const before = await rows(scope);
    assert.ok(
      before.some((r) => r.encoding === 'zstd-delta' && r.depth >= 3),
      'a delta of depth 3 exists',
    );
    assert.ok(
      before.some((r) => r.encoding !== 'zstd-delta'),
      'a root exists',
    );
    await erase(scope);
    const afterRows = await rows(scope);
    assert.deepEqual(
      afterRows.map((r) => r.id),
      before.map((r) => r.id),
    );
    assert.ok(
      afterRows.every(
        (r) => r.payload === null && r.base_id === null && r.erased_at !== null,
      ),
    );
    assert.deepEqual(
      afterRows.map((r) => [r.encoding, r.depth]),
      before.map((r) => [r.encoding, r.depth]),
    );
    assert.ok(
      (
        await read(
          scope,
          before.map((r) => r.id),
        )
      ).every((r) => r.state === 'erased'),
    );
  });

  test('TV-35 TV-40 TV-70 erasing an erased scope changes nothing, and a later identical write revives nothing', async () => {
    const { scope, ids } = await put(['secret']);
    await erase(scope);
    const once = await rows(scope);
    await erase(scope);
    assert.deepEqual(await rows(scope), once);
    const again = await put(['secret'], { scope });
    assert.deepEqual(
      (await read(scope, [...ids, ...again.ids])).map((r) => r.state),
      ['erased', 'erased'],
    );
  });

  test('TV-69 TV-82 TV-83 chosen texts are erased, the scope stays live and every other text reads back exactly under its own id', async () => {
    const texts = versions(6);
    const { scope, ids } = await put(texts, { chained: true });
    const branch = await putOnto(scope, must(texts[0]), must(ids[0]));
    const before = await rows(scope);
    const chosen = [0, 2, 3].map((i) => must(ids[i]));

    await eraseTexts(scope, chosen);

    assert.equal(await textStore.isScopeErased(fx.db, scope), false);
    assert.deepEqual(
      (await read(scope, [...ids, branch.id])).map((r) => [r.state, r.text]),
      [
        ['erased', undefined],
        ['present', texts[1]],
        ['erased', undefined],
        ['erased', undefined],
        ['present', texts[4]],
        ['present', texts[5]],
        ['present', branch.text],
      ],
    );
    const afterRows = await rows(scope);
    assert.deepEqual(
      afterRows.map((r) => r.id),
      before.map((r) => r.id),
    );
    for (const row of afterRows.filter((r) => chosen.includes(r.id))) {
      assert.deepEqual([row.payload, row.base_id], [null, null]);
      assert.equal(
        row.depth,
        must(before.find((r) => r.id === row.id)).depth,
        'an erased text keeps its depth',
      );
    }
    // What stood on a chosen text is stored anew; what stands on that is left as it was.
    const anew = [ids[1], ids[4], branch.id];
    for (const row of afterRows.filter((r) => anew.includes(r.id))) {
      assert.deepEqual([row.base_id, row.depth], [null, 0]);
    }
    assert.equal(must(afterRows.find((r) => r.id === ids[5])).base_id, ids[4]);
    const next = await putOnto(scope, must(texts[5]), must(ids[5]));
    assert.deepEqual(
      (await read(scope, [next.id])).map((r) => r.text),
      [next.text],
    );
  });

  test('TV-41 TV-86 erasing chosen texts again, or ids the scope does not hold, changes nothing', async () => {
    const texts = versions(3);
    const { scope, ids } = await put(texts, { chained: true });
    const other = await put(['of another scope']);
    await eraseTexts(scope, [must(ids[0])]);
    const once = await rows(scope);

    await eraseTexts(scope, [must(ids[0]), must(other.ids[0]), randomUUID()]);
    await eraseTexts(scope, []);

    assert.deepEqual(await rows(scope), once);
    assert.deepEqual(
      (await read(other.scope, other.ids)).map((r) => r.state),
      ['present'],
    );
  });

  test('TV-87 a damaged text does not stop the erasure of chosen texts, and stays corrupt if it was not chosen', async () => {
    const scope = await scopeRow();
    const texts = versions(2);
    const { ids } = await put(texts, { scope, chained: true });
    const damaged = await liveRow(scope, { base: must(ids[0]) });
    const damagedChosen = await liveRow(scope);

    await eraseTexts(scope, [must(ids[0]), damagedChosen]);
    await eraseTexts(scope, [must(ids[0]), damagedChosen]);

    assert.deepEqual(
      (
        await read(scope, [must(ids[0]), must(ids[1]), damaged, damagedChosen])
      ).map((r) => [r.state, r.text]),
      [
        ['erased', undefined],
        ['present', texts[1]],
        ['corrupt', undefined],
        ['erased', undefined],
      ],
    );
  });

  test('TV-68 a full codec erases nothing even if the caller commits, and the erasure can be asked for again', async () => {
    const text = must(versions(1)[0]);
    const { scope, ids } = await put([text]);
    const base = must(ids[0]);
    const first = await putOnto(scope, text, base);
    const second = await putOnto(scope, text, base);
    const before = await rows(scope);
    const frame = must((await textStore.prepareText(first.text)).full);
    const busy = vi
      .spyOn(TextEncodingService.prototype, 'encodeFull')
      .mockResolvedValueOnce(frame)
      .mockRejectedValueOnce(new CodecBusyError());

    await fx.db.transaction(async (tx) => {
      await assert.rejects(
        textStore.eraseTexts(tx, scope, [base]),
        CodecBusyError,
      );
    });

    assert.equal(busy.mock.calls.length, 2);
    assert.deepEqual(await rows(scope), before);
    await eraseTexts(scope, [base]);
    assert.deepEqual(
      (await read(scope, [base, first.id, second.id])).map((r) => r.state),
      ['erased', 'present', 'present'],
    );
  });

  test('TV-83 the chain of one dependent is read at a time', async () => {
    const text = must(versions(1)[0]);
    const { scope, ids } = await put([text]);
    const base = must(ids[0]);
    await putOnto(scope, text, base);
    await putOnto(scope, text, base);
    const reads = vi.spyOn(StoredTextRepository.prototype, 'findChains');

    await eraseTexts(scope, [base]);

    assert.deepEqual(
      reads.mock.calls.map(([, , { ids: asked }]) => asked.length),
      [1, 1],
    );
  });

  test('TV-82 the texts built on chosen texts are found by index among very many', async () => {
    const scope = await scopeRow();
    const base = await liveRow(scope);
    await liveRow(scope, { base });
    await asRole(
      fx.urls.owner,
      `
        INSERT INTO
          stored_text (
            id,
            scope_id,
            digest,
            byte_length,
            encoding,
            base_id,
            depth,
            chain_bytes,
            payload
          )
        SELECT
          gen_random_uuid(),
          $1,
          $2,
          1,
          'zstd-delta',
          $3,
          1,
          0,
          '\\x78'
        FROM
          generate_series(1, 5000)
      `,
      [scope, DIGEST, await liveRow(scope)],
    );
    await asRole(fx.urls.owner, 'ANALYZE stored_text', []);

    const { plans } = await fx.planQueries((db) =>
      db.transaction((tx) => textStore.eraseTexts(tx, scope, [base])),
    );

    const [plan] = plans.filter((each) => /AS dependent/i.test(each.statement));
    assert.ok(plan, 'the dependents were looked for');
    assert.ok(plan.pages < 50, plan.text);
    assert.ok(
      plan.reads.some((r) => r.index === 'stored_text_base_idx'),
      plan.text,
    );
    const [removal] = plans.filter((each) =>
      /UPDATE stored_text\s+SET\s+payload = NULL/i.test(each.statement),
    );
    assert.ok(removal, 'the chosen texts were erased');
    assert.deepEqual(
      removal.reads.map((r) => [r.index, r.rows]),
      [['stored_text_scope_id_id_key', 1]],
      removal.text,
    );
  });

  test('TV-35 TV-41 erasing one scope leaves every other scope readable', async () => {
    const a = await put(['a text']);
    const b = await put(['b text']);
    await erase(a.scope);
    assert.deepEqual(
      (await read(b.scope, b.ids)).map((r) => r.text),
      ['b text'],
    );
  });
});

// These seed rows with raw SQL, not through the store, so they show what PostgreSQL itself enforces.
const DIGEST = 'a'.repeat(64);

async function scopeRow(url = fx.urls.runtime) {
  const id = randomUUID();
  await asRole(url, 'INSERT INTO text_scope (id) VALUES ($1)', [id]);
  return id;
}

async function liveRow(
  scope: string,
  {
    base = null,
    depth = base === null ? 0 : 1,
    url = fx.urls.runtime,
  }: {
    readonly base?: string | null;
    readonly depth?: number;
    readonly url?: string;
  } = {},
) {
  const id = randomUUID();
  await asRole(
    url,
    `
  INSERT INTO
    stored_text (
      id,
      scope_id,
      digest,
      byte_length,
      encoding,
      base_id,
      depth,
      chain_bytes,
      payload
    )
  VALUES
    ($1, $2, $3, 1, $4, $5, $6, 0, '\\x78')
`,
    [id, scope, DIGEST, base === null ? 'raw' : 'zstd-delta', base, depth],
  );
  return id;
}

async function eraseRow(id: string, url = fx.urls.runtime) {
  await asRole(
    url,
    'UPDATE stored_text SET payload = NULL, base_id = NULL, erased_at = now() WHERE id = $1',
    [id],
  );
}

const ERASE = `
  UPDATE stored_text
  SET
    payload = NULL,
    base_id = NULL,
    erased_at = now()
  WHERE
    id = $1
`;
const REFRAME = `
  UPDATE stored_text
  SET
    encoding = 'raw',
    base_id = $2,
    depth = 0,
    chain_bytes = 0,
    payload = '\\x79'
  WHERE
    id = $1
`;
const REFRAME_AT = `
  UPDATE stored_text
  SET
    encoding = 'raw',
    base_id = NULL,
    depth = $2,
    chain_bytes = $3,
    payload = '\\x79'
  WHERE
    id = $1
`;
const REFRAME_ON = `
  UPDATE stored_text
  SET
    base_id = $2,
    payload = '\\x79'
  WHERE
    id = $1
`;

async function refusedInsert(scope: string, base: string, code: string) {
  await assert.rejects(liveRow(scope, { base }), (error) => {
    assert.equal(sqlState(error), code, String(error));
    return true;
  });
}

describe('owned data, enforced by PostgreSQL', () => {
  test('TV-36 a delta whose base is in another scope is refused by the key', async () => {
    const a = await scopeRow();
    const b = await scopeRow();
    const base = await liveRow(a);
    await refusedInsert(b, base, '23503');
    assert.notEqual(
      await liveRow(a, { base }),
      '',
      'a base in the same scope is admitted',
    );
  });

  test('TV-37 TV-72 a live text changes only by erasure, and an erased text admits no change', async () => {
    const scope = await scopeRow();
    const other = await scopeRow();
    const base = await liveRow(scope);
    const text = await liveRow(scope, { base });
    for (const url of [fx.urls.runtime, fx.urls.owner]) {
      // The runtime has no UPDATE on identity columns, so its grant refuses first (42501).
      await refused(
        url,
        `UPDATE stored_text SET digest = repeat('0', 64) WHERE id = $1`,
        [text],
        url === fx.urls.runtime ? '42501' : 'P0001',
      );
      await refused(
        url,
        `UPDATE stored_text SET payload = '\\x79' WHERE id = $1`,
        [text],
        'P0001',
      );
      await refused(
        url,
        'UPDATE stored_text SET base_id = $2 WHERE id = $1',
        [text, await liveRow(other)],
        'P0001',
      );
    }
    await eraseRow(text);
    for (const url of [fx.urls.runtime, fx.urls.owner]) {
      await refused(
        url,
        `UPDATE stored_text SET erased_at = NULL, payload = '\\x78' WHERE id = $1`,
        [text],
        'P0001',
      );
      await refused(
        url,
        'UPDATE stored_text SET erased_at = now() WHERE id = $1',
        [text],
        'P0001',
      );
    }
  });

  test('TV-37 an erasure that also changes the encoding, depth, chain bytes or size is refused', async () => {
    const scope = await scopeRow();
    const base = await liveRow(scope);
    const text = await liveRow(scope, { base });
    const erasing = 'payload = NULL, base_id = NULL, erased_at = now()';
    for (const url of [fx.urls.runtime, fx.urls.owner]) {
      for (const change of [
        `encoding = 'raw'`,
        'depth = 0',
        'chain_bytes = 5',
      ]) {
        await refused(
          url,
          `UPDATE stored_text SET ${erasing}, ${change} WHERE id = $1`,
          [text],
          'P0001',
        );
      }
    }
    await refused(
      fx.urls.owner,
      `UPDATE stored_text SET ${erasing}, byte_length = 0 WHERE id = $1`,
      [text],
      'P0001',
    );
  });

  test('TV-85 a live text whose base is erased in the same transaction may be stored whole', async () => {
    const scope = await scopeRow();
    const base = await liveRow(scope);
    const text = await liveRow(scope, { base });
    const other = await liveRow(scope);
    const child = await liveRow(scope, { base: text, depth: 2 });
    for (const url of [fx.urls.runtime, fx.urls.owner]) {
      // The base is live: nothing is erased.
      await refused(url, REFRAME, [text, null], 'P0001');
    }
    const client = await fx.openClient('runtime');
    try {
      await client.query('BEGIN');
      await client.query(ERASE, [base]);
      await client.query('SAVEPOINT attempt');
      for (const [change, code] of [
        [`digest = repeat('0', 64)`, '42501'],
        ['byte_length = 0', '42501'],
      ] as const) {
        const update = `
          UPDATE stored_text
          SET
            ${change}
          WHERE
            id = $1
        `;
        await assert.rejects(
          client.query(update, [text]),
          (error) => sqlState(error) === code,
        );
        await client.query('ROLLBACK TO attempt');
      }
      // No new base: neither an erased text, the text itself, another live one nor one built on it.
      for (const newBase of [base, text, other, child]) {
        await assert.rejects(
          client.query(REFRAME_ON, [text, newBase]),
          (error) => sqlState(error) === 'P0001',
        );
        await client.query('ROLLBACK TO attempt');
      }
      // A root that claims a place in a chain.
      for (const [depth, chainBytes] of [
        [1, 0],
        [0, 5],
      ]) {
        await assert.rejects(
          client.query(REFRAME_AT, [text, depth, chainBytes]),
          (error) => sqlState(error) === 'P0001',
        );
        await client.query('ROLLBACK TO attempt');
      }
      await client.query(REFRAME, [text, null]);
      await client.query('COMMIT');
    } finally {
      await client.end();
    }
    const row = must((await rows(scope)).find((r) => r.id === text));
    assert.deepEqual(
      [row.encoding, row.base_id, row.depth, row.payload],
      ['raw', null, 0, Buffer.from('y')],
    );
  });

  test('TV-37 TV-85 a live text whose base was erased in an earlier transaction changes no more', async () => {
    const scope = await scopeRow();
    const base = await liveRow(scope);
    const text = await liveRow(scope, { base });
    await eraseRow(base);
    for (const url of [fx.urls.runtime, fx.urls.owner]) {
      await refused(url, REFRAME, [text, null], 'P0001');
    }
  });

  test('TV-73 TV-74 a scope erased mark is never cleared, and a live text is never inserted into an erased scope', async () => {
    const scope = await scopeRow();
    await asRole(
      fx.urls.runtime,
      'UPDATE text_scope SET erased_at = now() WHERE id = $1',
      [scope],
    );
    for (const url of [fx.urls.runtime, fx.urls.owner]) {
      await refused(
        url,
        'UPDATE text_scope SET erased_at = NULL WHERE id = $1',
        [scope],
        'P0001',
      );
      await assert.rejects(
        liveRow(scope, { url }),
        (error) => sqlState(error) === 'P0001',
      );
    }
  });

  test('TV-74 a live insert racing an erasure of its scope, by a writer holding no lock, is refused once the erasure commits', async () => {
    const scope = await scopeRow();
    const eraser = await fx.openClient('runtime');
    try {
      await eraser.query('BEGIN');
      await eraser.query(
        `
          UPDATE text_scope
          SET
            erased_at = now()
          WHERE
            id = $1
        `,
        [scope],
      );
      const insert = liveRow(scope); // waits on the scope row
      await fx.waitUntilBlocked();
      await eraser.query('COMMIT');
      await assert.rejects(insert, (error) => sqlState(error) === 'P0001');
    } finally {
      await eraser.end();
    }
  });

  test('TV-74 a live insert that holds the scope first makes the erasure wait, and the erasure then erases that text', async () => {
    const scope = await scopeRow();
    const writer = await fx.openClient('runtime');
    try {
      await writer.query('BEGIN');
      const id = randomUUID();
      await writer.query(
        `
  INSERT INTO
    stored_text (
      id,
      scope_id,
      digest,
      byte_length,
      encoding,
      depth,
      chain_bytes,
      payload
    )
  VALUES
    ($1, $2, $3, 1, 'raw', 0, 0, '\\x78')
`,
        [id, scope, DIGEST],
      );
      let erased = false;
      const erasure = asRole(
        fx.urls.runtime,
        'UPDATE text_scope SET erased_at = now() WHERE id = $1',
        [scope],
      ).then(() => {
        erased = true;
      });
      await fx.waitUntilBlocked();
      assert.equal(erased, false, 'the erasure waits for the writer');
      await writer.query('COMMIT');
      await erasure;
      await asRole(
        fx.urls.runtime,
        'UPDATE stored_text SET payload = NULL, base_id = NULL, erased_at = now() WHERE scope_id = $1 AND erased_at IS NULL',
        [scope],
      );
      const left = await asRole<{ live: number }>(
        fx.urls.owner,
        'SELECT count(*)::int AS live FROM stored_text WHERE scope_id = $1 AND erased_at IS NULL',
        [scope],
      );
      assert.equal(left.rows[0]?.live, 0);
    } finally {
      await writer.end();
    }
  });

  test('TV-38 the runtime role cannot delete or truncate scopes or texts', async () => {
    const scope = await scopeRow();
    await liveRow(scope);
    await refused(
      fx.urls.runtime,
      'DELETE FROM stored_text WHERE scope_id = $1',
      [scope],
      '42501',
    );
    await refused(
      fx.urls.runtime,
      'DELETE FROM text_scope WHERE id = $1',
      [scope],
      '42501',
    );
    await refused(fx.urls.runtime, 'TRUNCATE stored_text', [], '42501');
    await refused(fx.urls.runtime, 'TRUNCATE text_scope', [], '42501');
  });
});
