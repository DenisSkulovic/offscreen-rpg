// Specification tests of the store (TV-26 to TV-42), in real PostgreSQL with the real migration
// history: the operation tests (TV-26 to TV-35, TV-40 to TV-42) through the store, and what
// PostgreSQL itself enforces (TV-36 to TV-38) with raw SQL.
// The operation shapes used here (`putTexts` returning `{ erased, ids }`, `readTexts` returning
// one `{ id, state, text? }` per id in input order) are the design's; TP-02 may adjust a shape
// and keeps the asserted outcome. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { asRole, damage, provision, sqlState } from './postgres.mjs';

let fx;
before(async () => {
  fx = await provision();
});
after(async () => {
  await fx?.cleanup();
});

const store = async () =>
  (await import('@offscreen/text-versioning/store')).createTextStore();

/** Stores the texts in one transaction of a fresh or given scope, each a delta of the one before when `chained`. */
async function put(texts, { scope = randomUUID(), chained = false } = {}) {
  const textStore = await store();
  return fx.runtime.transaction(async (tx) => {
    const ids = [];
    let erased = false;
    let base;
    for (const text of texts) {
      const prepared = await textStore.prepareText(
        text,
        chained ? base : undefined,
      );
      const result = await textStore.putTexts(tx, scope, [prepared]);
      erased ||= result.erased;
      ids.push(result.ids[0]);
      base = { text, id: result.ids[0] };
    }
    return { scope, ids, erased };
  });
}

async function read(scope, ids) {
  const textStore = await store();
  return textStore.readTexts(fx.runtime, scope, ids);
}

async function erase(scope) {
  const textStore = await store();
  await fx.runtime.transaction((tx) => textStore.eraseScope(tx, scope));
}

async function rows(scope) {
  return (
    await asRole(
      fx.migratorUrl,
      'SELECT id, encoding, base_id, depth, payload, erased_at FROM stored_text WHERE scope_id = $1 ORDER BY created_at, id',
      [scope],
    )
  ).rows;
}

async function refused(url, text, params, code) {
  await assert.rejects(asRole(url, text, params), (error) => {
    assert.equal(sqlState(error), code, String(error));
    return true;
  });
}

const versions = (n) =>
  Array.from(
    { length: n },
    (_, i) => `chapter one\n${'a line. '.repeat(400)}\nrevision ${String(i)}`,
  );

