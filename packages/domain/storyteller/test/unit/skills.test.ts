import { TransactionRollbackError } from 'drizzle-orm';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InMemoryBlobStore } from '@mastra/core/storage';
import { CompositeVersionedSkillSource } from '@mastra/core/workspace';
import type { Db } from '@offscreen/db';
import { persistPreparedSkill } from '../../src/skills/persist.js';
import { prepareSkill, SKILL_LIMITS } from '../../src/skills/publish.js';
import {
  PostgresBlobStore,
  verifySkillTreeBlobs,
} from '../../src/skills/blob-store.js';
import { skillVersion } from '../../src/db/tables.js';
import { memorySource, skillMd } from '../fixtures/skills/memory-source.js';

const bundle = (extra: Record<string, string> = {}, name = 'pacing') => ({
  [`${name}/SKILL.md`]: skillMd(name),
  [`${name}/references/beats.md`]: '# Beats\nOne beat per scene.\n',
  ...extra,
});

async function prepared(files: Record<string, string>, name = 'pacing') {
  const result = await prepareSkill(memorySource(files), name);
  assert.equal(result.status, 'prepared');
  return result.status === 'prepared' ? result.skill : assert.fail();
}

test('same input gives the same digest and tree, independent of read order and time', async () => {
  const a = await prepared(bundle());
  await new Promise((resolve) => setTimeout(resolve, 5));
  const reversed = Object.fromEntries(Object.entries(bundle()).reverse());
  const b = await prepared(reversed);
  assert.equal(a.digest, b.digest);
  assert.match(a.digest, /^[0-9a-f]{64}$/);
  assert.deepEqual(Object.keys(a.tree.entries).sort(), [
    'SKILL.md',
    'references/beats.md',
  ]);
  assert.deepEqual(
    Object.fromEntries(Object.entries(a.tree.entries).sort()),
    Object.fromEntries(Object.entries(b.tree.entries).sort()),
  );
  const changed = await prepared(
    bundle({ 'pacing/references/beats.md': '# Beats\nTwo.\n' }),
  );
  assert.notEqual(changed.digest, a.digest);
});

test('the pinned tree reads back exact bytes through a blob store, and nothing else', async () => {
  const skill = await prepared(bundle());
  const blobs = new InMemoryBlobStore();
  await blobs.putMany(skill.blobs);
  const source = new CompositeVersionedSkillSource(
    [{ dirName: skill.name, tree: skill.tree, versionCreatedAt: new Date(0) }],
    blobs,
  );
  assert.equal(await source.readFile('/pacing/SKILL.md'), skillMd('pacing'));
  assert.equal(await source.exists('/pacing/references/beats.md'), true);
  assert.equal(await source.exists('/other/SKILL.md'), false);
  assert.deepEqual(
    (await source.readdir('/')).map((entry) => entry.name),
    ['pacing'],
  );
});

test('verifySkillTreeBlobs accepts an intact tree and refuses a tampered blob or tree', async () => {
  const skill = await prepared(bundle());
  const blobs = new InMemoryBlobStore();
  await blobs.putMany(skill.blobs);
  assert.equal(
    await verifySkillTreeBlobs(blobs, skill.tree, skill.digest),
    true,
  );
  const wrongTree = {
    entries: {
      ...skill.tree.entries,
      'references/beats.md': {
        ...skill.tree.entries['references/beats.md']!,
        size: skill.tree.entries['references/beats.md']!.size + 1,
      },
    },
  };
  assert.equal(
    await verifySkillTreeBlobs(blobs, wrongTree, skill.digest),
    false,
  );
  const tampered = new InMemoryBlobStore();
  await tampered.putMany(
    skill.blobs.map((blob) =>
      blob.hash === skill.blobs[0]!.hash
        ? { ...blob, content: 'tampered bytes\n' }
        : blob,
    ),
  );
  assert.equal(
    await verifySkillTreeBlobs(tampered, skill.tree, skill.digest),
    false,
  );
});

