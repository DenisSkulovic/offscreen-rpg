import { AuthorityDenied } from '@offscreen/stories';
// WVW-07 T06c native suite: the story content store (chain policy, class rule, corruption,
// idempotence, large documents, erased-digest edges). Requires DB_TEST_ADMIN_URL
// (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, mock, test } from 'node:test';
import { Client } from 'pg';
import {
  CHAIN_POLICY,
  CodecBusyError,
  CorruptContentError,
  decodeChain,
  digestOf,
  encodeFull,
} from '@offscreen/text-versioning';
import { lockContentScopeShared } from '../../../src/legacy/content/locks.js';
import {
  ContentErasedError,
  contentFailureClass,
} from '../../../src/legacy/content/errors.js';
import { eraseContent } from '../../../src/legacy/content/erase.js';
import {
  prepareContent,
  putContent,
  referenceContent,
} from '../../../src/legacy/content/write.js';
import {
  readContentTexts,
  readUnerasedTexts,
} from '../../../src/legacy/content/read.js';
import {
  ContentCorruptRefusal,
  ContentErasedRefusal,
} from '../../../src/legacy/workspace/file-errors.js';
import { provision, type StoryPlayFixture } from '../../fixtures/postgres.js';
import {
  queryOne,
  queryRows,
  seedStory,
  openWorking,
  sha256,
  withSuperuser,
  clearErasureMarker,
} from '../../fixtures/rows.js';

let fx: StoryPlayFixture;
let admin: Client;

before(async () => {
  fx = await provision();
  admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
});
after(async () => {
  await admin.end().catch(() => undefined);
  await fx.cleanup();
});

interface ContentStateRow extends Record<string, unknown> {
  encoding: string;
  base_digest: string | null;
  depth: number;
  chain_bytes: number;
  class: string;
  erased: boolean;
  plen: number | null;
  payload: Buffer | null;
}

interface CountRow extends Record<string, unknown> {
  n: number;
}

interface WorkingRevisionDigestRow extends Record<string, unknown> {
  content_digest: string;
}

type Class = 'authoritative' | 'optional';

const prose = (lines: number, salt = 0) =>
  Array.from(
    { length: lines },
    (_, i) =>
      `Line ${String(i)}: the quick brown fox ${String((i * 7919 + salt) % 1000)} jumps over the lazy dog.`,
  ).join('\n');

/** One capture as the write path does it: encode against the captured parent, then insert under the shared scope lock. */
async function put(
  storyId: string,
  text: string,
  rowClass: Class,
  baseText?: string,
): Promise<string> {
  const prepared = await prepareContent({
    text,
    ...(baseText === undefined
      ? {}
      : { base: { digest: digestOf(baseText), text: baseText } }),
  });
  await fx.runtime.transaction(async (tx) => {
    await lockContentScopeShared(tx, storyId);
    await putContent(tx, storyId, prepared, 'text/plain', rowClass);
  });
  return prepared.digest;
}

const read = (storyId: string, digest: string) =>
  fx.runtime.transaction(async (tx) =>
    (await readContentTexts(tx, storyId, [digest])).get(digest),
  );

const row = (storyId: string, digest: string) =>
  queryOne<ContentStateRow>(
    admin,
    `select encoding, base_digest, depth::int as depth, chain_bytes::int as chain_bytes, class,
            erased_at is not null as erased, octet_length(payload)::int as plen, payload
     from story_play_content where story_id = $1 and digest = $2`,
    [storyId, digest],
  );

test('a parentless capture is one full frame; replaying a write is idempotent', async () => {
  const { storyId } = await seedStory(fx);
  const text = prose(300);
  const started = process.hrtime.bigint();
  const digest = await put(storyId, text, 'authoritative');
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  const r = await row(storyId, digest);
  assert.equal(r.encoding, 'zstd');
  assert.equal(r.base_digest, null);
  assert.deepEqual([r.depth, r.chain_bytes], [0, 0]);
  assert.ok(r.plen !== null);
  assert.ok(r.plen < Buffer.byteLength(text) / 4, 'compressed');
  assert.equal(await read(storyId, digest), text);
  console.log(
    `parentless full-frame capture of ${String(Buffer.byteLength(text))} bytes: ${ms.toFixed(1)} ms`,
  );

  // Incompressible tiny text is stored raw.
  const tiny = await put(storyId, 'x', 'optional');
  assert.equal((await row(storyId, tiny)).encoding, 'raw');
  assert.equal(await read(storyId, tiny), 'x');

  // The same write again: one row, the same bytes, the class unchanged.
  const before = await row(storyId, digest);
  await put(storyId, text, 'authoritative');
  await put(storyId, text, 'optional');
  const after = await row(storyId, digest);
  assert.deepEqual(after, before);
  assert.equal(
    (
      await queryOne<CountRow>(
        admin,
        'select count(*)::int as n from story_play_content where story_id = $1 and digest = $2',
        [storyId, digest],
      )
    ).n,
    1,
  );
});