describe('stored texts', () => {
  test('TV-26 TV-29 TV-31 a stored text reads back exactly under its minted id, including empty text', async () => {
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

  test('TV-29 a delta against a base of another scope, or an erased base, is stored as a full frame', async () => {
    const textStore = await store();
    const [first] = versions(1);
    const other = await put([first]);
    const prepared = await textStore.prepareText(`${first} and more`, {
      text: first,
      id: other.ids[0],
    });
    const scope = randomUUID();
    const { ids } = await fx.runtime.transaction((tx) =>
      textStore.putTexts(tx, scope, [prepared]),
    );
    const [row] = await rows(scope);
    assert.equal(row.base_id, null);
    assert.deepEqual(
      (await read(scope, ids)).map((r) => r.text),
      [`${first} and more`],
    );
  });

  test('TV-29 a delta against an erased base of the same scope, or a base with another digest, is stored as a full frame', async () => {
    const textStore = await store();
    const [first] = versions(1);
    const { scope, ids } = await put([first, 'unrelated']);
    await eraseRow(ids[0]);
    const onErased = await textStore.prepareText(`${first} and more`, {
      text: first,
      id: ids[0],
    });
    const wrongDigest = await textStore.prepareText(`${first} again`, {
      text: first,
      id: ids[1],
    });
    const written = await fx.runtime.transaction((tx) =>
      textStore.putTexts(tx, scope, [onErased, wrongDigest]),
    );
    const byId = new Map((await rows(scope)).map((r) => [r.id, r]));
    for (const id of written.ids) {
      assert.equal(byId.get(id).base_id, null);
      assert.notEqual(byId.get(id).encoding, 'zstd-delta');
    }
    assert.deepEqual(
      (await read(scope, written.ids)).map((r) => r.text),
      [`${first} and more`, `${first} again`],
    );
  });

  test('TV-29 dependents added earlier in one batch count against the same base', async () => {
    const textStore = await store();
    const [text] = versions(1);
    const base = await put([text]);
    const edits = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        textStore.prepareText(`${text} edit ${String(i)}`, {
          text,
          id: base.ids[0],
        }),
      ),
    );
    const { ids } = await fx.runtime.transaction((tx) =>
      textStore.putTexts(tx, base.scope, edits),
    );
    assert.equal(ids.length, 20);
    const kept = (await rows(base.scope)).filter(
      (r) => r.base_id === base.ids[0],
    );
    assert.equal(kept.length, 16, 'the sixteenth dependent is the last');
    assert.deepEqual(
      (await read(base.scope, ids)).map((r) => r.text),
      edits.map((e) => e.text),
    );
  });

  test('TV-30 TV-34 a write into an erased scope stores the texts already erased and reports the scope erased', async () => {
    const textStore = await store();
    const scope = randomUUID();
    assert.equal(await textStore.isScopeErased(fx.runtime, scope), false);
    await erase(scope);
    assert.equal(await textStore.isScopeErased(fx.runtime, scope), true);
    const { ids, erased } = await put(['late output'], { scope });
    assert.equal(erased, true);
    assert.deepEqual(
      (await read(scope, ids)).map((r) => r.state),
      ['erased'],
    );
    const [row] = await rows(scope);
    assert.equal(row.payload, null);
    assert.equal(row.depth, 0);
    assert.equal(
      row.encoding,
      (await textStore.prepareText('late output')).full.encoding,
    );
  });

  test('TV-28 prepareText refuses a text or base that is not well-formed or is over the limit', async () => {
    const textStore = await store();
    const { MAX_TEXT_BYTES } = await import('@offscreen/text-versioning');
    await assert.rejects(textStore.prepareText('a\ud800b'), RangeError);
    await assert.rejects(
      textStore.prepareText('x'.repeat(MAX_TEXT_BYTES + 1)),
      RangeError,
    );
    await assert.rejects(
      textStore.prepareText('ok', { id: randomUUID(), text: 'a\ud800b' }),
      RangeError,
    );
  });

  test('TV-31 TV-41 an id of another scope, or of no text, reads as missing', async () => {
    const a = await put(['in a']);
    const b = await put(['in b']);
    const got = await read(a.scope, [b.ids[0], randomUUID(), a.ids[0]]);
    assert.deepEqual(
      got.map((r) => r.state),
      ['missing', 'missing', 'present'],
    );
  });

  test('TV-31 a text whose frame does not decode to its digest reads as corrupt and returns no text', async () => {
    const { scope, ids } = await put(versions(2), { chained: true });
    await damage(
      fx.superUrl,
      `UPDATE stored_text SET payload = $2 WHERE id = $1`,
      [ids[0], Buffer.from('not a frame')],
    );
    const got = await read(scope, ids);
    assert.deepEqual(
      got.map((r) => [r.state, r.text]),
      [
        ['corrupt', undefined],
        ['corrupt', undefined],
      ],
    );
  });

  test('TV-31 TV-42 a chain of more than 33 rows reads as corrupt, and one read of many ids issues one statement', async () => {
    const textStore = await store();
    // A chain no admitted write can make: a 34th row above the deepest admitted chain, whose
    // frame is valid, so only the 33-row bound makes the text unreadable.
    const long = versions(34);
    const deep = await put(long.slice(0, 33), { chained: true });
    const top = await textStore.prepareText(long[33], {
      text: long[32],
      id: deep.ids[32],
    });
    const topId = randomUUID();
    await asRole(
      fx.runtimeUrl,
      `INSERT INTO stored_text (id, scope_id, digest, byte_length, encoding, base_id, depth, chain_bytes, payload)
       VALUES ($1, $2, $3, $4, 'zstd-delta', $5, 32, 0, $6)`,
      [
        topId,
        deep.scope,
        top.digest,
        top.byteLength,
        deep.ids[32],
        top.base.delta.payload,
      ],
    );
    assert.deepEqual(
      (await read(deep.scope, [deep.ids[32], topId])).map((r) => r.state),
      ['present', 'corrupt'],
    );

    const texts = versions(30);
    const stored = await put(texts, { chained: true });
    const ids = [...stored.ids, randomUUID(), ...stored.ids];
    const statements = [];
    const pool = new pg.Pool({ connectionString: fx.runtimeUrl });
    try {
      const logged = drizzle(pool, {
        logger: { logQuery: (query) => statements.push(query) },
      });
      for (const wanted of [ids.slice(0, 1), ids]) {
        statements.length = 0;
        const got = await textStore.readTexts(logged, stored.scope, wanted);
        assert.equal(got.length, wanted.length);
        assert.equal(statements.length, 1, statements.join('\n---\n'));
      }
    } finally {
      await pool.end();
    }
  });

  test('TV-32 a chain of 32 deltas above its root reads back exactly', async () => {
    const texts = versions(33);
    const { scope, ids } = await put(texts, { chained: true });
    assert.deepEqual(
      (await read(scope, [ids.at(-1)])).map((r) => r.text),
      [texts.at(-1)],
    );
  });

  test('TV-33 the live text of a digest is the one stored first, and an erased text is never returned', async () => {
    const textStore = await store();
    const { calculateDigest } = await import('@offscreen/text-versioning');
    const { scope, ids } = await put(['same', 'same', 'other']);
    const found = await textStore.findLiveTextsByDigest(fx.runtime, scope, [
      calculateDigest('same'),
      calculateDigest('absent'),
    ]);
    assert.equal(found.get(calculateDigest('same')), ids[0]);
    assert.equal(found.has(calculateDigest('absent')), false);
    await erase(scope);
    assert.equal(
      (
        await textStore.findLiveTextsByDigest(fx.runtime, scope, [
          calculateDigest('same'),
        ])
      ).size,
      0,
    );
  });
});

