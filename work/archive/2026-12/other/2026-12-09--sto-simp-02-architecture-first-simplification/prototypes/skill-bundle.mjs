// STO-SIMP-02 Part B specimen: one skill version as a single JSONB bundle,
// hydrated into Mastra's native InMemoryBlobStore behind the native
// CompositeVersionedSkillSource, compared with the incumbent lazy
// PostgresBlobStore source. Disposable PostgreSQL only (DB_TEST_ADMIN_URL).
// Evidence for a storage decision; not production code.
//
// Run from the Storyteller package after `tsc -p tsconfig.test.json`:
//   node --expose-gc --max-old-space-size=1536 <this file> <storyteller package dir>
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

const PKG = path.resolve(process.argv[2] ?? '.');
const req = createRequire(path.join(PKG, 'package.json'));
const pg = req('pg');
const imp = (p) => import(path.join(PKG, p));
const { provision } = await imp('build/test/fixtures/postgres.js');
const { memorySource, skillMd } = await imp(
  'build/test/fixtures/skills/memory-source.js',
);
const { prepareSkill, SKILL_LIMITS } = await imp('build/src/skills/prepare.js');
const { publishSkill } = await imp('build/src/skills/persist.js');
const { verifySkillTreeBlobs } = await imp('build/src/skills/blob-store.js');
const { skillSourceFor } = await imp('build/src/skills/skill-source.js');
const { canonicalDigest } = await imp('build/src/canonical.js');
const { InMemoryBlobStore } = await import(req.resolve('@mastra/core/storage'));
const { CompositeVersionedSkillSource, LocalSkillSource } = await import(
  req.resolve('@mastra/core/workspace')
);
const { sql } = await import(req.resolve('drizzle-orm'));

const RSS_CEILING = 1536 * 1024 * 1024;
const log = (...a) => console.log(...a);

const fx = await provision();
const db = fx.runtime;
const migrator = new pg.Client({ connectionString: fx.migratorUrl });
await migrator.connect();
// Specimen table, created by the migrator role so the runtime role gets its
// default privileges. Not a migration.
await migrator.query(`create table skill_bundle_specimen (
  id uuid primary key,
  digest text not null,
  created_at timestamptz not null default now(),
  bundle jsonb not null)`);

/* ---------- instrumentation: statements and bytes received ---------- */
const pool = db.$client;
const meter = { on: false, statements: 0, bytes: 0 };
pool.on('acquire', (client) => {
  if (client.__meter) return;
  client.__meter = true;
  client.connection.stream.on('data', (chunk) => {
    if (meter.on) meter.bytes += chunk.length;
  });
  const query = client.query.bind(client);
  client.query = (...args) => {
    const first = args[0];
    const text = typeof first === 'string' ? first : first.text;
    if (meter.on && !/^(begin|commit|rollback)\b/i.test(text.trim())) {
      meter.statements += 1;
    }
    return query(...args);
  };
});
async function metered(run) {
  Object.assign(meter, { on: true, statements: 0, bytes: 0 });
  const t = performance.now();
  try {
    const value = await run();
    return {
      value,
      ms: performance.now() - t,
      statements: meter.statements,
      bytes: meter.bytes,
    };
  } finally {
    meter.on = false;
  }
}

/* ---------- the proposed representation ---------- */
// One JSON value per skill version: the prepared tree and its distinct blobs.
const bundleOf = (skill) => ({
  name: skill.name,
  digest: skill.digest,
  tree: skill.tree,
  blobs: skill.blobs.map(({ hash, content, size, mimeType }) => ({
    hash,
    content,
    size,
    ...(mimeType === undefined ? {} : { mimeType }),
  })),
});

async function storeBundle(id, skill) {
  await db.execute(
    sql`insert into skill_bundle_specimen (id, digest, bundle) values (${id}, ${skill.digest}, ${JSON.stringify(bundleOf(skill))}::jsonb)`,
  );
}

/** Refuses before any runtime exposure: digest, exact blob set, bytes, sizes. */
async function verifiedBundle(row) {
  const b = row.bundle;
  if (b.digest !== row.digest || canonicalDigest(b.tree) !== row.digest) {
    throw new Error(`bundle ${row.id}: digest mismatch`);
  }
  const hashes = new Set(Object.values(b.tree.entries).map((e) => e.blobHash));
  const own = new Map(b.blobs.map((blob) => [blob.hash, blob]));
  if (own.size !== b.blobs.length || own.size !== hashes.size) {
    throw new Error(`bundle ${row.id}: blob set differs from the tree`);
  }
  const reader = {
    getMany: async (hs) =>
      new Map(hs.filter((h) => own.has(h)).map((h) => [h, own.get(h)])),
  };
  if (!(await verifySkillTreeBlobs(reader, b.tree, row.digest))) {
    throw new Error(`bundle ${row.id}: content does not match the tree`);
  }
  return b;
}