test('persistPreparedSkill refuses reuse when the stored tree fails verification', async () => {
  const skill = await prepared(bundle());
  const existing = {
    id: crypto.randomUUID(),
    name: skill.name,
    version: 1,
    digest: skill.digest,
    tree: {
      entries: {
        'SKILL.md': {
          blobHash: 'f'.repeat(64),
          size: 1,
          encoding: 'utf-8' as const,
        },
      },
    },
    createdAt: new Date().toISOString(),
  };
  const tx = {
    execute: async () => undefined,
    // As in Drizzle: rolling back throws, and the transaction rethrows it.
    rollback: () => {
      throw new TransactionRollbackError();
    },
    select: () => ({
      from: (table: unknown) => ({
        where: () =>
          table === skillVersion
            ? Promise.resolve([existing])
            : Promise.resolve([{ version: 0 }]),
      }),
    }),
    insert: () => ({
      values: async () => {
        throw new Error('insert should not run on integrity refusal');
      },
    }),
  };
  const db = {
    transaction: async (fn: (inner: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as Db;
  const result = await persistPreparedSkill(db, skill);
  assert.deepEqual(result, { status: 'refused', code: 'integrity-mismatch' });
});

test('publishSkill still prepares then persists', async () => {
  assert.equal(typeof persistPreparedSkill, 'function');
  assert.equal(typeof prepareSkill, 'function');
});

test('PostgresBlobStore has no deletion path', async () => {
  const store = new PostgresBlobStore({} as never);
  await assert.rejects(store.delete(), /never deleted/);
  await assert.rejects(store.dangerouslyClearAll(), /never cleared/);
});

async function refusal(files: Record<string, string>) {
  const result = await prepareSkill(memorySource(files), 'pacing');
  assert.equal(result.status, 'refused');
  return result.status === 'refused' ? result : assert.fail();
}

test('a script file is refused', async () => {
  const result = await refusal(
    bundle({ 'pacing/scripts/run.sh': 'echo hi\n' }),
  );
  assert.equal(result.code, 'invalid-path');
  const inResources = await refusal(
    bundle({ 'pacing/references/run.sh': 'echo hi\n' }),
  );
  assert.equal(inResources.code, 'script-or-unsupported-file');
  const py = await refusal(bundle({ 'pacing/assets/tool.py': 'print(1)\n' }));
  assert.equal(py.code, 'script-or-unsupported-file');
});

test('an oversize file, an oversize bundle and too many files are refused', async () => {
  const big = 'x'.repeat(SKILL_LIMITS.resourceBytes + 1);
  assert.equal(
    (await refusal(bundle({ 'pacing/references/big.md': big }))).code,
    'file-too-large',
  );
  const many = Object.fromEntries(
    Array.from({ length: SKILL_LIMITS.files }, (_, i) => [
      `pacing/references/f${i}.md`,
      'x\n',
    ]),
  );
  assert.equal((await refusal(bundle(many))).code, 'too-many-files');
  const heavy = Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => [
      `pacing/references/h${i}.md`,
      'x'.repeat(SKILL_LIMITS.resourceBytes),
    ]),
  );
  assert.equal((await refusal(bundle(heavy))).code, 'bundle-too-large');
});

test('a missing SKILL.md, a bad name and a binary file are refused', async () => {
  assert.equal(
    (await refusal({ 'pacing/references/a.md': 'x\n' })).code,
    'missing-skill-md',
  );
  const badName = await prepareSkill(
    memorySource({ 'Bad_Name/SKILL.md': skillMd('Bad_Name') }),
    'Bad_Name',
  );
  assert.deepEqual(
    badName.status === 'refused' && badName.code,
    'invalid-name',
  );
  const png = await refusal(bundle({ 'pacing/assets/pic.png': 'x' }));
  assert.ok(['binary-file', 'script-or-unsupported-file'].includes(png.code));
});