test('reusing an existing digest that needs no upgrade locks once and writes nothing', async () => {
  const { storyId } = await seedStory(fx);
  const base = prose(200, 8);
  const text = `${base}\nreused`;
  await put(storyId, base, 'authoritative');
  const digest = await put(storyId, text, 'authoritative', base);
  const optional = await put(storyId, `${base}\nlight`, 'optional', base);
  const prepared = await prepareContent({
    text,
    base: { digest: digestOf(base), text: base },
  });
  assert.ok(prepared.base, 'a delta was prepared');
  const optionalPrepared = await prepareContent({
    text: `${base}\nlight`,
    base: { digest: digestOf(base), text: base },
  });
  const cases = [
    { prepared, rowClass: 'authoritative' as const, digest },
    { prepared, rowClass: 'optional' as const, digest },
    {
      prepared: optionalPrepared,
      rowClass: 'optional' as const,
      digest: optional,
    },
  ];
  for (const c of cases) {
    const before = await row(storyId, c.digest);
    const result = await fx.runtime.transaction(async (tx) => {
      await lockContentScopeShared(tx, storyId);
      const insert = mock.method(tx, 'insert');
      const execute = mock.method(tx, 'execute');
      const out = await putContent(
        tx,
        storyId,
        c.prepared,
        'text/plain',
        c.rowClass,
      );
      assert.equal(insert.mock.callCount(), 0, 'no insert');
      assert.equal(execute.mock.callCount(), 1, 'only the lockRows statement');
      return out;
    });
    assert.deepEqual(result, { digest: c.digest });
    assert.deepEqual(await row(storyId, c.digest), before);
  }
});

test('a delta records its base, depth and the chain bytes of its ancestors; the chain reads back exactly', async () => {
  const { storyId } = await seedStory(fx);
  const t0 = prose(200);
  const t1 = `${t0}\nsecond`;
  const t2 = `${t1}\nthird`;
  const d0 = await put(storyId, t0, 'authoritative');
  const d1 = await put(storyId, t1, 'authoritative', t0);
  const d2 = await put(storyId, t2, 'authoritative', t1);
  const r0 = await row(storyId, d0);
  const r1 = await row(storyId, d1);
  const r2 = await row(storyId, d2);
  assert.equal(r1.encoding, 'zstd-delta');
  assert.equal(r1.base_digest, d0);
  assert.ok(r1.plen !== null);
  assert.deepEqual([r1.depth, r1.chain_bytes], [1, r1.plen]);
  assert.equal(r2.base_digest, d1);
  assert.ok(r2.plen !== null);
  assert.deepEqual([r2.depth, r2.chain_bytes], [2, r1.plen + r2.plen]);
  assert.equal(r0.depth, 0);
  assert.equal(await read(storyId, d2), t2);
  assert.equal(await read(storyId, d1), t1);
});