/** Native hydration: one statement, verify every bundle, then expose. */
async function hydratedSourceFor(ids) {
  const wanted = [...new Set(ids)];
  const { rows } = await db.execute(
    sql`select id, digest, created_at, bundle from skill_bundle_specimen where id in ${wanted}`,
  );
  if (rows.length !== wanted.length) throw new Error('skill version missing');
  const entries = [];
  const store = new InMemoryBlobStore();
  const verified = [];
  for (const row of rows) verified.push([row, await verifiedBundle(row)]);
  if (new Set(verified.map(([, b]) => b.name)).size !== verified.length) {
    throw new Error('two skill versions share one skill name');
  }
  for (const [row, b] of verified) {
    const createdAt = new Date(row.created_at);
    await store.putMany(b.blobs.map((blob) => ({ ...blob, createdAt })));
    entries.push({
      dirName: b.name,
      tree: b.tree,
      versionCreatedAt: createdAt,
    });
  }
  entries.sort((x, y) => (x.dirName < y.dirName ? -1 : 1));
  return new CompositeVersionedSkillSource(entries, store);
}

async function prepared(files, dir) {
  const r = await prepareSkill(memorySource(files), dir);
  assert.equal(r.status, 'prepared', JSON.stringify(r));
  return r.skill;
}
async function publishBoth(skill, files, dir) {
  // Incumbent rows through the real publisher; the bundle under the same id.
  const p = await publishSkill(db, memorySource(files), dir);
  assert.equal(p.status, 'published', JSON.stringify(p));
  await storeBundle(p.skillVersionId, skill);
  return p.skillVersionId;
}

/* ================= B1: correctness of the replacement ================= */
log('# B1 specimen');
const BOM = '﻿';
const tricky = {
  'tricky/SKILL.md': skillMd('tricky', 'Ünïcödé — 日本語 — emoji 🧭\n'),
  'tricky/references/bom.md': `${BOM}# Starts with a BOM\n`,
  'tricky/references/deep/er/nested.md': 'Four path segments.\n',
  'tricky/assets/shared.txt': 'shared bytes\n',
};
const trickySkill = await prepared(tricky, 'tricky');
const trickyId = await publishBoth(trickySkill, tricky, 'tricky');

const [stored] = (
  await db.execute(
    sql`select bundle, digest from skill_bundle_specimen where id = ${trickyId}`,
  )
).rows;
const [incumbentRow] = (
  await db.execute(sql`select digest from skill_version where id = ${trickyId}`)
).rows;
assert.equal(canonicalDigest(stored.bundle.tree), trickySkill.digest);
assert.equal(stored.digest, incumbentRow.digest);
log(
  '- tree digest survives the JSONB round-trip and equals skill_version.digest: PASS',
);

const src = await hydratedSourceFor([trickyId]);
for (const [file, content] of Object.entries(tricky)) {
  const read = await src.readFile(`/${file}`);
  assert.equal(read, content, file);
  assert.equal(
    Buffer.byteLength(read, 'utf8'),
    Buffer.byteLength(content, 'utf8'),
  );
}
assert.ok((await src.readFile('/tricky/references/bom.md')).startsWith(BOM));
log(
  '- UTF-8 bytes, BOM and a four-segment nested path read back exactly: PASS',
);

// Two versions of one skill sharing a resource; a second skill sharing a file.
const v1Files = {
  'pace/SKILL.md': skillMd('pace', 'Version one.\n'),
  'pace/assets/shared.txt': 'shared bytes\n',
};
const v2Files = {
  'pace/SKILL.md': skillMd('pace', 'Version two.\n'),
  'pace/assets/shared.txt': 'shared bytes\n',
};
const v1 = await prepared(v1Files, 'pace');
const v1Id = await publishBoth(v1, v1Files, 'pace');
const v2 = await prepared(v2Files, 'pace');
const v2Id = await publishBoth(v2, v2Files, 'pace');
assert.notEqual(v1.digest, v2.digest);
const oldSrc = await hydratedSourceFor([v1Id, trickyId]);
const newSrc = await hydratedSourceFor([v2Id, trickyId]);
assert.equal(await oldSrc.readFile('/pace/SKILL.md'), v1Files['pace/SKILL.md']);
assert.equal(await newSrc.readFile('/pace/SKILL.md'), v2Files['pace/SKILL.md']);
for (const s of [oldSrc, newSrc]) {
  assert.equal(await s.readFile('/pace/assets/shared.txt'), 'shared bytes\n');
  assert.equal(await s.readFile('/tricky/assets/shared.txt'), 'shared bytes\n');
}
log(
  '- old and new versions of one skill read their own bytes; shared contents serve both versions and both skills: PASS',
);