describe('erasure', () => {
  test('TV-35 erasure of raw, compressed and multi-level delta texts removes every frame and base and keeps identity', async () => {
    const scope = randomUUID();
    await put(['tiny'], { scope });
    await put([`${'compressible '.repeat(2000)}`], { scope });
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

  test('TV-35 TV-40 erasing an erased scope changes nothing, and a later identical write revives nothing', async () => {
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

  test('TV-35 erasing one scope leaves every other scope readable', async () => {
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

async function scopeRow(url = fx.runtimeUrl) {
  const id = randomUUID();
  await asRole(url, 'INSERT INTO text_scope (id) VALUES ($1)', [id]);
  return id;
}

async function liveRow(
  scope,
  { base = null, depth = base ? 1 : 0, url = fx.runtimeUrl } = {},
) {
  const id = randomUUID();
  await asRole(
    url,
    `INSERT INTO stored_text (id, scope_id, digest, byte_length, encoding, base_id, depth, chain_bytes, payload)
     VALUES ($1, $2, $3, 1, $4, $5, $6, 0, '\\x78')`,
    [id, scope, DIGEST, base ? 'zstd-delta' : 'raw', base, depth],
  );
  return id;
}

async function eraseRow(id, url = fx.runtimeUrl) {
  await asRole(
    url,
    'UPDATE stored_text SET payload = NULL, base_id = NULL, erased_at = now() WHERE id = $1',
    [id],
  );
}

async function refusedInsert(scope, base, code) {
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
    assert.ok(
      await liveRow(a, { base }),
      'a base in the same scope is admitted',
    );
  });

  test('TV-37 a live text changes only by erasure, and an erased text admits no change', async () => {
    const scope = await scopeRow();
    const other = await scopeRow();
    const base = await liveRow(scope);
    const text = await liveRow(scope, { base });
    for (const url of [fx.runtimeUrl, fx.migratorUrl]) {
      // The runtime has no UPDATE on identity columns, so its grant refuses first (42501).
      await refused(
        url,
        `UPDATE stored_text SET digest = repeat('0', 64) WHERE id = $1`,
        [text],
        url === fx.runtimeUrl ? '42501' : 'P0001',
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
    for (const url of [fx.runtimeUrl, fx.migratorUrl]) {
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
    for (const url of [fx.runtimeUrl, fx.migratorUrl]) {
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
      fx.migratorUrl,
      `UPDATE stored_text SET ${erasing}, byte_length = 0 WHERE id = $1`,
      [text],
      'P0001',
    );
  });

  test('TV-37 erasing a raw text and a delta of any depth is admitted and keeps encoding and depth', async () => {
    const scope = await scopeRow();
    let base = await liveRow(scope);
    const ids = [base];
    for (let depth = 1; depth <= 3; depth += 1) {
      base = await liveRow(scope, { base, depth });
      ids.push(base);
    }
    for (const id of ids.reverse()) {
      await eraseRow(id);
    }
    const kept = (
      await asRole(
        fx.migratorUrl,
        'SELECT encoding, depth FROM stored_text WHERE scope_id = $1 ORDER BY depth',
        [scope],
      )
    ).rows;
    assert.deepEqual(
      kept.map((r) => [r.encoding, r.depth]),
      [
        ['raw', 0],
        ['zstd-delta', 1],
        ['zstd-delta', 2],
        ['zstd-delta', 3],
      ],
    );
  });

  test('TV-37 a scope erased mark is never cleared, and a live text is never inserted into an erased scope', async () => {
    const scope = await scopeRow();
    await asRole(
      fx.runtimeUrl,
      'UPDATE text_scope SET erased_at = now() WHERE id = $1',
      [scope],
    );
    for (const url of [fx.runtimeUrl, fx.migratorUrl]) {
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

  test('TV-37 a live insert racing an erasure of its scope, by a writer holding no lock, is refused once the erasure commits', async () => {
    const scope = await scopeRow();
    const eraser = new pg.Client({ connectionString: fx.runtimeUrl });
    await eraser.connect();
    try {
      await eraser.query('BEGIN');
      await eraser.query(
        'UPDATE text_scope SET erased_at = now() WHERE id = $1',
        [scope],
      );
      const insert = liveRow(scope); // waits on the scope row
      await new Promise((resolve) => setTimeout(resolve, 200));
      await eraser.query('COMMIT');
      await assert.rejects(insert, (error) => sqlState(error) === 'P0001');
    } finally {
      await eraser.end();
    }
  });

  test('TV-37 a live insert that holds the scope first makes the erasure wait, and the erasure then erases that text', async () => {
    const scope = await scopeRow();
    const writer = new pg.Client({ connectionString: fx.runtimeUrl });
    await writer.connect();
    try {
      await writer.query('BEGIN');
      const id = randomUUID();
      await writer.query(
        `INSERT INTO stored_text (id, scope_id, digest, byte_length, encoding, depth, chain_bytes, payload)
           VALUES ($1, $2, $3, 1, 'raw', 0, 0, '\\x78')`,
        [id, scope, DIGEST],
      );
      let erased = false;
      const erasure = asRole(
        fx.runtimeUrl,
        'UPDATE text_scope SET erased_at = now() WHERE id = $1',
        [scope],
      ).then(() => {
        erased = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(erased, false, 'the erasure waits for the writer');
      await writer.query('COMMIT');
      await erasure;
      await asRole(
        fx.runtimeUrl,
        'UPDATE stored_text SET payload = NULL, base_id = NULL, erased_at = now() WHERE scope_id = $1 AND erased_at IS NULL',
        [scope],
      );
      const left = await asRole(
        fx.migratorUrl,
        'SELECT count(*)::int AS live FROM stored_text WHERE scope_id = $1 AND erased_at IS NULL',
        [scope],
      );
      assert.equal(left.rows[0].live, 0);
    } finally {
      await writer.end();
    }
  });

  test('TV-38 the runtime role cannot delete or truncate scopes or texts', async () => {
    const scope = await scopeRow();
    await liveRow(scope);
    await refused(
      fx.runtimeUrl,
      'DELETE FROM stored_text WHERE scope_id = $1',
      [scope],
      '42501',
    );
    await refused(
      fx.runtimeUrl,
      'DELETE FROM text_scope WHERE id = $1',
      [scope],
      '42501',
    );
    await refused(fx.runtimeUrl, 'TRUNCATE stored_text', [], '42501');
    await refused(fx.runtimeUrl, 'TRUNCATE text_scope', [], '42501');
  });
});