test('chain policy under the base lock: at most K live dependents and depth 32, else a full frame', async () => {
  const { storyId } = await seedStory(fx);
  const base = prose(200);
  const baseDigest = await put(storyId, base, 'authoritative');
  const children: string[] = [];
  for (let i = 0; i < CHAIN_POLICY.maxDependents + 1; i += 1) {
    children.push(
      await put(storyId, `${base}\nedit ${String(i)}`, 'authoritative', base),
    );
  }
  const kinds = [];
  for (const d of children) {
    kinds.push(await row(storyId, d));
  }
  assert.equal(
    kinds.filter((r) => r.base_digest === baseDigest).length,
    CHAIN_POLICY.maxDependents,
  );
  const last = kinds.at(-1);
  assert.ok(last, 'a dependent row exists');
  assert.equal(last.base_digest, null, 'the 17th dependent is a full frame');
  assert.notEqual(last.encoding, 'zstd-delta');
  const lastChild = children.at(-1);
  assert.ok(lastChild, 'the last child digest exists');
  assert.equal(
    await read(storyId, lastChild),
    `${base}\nedit ${String(CHAIN_POLICY.maxDependents)}`,
  );

  // Depth: 32 deltas stack on the root; the 33rd edit is a full frame.
  let text = prose(150, 3);
  let digest = await put(storyId, text, 'authoritative');
  const depths = [0];
  let deepest: { digest: string; text: string } | undefined;
  for (let i = 1; i <= CHAIN_POLICY.maxDepth + 1; i += 1) {
    const next = `${text}\nextra ${String(i)}`;
    digest = await put(storyId, next, 'authoritative', text);
    const r = await row(storyId, digest);
    depths.push(r.depth);
    if (r.depth === CHAIN_POLICY.maxDepth) {
      deepest = { digest, text: next };
    }
    assert.ok(
      r.chain_bytes <= CHAIN_POLICY.maxChainFactor * Buffer.byteLength(next),
    );
    text = next;
  }
  assert.deepEqual(
    depths.slice(0, 33),
    Array.from({ length: 33 }, (_, i) => i),
  );
  assert.equal(depths[33], 0, 'depth 33 is refused: a full frame');
  assert.equal(await read(storyId, digest), text);
  // A read follows the deepest chain a write was permitted.
  assert.ok(deepest, 'depth cap was reached');
  assert.equal(await read(storyId, deepest.digest), deepest.text);
});

test('the class rule: an authoritative row never deltas on an optional base; an optional row may', async () => {
  const { storyId } = await seedStory(fx);
  const optional = prose(200, 1);
  await put(storyId, optional, 'optional');
  const authoritative = await put(
    storyId,
    `${optional}\nkept`,
    'authoritative',
    optional,
  );
  const a = await row(storyId, authoritative);
  assert.equal(a.base_digest, null);
  assert.equal(a.encoding, 'zstd');

  const solid = prose(200, 2);
  const solidDigest = await put(storyId, solid, 'authoritative');
  const light = await put(storyId, `${solid}\nlight`, 'optional', solid);
  const l = await row(storyId, light);
  assert.equal(l.base_digest, solidDigest);
  assert.equal(l.class, 'optional');
});

test('upgrade is optional to authoritative only; a delta on an optional base becomes a full frame', async () => {
  const { storyId } = await seedStory(fx);
  const b = prose(200, 4);
  const d = `${b}\nchild`;
  const d2 = `${b}\nsibling`;
  const bDigest = await put(storyId, b, 'optional');
  const dDigest = await put(storyId, d, 'optional', b);
  const d2Digest = await put(storyId, d2, 'optional', b);
  assert.equal((await row(storyId, dDigest)).encoding, 'zstd-delta');

  // An authoritative write of the text, without a base in hand, upgrades and re-encodes it.
  await put(storyId, d, 'authoritative');
  const upgraded = await row(storyId, dDigest);
  assert.equal(upgraded.class, 'authoritative');
  assert.equal(upgraded.base_digest, null);
  assert.deepEqual([upgraded.depth, upgraded.chain_bytes], [0, 0]);
  assert.notEqual(upgraded.encoding, 'zstd-delta');
  assert.equal(await read(storyId, dDigest), d);
  assert.equal(
    (await row(storyId, bDigest)).class,
    'optional',
    'the base is untouched',
  );

  // An authoritative reference by digest alone does the same, decoding the row's own chain.
  await fx.runtime.transaction(async (tx) => {
    await lockContentScopeShared(tx, storyId);
    await referenceContent(tx, storyId, d2Digest);
  });
  const referenced = await row(storyId, d2Digest);
  assert.deepEqual(
    [referenced.class, referenced.base_digest, referenced.depth],
    ['authoritative', null, 0],
  );
  assert.equal(await read(storyId, d2Digest), d2);

  // A reference to a digest the story does not hold fails closed.
  await assert.rejects(
    fx.runtime.transaction(async (tx) => {
      await lockContentScopeShared(tx, storyId);
      await referenceContent(tx, storyId, sha256('nothing'));
    }),
    CorruptContentError,
  );

  // Never downgraded.
  await put(storyId, d, 'optional');
  assert.equal((await row(storyId, dDigest)).class, 'authoritative');

  // A delta whose base is authoritative keeps its delta when upgraded.
  const e = `${b}\nthird`;
  const eDigest = await put(storyId, e, 'optional', b);
  await put(storyId, b, 'authoritative');
  await put(storyId, e, 'authoritative');
  const kept = await row(storyId, eDigest);
  assert.deepEqual(
    [kept.class, kept.encoding, kept.base_digest],
    ['authoritative', 'zstd-delta', bDigest],
  );
});