assert.deepEqual((await oldSrc.readdir('/')).map((e) => e.name).sort(), [
  'pace',
  'tricky',
]);
assert.equal(await oldSrc.exists('/other/SKILL.md'), false);
assert.equal(await oldSrc.exists('/pace/references/absent.md'), false);
await assert.rejects(oldSrc.readFile('/pace/SKILL.md.bak'));
await assert.rejects(oldSrc.readFile('/other/SKILL.md'));
log('- only the selected names and tree paths are exposed: PASS');

// Tampering in the stored JSONB is refused before any source exists.
async function refusedAfter(mutation, label) {
  await db.execute(
    sql`update skill_bundle_specimen set bundle = ${sql.raw(mutation)} where id = ${trickyId}`,
  );
  await assert.rejects(hydratedSourceFor([trickyId]), undefined, label);
  await db.execute(
    sql`update skill_bundle_specimen set bundle = ${JSON.stringify(bundleOf(trickySkill))}::jsonb where id = ${trickyId}`,
  );
  log(`- ${label}: refused before exposure: PASS`);
}
await refusedAfter(
  `jsonb_set(bundle, '{blobs}', (bundle->'blobs') - 0)`,
  'a missing blob',
);
await refusedAfter(
  `jsonb_set(bundle, '{blobs,0,content}', to_jsonb((bundle#>>'{blobs,0,content}') || 'x'))`,
  'altered bytes',
);
await refusedAfter(
  `jsonb_set(bundle, '{blobs,0,size}', to_jsonb((bundle#>>'{blobs,0,size}')::int + 1))`,
  'a wrong blob size',
);
await refusedAfter(
  `jsonb_set(bundle, '{tree,entries,SKILL.md,size}', '1'::jsonb)`,
  'a wrong tree size (digest changes)',
);
await refusedAfter(
  `jsonb_set(bundle, '{blobs}', (bundle->'blobs') || (bundle->'blobs'->0))`,
  'a duplicated blob',
);
assert.equal(
  await (await hydratedSourceFor([trickyId])).exists('/tricky/SKILL.md'),
  true,
);

// Observation: lone surrogates. Mastra hashes TextEncoder bytes (U+FFFD).
const loneFiles = { 'lone/SKILL.md': skillMd('lone', 'bad \ud800 half\n') };
const lone = await prepared(loneFiles, 'lone');
const loneJsonb = await db
  .execute(sql`select ${JSON.stringify(bundleOf(lone))}::jsonb as b`)
  .then(
    () => 'accepted',
    (e) => `refused (${e.cause?.code ?? e.code ?? 'error'})`,
  );
const loneText = await publishSkill(db, memorySource(loneFiles), 'lone').then(
  (r) => r.status,
  (e) => `error (${e.cause?.code ?? e.code ?? 'error'})`,
);
log(
  `- observation, lone surrogate in a file: jsonb ${loneJsonb}; incumbent text column ${loneText}`,
);

/* ================= B2: resource comparison ================= */
log('\n# B2 measurements');
// Input 1: the five content skills through the publisher's own source.
const contentDir = path.resolve(PKG, '../../../content/storyteller/skills');
const local = new LocalSkillSource({ basePath: contentDir });
const contentIds = [];
const contentReads = [];
for (const dir of [
  'compose-passage',
  'develop-corpus',
  'interpret-premise',
  'offer-intentions',
  'reconcile-continuity',
]) {
  const r = await prepareSkill(local, dir);
  assert.equal(r.status, 'prepared');
  const p = await publishSkill(db, local, dir);
  assert.equal(p.status, 'published');
  await storeBundle(p.skillVersionId, r.skill);
  contentIds.push(p.skillVersionId);
  contentReads.push(
    ...Object.keys(r.skill.tree.entries).map((f) => `/${r.skill.name}/${f}`),
  );
}

// Input 2: eight valid maximum-size skills: SKILL.md 64 KiB + six 32 KiB
// resources = 256 KiB each. Seeded pseudo-random word text (compressible prose).
let seed = 42;
const rand = () =>
  (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const WORDS =
  'the of and narrator scene river lantern quiet echo stone ledger winter thread pale market harbour vow ember tide'.split(
    ' ',
  );
const text = (bytes, head = '') => {
  let s = head;
  while (s.length < bytes)
    s +=
      WORDS[Math.floor(rand() * WORDS.length)] + (rand() < 0.1 ? '.\n' : ' ');
  return s.slice(0, bytes);
};
const maxIds = [];
const maxReads = [];
for (let i = 1; i <= 8; i += 1) {
  const name = `max-skill-${i}`;
  const head = `---\nname: ${name}\ndescription: Maximum-size specimen ${i}.\n---\n`;
  const files = { [`${name}/SKILL.md`]: text(SKILL_LIMITS.skillMdBytes, head) };
  for (let j = 1; j <= 6; j += 1)
    files[`${name}/references/part-${j}.md`] = text(SKILL_LIMITS.resourceBytes);
  const total = Object.values(files).reduce(
    (n, c) => n + Buffer.byteLength(c),
    0,
  );
  assert.equal(total, SKILL_LIMITS.bundleBytes);
  const skill = await prepared(files, name);
  maxIds.push(await publishBoth(skill, files, name));
  maxReads.push(`/${name}/SKILL.md`, `/${name}/references/part-1.md`);
}

async function sizes(ids) {
  const { rows } = await db.execute(sql`select
    sum(octet_length(bundle::text))::bigint as json_bytes,
    sum(pg_column_size(bundle))::bigint as stored_bytes
    from skill_bundle_specimen where id in ${ids}`);
  const inc = await db.execute(sql`select
    (select sum(pg_column_size(tree))::bigint from skill_version where id in ${ids}) as tree_stored,
    (select sum(pg_column_size(b.content))::bigint from skill_blob b where b.hash in (
       select e.value->>'blobHash' from skill_version v, jsonb_each(v.tree->'entries') e where v.id in ${ids})) as blob_stored`);
  return { ...rows[0], ...inc.rows[0] };
}

const mib = (n) => (n / 1024 / 1024).toFixed(1);
async function scenario(label, ids, reads) {
  log(`\n## ${label}: ${ids.length} skills, reads ${reads.length} files`);
  log('sizes', await sizes(ids));
  for (const [kind, build] of [
    ['incumbent lazy PostgresBlobStore', () => skillSourceFor(db, ids)],
    ['proposed hydrated InMemoryBlobStore', () => hydratedSourceFor(ids)],
  ]) {
    await build(); // warm
    const construct = await metered(build);
    const readAll = await metered(async () => {
      for (const f of reads) await construct.value.readFile(f);
    });
    log(
      `${kind}: construct ${construct.ms.toFixed(1)} ms, ${construct.statements} statements, ${construct.bytes} bytes received; ` +
        `reads ${readAll.ms.toFixed(1)} ms, ${readAll.statements} statements, ${readAll.bytes} bytes received`,
    );
    for (const n of [1, 16, 64]) {
      global.gc();
      global.gc();
      const before = process.memoryUsage();
      const held = [];
      const t = performance.now();
      const batch = await metered(() =>
        Promise.all(Array.from({ length: n }, build)),
      );
      held.push(...batch.value);
      for (const s of held)
        for (const f of reads.slice(0, 2)) await s.readFile(f);
      global.gc();
      global.gc();
      const after = process.memoryUsage();
      log(
        `  retained ${String(n).padStart(2)}: build ${(performance.now() - t).toFixed(0)} ms, ${batch.statements} statements, ` +
          `${mib(batch.bytes)} MiB received; heapUsed +${mib(after.heapUsed - before.heapUsed)} MiB, ` +
          `external+arrayBuffers +${mib(after.external + after.arrayBuffers - before.external - before.arrayBuffers)} MiB, rss ${mib(after.rss)} MiB`,
      );
      held.length = 0;
      global.gc();
      global.gc();
      if (process.memoryUsage().rss > RSS_CEILING) {
        log('  stopped: RSS ceiling');
        break;
      }
    }
  }
}
await scenario('five content skills', contentIds, contentReads);
await scenario('eight maximum-size skills', maxIds, maxReads);

await migrator.end();
await fx.cleanup();