test('corruption reads corrupt with nothing substituted: a bad payload, a wrong digest, an erased base, a missing base', async () => {
  const { storyId } = await seedStory(fx);
  const b = prose(200, 5);
  const bDigest = await put(storyId, b, 'authoritative');
  const mk = async (suffix: string) => {
    const text = `${b}\n${suffix}`;
    return { text, digest: await put(storyId, text, 'authoritative', b) };
  };
  const failsCorrupt = async (digest: string) => {
    const before = await row(storyId, digest);
    await assert.rejects(read(storyId, digest), (e: unknown) => {
      assert.ok(e instanceof CorruptContentError, String(e));
      assert.equal(contentFailureClass(e), 'corrupt');
      return true;
    });
    assert.deepEqual(
      await row(storyId, digest),
      before,
      'nothing was written or substituted',
    );
  };

  const bad = await mk('bad payload');
  await queryRows<Record<string, never>>(
    admin,
    'update story_play_content set payload = $3 where story_id = $1 and digest = $2',
    [storyId, bad.digest, Buffer.from('not a zstd frame')],
  );
  await failsCorrupt(bad.digest);

  const wrong = await put(storyId, prose(120, 6), 'authoritative');
  const other = await encodeFull('a different text');
  await queryRows<Record<string, never>>(
    admin,
    'update story_play_content set payload = $3, encoding = $4 where story_id = $1 and digest = $2',
    [storyId, wrong, other.payload, other.encoding],
  );
  await failsCorrupt(wrong);

  // A live dependent whose base was erased behind its back.
  const orphan = await mk('erased base');
  const baseB = prose(180, 7);
  const bb = await put(storyId, baseB, 'authoritative');
  const dep = await put(storyId, `${baseB}\ndep`, 'authoritative', baseB);
  await queryRows<Record<string, never>>(
    admin,
    'update story_play_content set payload = null, base_digest = null, erased_at = now() where story_id = $1 and digest = $2',
    [storyId, bb],
  );
  await failsCorrupt(dep);

  // A missing base row (only a superuser can delete it past the foreign key).
  await withSuperuser(fx, async (su) => {
    await su.query('set session_replication_role = replica');
    await su.query(
      'delete from story_play_content where story_id = $1 and digest = $2',
      [storyId, bDigest],
    );
  });
  await failsCorrupt(orphan.digest);

  // Through the filesystem the same corruption is the same class, never a substituted text.
  const h = await openWorking(fx);
  await h.mount().fs.writeFile('c.md', 'corruptible body');
  await queryRows<Record<string, never>>(
    admin,
    'update story_play_content set payload = $3 where story_id = $1 and digest = $2',
    [h.storyId, sha256('corruptible body'), Buffer.from('garbage')],
  );
  await assert.rejects(h.mount().fs.readFile('c.md'), ContentCorruptRefusal);
});

test('CodecBusyError maps to busy and leaves the row alone', async () => {
  const { storyId } = await seedStory(fx);
  // Semi-compressible text whose zstd payload exceeds the codec's 1 MiB admission threshold.
  const big = randomBytes(2_400_000).toString('base64');
  const digest = await put(storyId, big, 'authoritative');
  const stored = await row(storyId, digest);
  assert.equal(stored.encoding, 'zstd');
  assert.ok(stored.plen !== null, 'payload length');
  assert.ok(
    stored.plen > 1_048_576,
    `payload ${String(stored.plen)} must need a permit`,
  );
  assert.ok(stored.payload, 'zstd payload bytes');
  const frame = {
    encoding: 'zstd' as const,
    payload: stored.payload,
  };

  const floodControl = { stop: false };
  const flood = (async () => {
    while (!floodControl.stop) {
      for (let i = 0; i < 80; i += 1) {
        decodeChain([frame], digest).catch(() => undefined);
      }
      await new Promise((r) => setImmediate(r));
    }
  })();
  let busy: unknown;
  try {
    for (let attempt = 0; attempt < 30 && busy === undefined; attempt += 1) {
      try {
        await read(storyId, digest);
      } catch (e) {
        if (!(e instanceof CodecBusyError)) {
          throw e;
        }
        busy = e;
      }
    }
  } finally {
    floodControl.stop = true;
    await flood;
  }
  assert.ok(
    busy instanceof CodecBusyError,
    'the saturated codec refused the read',
  );
  assert.equal(contentFailureClass(busy), 'busy');
  // Once the queue drains the same read succeeds, and the row never changed.
  let text: string | undefined;
  for (let i = 0; i < 100 && text === undefined; i += 1) {
    try {
      text = await read(storyId, digest);
    } catch (e) {
      if (!(e instanceof CodecBusyError)) {
        throw e;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  assert.equal(text, big);
  assert.deepEqual(await row(storyId, digest), stored);
});

test('an 8 MiB document with small edits stays inside the chain policy and reads back exactly', async () => {
  const h = await openWorking(fx);
  const limit = 8 * 1024 * 1024;
  const lines: string[] = [];
  let size = 0;
  while (size < limit - 2000) {
    const line = randomBytes(60).toString('base64');
    lines.push(line);
    size += line.length + 1;
  }
  let text = lines.join('\n');
  assert.ok(Buffer.byteLength(text) <= limit - 1000);
  const timings: number[] = [];
  const t0 = process.hrtime.bigint();
  await h.mount().fs.writeFile('big.md', text);
  timings.push(Number(process.hrtime.bigint() - t0) / 1e6);
  const digests = [digestOf(text)];
  for (let i = 0; i < 4; i += 1) {
    const at = 1000 + i * 40_000;
    text = `${text.slice(0, at)}EDIT-${String(i)}${text.slice(at + 5)}`;
    const started = process.hrtime.bigint();
    await h.mount().fs.writeFile('big.md', text);
    timings.push(Number(process.hrtime.bigint() - started) / 1e6);
    digests.push(digestOf(text));
  }
  const stored: ContentStateRow[] = [];
  for (const d of digests) {
    stored.push(await row(h.storyId, d));
  }
  const rootStored = stored[0];
  assert.ok(rootStored, 'full-frame capture row');
  assert.notEqual(rootStored.encoding, 'zstd-delta');
  for (let i = 1; i < stored.length; i += 1) {
    const editRow = stored[i];
    assert.ok(editRow, `stored row for edit ${String(i)}`);
    assert.equal(editRow.encoding, 'zstd-delta', `edit ${String(i)}`);
    assert.equal(editRow.base_digest, digests[i - 1]);
    assert.equal(editRow.depth, i);
    assert.ok(editRow.plen !== null);
    assert.ok(editRow.plen < 64 * 1024, `delta ${String(editRow.plen)} bytes`);
    assert.ok(
      editRow.chain_bytes <=
        CHAIN_POLICY.maxChainFactor * Buffer.byteLength(text),
    );
  }
  const started = process.hrtime.bigint();
  assert.equal(await h.mount().fs.readFile('big.md'), text);
  const readMs = Number(process.hrtime.bigint() - started) / 1e6;
  const fullCaptureMs = timings[0];
  assert.ok(fullCaptureMs !== undefined, 'full capture timing');
  console.log(
    `8 MiB document: full capture ${fullCaptureMs.toFixed(0)} ms, edits ${timings
      .slice(1)
      .map((t) => t.toFixed(0))
      .join('/')} ms, depth-4 read ${readMs.toFixed(0)} ms, delta bytes ${stored
      .slice(1)
      .map((s) => String(s.plen))
      .join('/')}`,
  );
});

test('an erased digest stays erased: reads return content-erased, writes are refused, nothing is written into the row', async () => {
  const h = await openWorking(fx);
  await h.mount().fs.writeFile('gone.md', 'text that will be erased');
  const digest = sha256('text that will be erased');
  const erased = await eraseContent(fx.runtime, h.storyId, digest);
  assert.deepEqual(erased, { kind: 'erased', reencoded: 0 });
  const gap = await row(h.storyId, digest);
  assert.equal(gap.erased, true);
  assert.equal(gap.payload, null);

  // The honest gap: the revision and its document remain; the read is the recoverable class.
  const rev = (
    await queryRows<WorkingRevisionDigestRow>(
      admin,
      'select content_digest from story_play_working_revision where working_set_id = $1',
      [h.setId],
    )
  )[0];
  assert.ok(rev, 'working revision row');
  assert.equal(rev.content_digest, digest);
  await assert.rejects(read(h.storyId, digest), (e: unknown) => {
    assert.ok(e instanceof ContentErasedError);
    assert.equal(e.digest, digest);
    assert.equal(contentFailureClass(e), 'content-erased');
    return true;
  });
  await assert.rejects(h.mount().fs.readFile('gone.md'), (e: unknown) => {
    assert.ok(e instanceof AuthorityDenied, String(e));
    return true;
  });
  await clearErasureMarker(fx, h.attemptId);
  await assert.rejects(h.mount().fs.readFile('gone.md'), ContentErasedRefusal);

  // Re-inserting the digest, by text or by reference, is refused and leaves the row erased.
  await assert.rejects(
    put(h.storyId, 'text that will be erased', 'authoritative'),
    ContentErasedError,
  );
  await assert.rejects(
    fx.runtime.transaction(async (tx) => {
      await lockContentScopeShared(tx, h.storyId);
      await referenceContent(tx, h.storyId, digest);
    }),
    ContentErasedError,
  );
  // The write path refuses it as a recoverable content-erased, never reading its own write as erased.
  const beforeRow = (
    await queryRows<CountRow>(
      admin,
      'select count(*)::int as n from story_play_working_revision where working_set_id = $1',
      [h.setId],
    )
  )[0];
  assert.ok(beforeRow, 'revision count before');
  const before = beforeRow.n;
  await assert.rejects(
    h.mount().fs.writeFile('again.md', 'text that will be erased'),
    (e: unknown) =>
      e instanceof ContentErasedRefusal && e.message === 'content-erased',
  );
  const afterCountRow = (
    await queryRows<CountRow>(
      admin,
      'select count(*)::int as n from story_play_working_revision where working_set_id = $1',
      [h.setId],
    )
  )[0];
  assert.ok(afterCountRow, 'revision count after');
  assert.equal(afterCountRow.n, before);
  const after = await row(h.storyId, digest);
  assert.deepEqual(
    [after.erased, after.payload, after.base_digest],
    [true, null, null],
  );
  assert.deepEqual(await eraseContent(fx.runtime, h.storyId, digest), {
    kind: 'already-erased',
  });
});

test('the tolerant read omits only erased targets, in one recursive statement per batch', async () => {
  const { storyId } = await seedStory(fx);
  const base = prose(200, 9);
  const live = `${base}\nlive`;
  const baseDigest = await put(storyId, base, 'authoritative');
  const liveDigest = await put(storyId, live, 'authoritative', base);
  const goneA = await put(storyId, 'erased a', 'authoritative');
  const goneB = await put(storyId, 'erased b', 'authoritative');
  for (const d of [goneA, goneB]) {
    assert.equal((await eraseContent(fx.runtime, storyId, d)).kind, 'erased');
  }
  const readOnce = (digests: string[]) =>
    fx.runtime.transaction(async (tx) => {
      const execute = mock.method(tx, 'execute');
      try {
        return await readUnerasedTexts(tx, storyId, digests);
      } finally {
        assert.equal(
          execute.mock.callCount(),
          digests.length === 0 ? 0 : 1,
          'one recursive statement',
        );
      }
    });

  // Mixed live and erased targets with duplicates.
  const mixed = await readOnce([
    liveDigest,
    goneA,
    liveDigest,
    baseDigest,
    goneA,
    goneB,
  ]);
  assert.deepEqual(
    [...mixed.entries()],
    [
      [liveDigest, live],
      [baseDigest, base],
    ],
  );
  assert.equal((await readOnce([goneA, goneB, goneA])).size, 0, 'all erased');
  assert.equal((await readOnce([])).size, 0, 'empty input');

  // A missing target is corrupt, not omitted.
  await assert.rejects(
    readOnce([liveDigest, goneA, sha256('absent')]),
    CorruptContentError,
  );

  // A corrupted live target next to an erased sibling still fails closed.
  const bad = await put(storyId, prose(120, 10), 'authoritative');
  await queryRows<Record<string, never>>(
    admin,
    'update story_play_content set payload = $3 where story_id = $1 and digest = $2',
    [storyId, bad, Buffer.from('not a zstd frame')],
  );
  await assert.rejects(readOnce([goneA, bad]), CorruptContentError);

  // The strict read still refuses an erased target.
  await assert.rejects(
    fx.runtime.transaction((tx) =>
      readContentTexts(tx, storyId, [liveDigest, goneA]),
    ),
    ContentErasedError,
  );
});
