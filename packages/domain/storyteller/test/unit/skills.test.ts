import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { InMemoryBlobStore } from '@mastra/core/storage';
import { CompositeVersionedSkillSource } from '@mastra/core/workspace';
import { scriptedDatabase, storedRow, storedRows } from '@offscreen/db/testing';
import { canonicalDigest } from '../../src/canonical.rules.js';
import { skillBlob } from '../../src/db/tables/index.js';
import { SKILL_LIMITS } from '../../src/skills/skill-profile.rules.js';
import { PostgresBlobStore } from '../../src/skills/skill-blob-store.repository.js';
import { SkillBlobRepository } from '../../src/skills/skill-blob.repository.js';
import {
  hasTreeDigest,
  listBlobHashes,
  matchesTreeBlobs,
} from '../../src/skills/skill-tree.rules.js';
import {
  createSkillPreparationServices,
  createStorytellerPublishingServices,
} from '../../src/storyteller.module.js';
import { must } from '../fixtures/must.js';
import { memorySource, skillMd } from '../fixtures/skills/memory-source.js';

const bundle = (extra: Record<string, string> = {}, name = 'pacing') => ({
  [`${name}/SKILL.md`]: skillMd(name),
  [`${name}/references/beats.md`]: '# Beats\nOne beat per scene.\n',
  ...extra,
});

async function prepared(files: Record<string, string>, name = 'pacing') {
  const result =
    await createSkillPreparationServices().skillPreparation.prepare(
      memorySource(files),
      name,
    );
  assert.equal(result.status, 'prepared');
  return result.skill;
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

test('an intact tree matches its digest and blobs; a tampered blob or tree does not', async () => {
  const skill = await prepared(bundle());
  const blobs = new InMemoryBlobStore();
  await blobs.putMany(skill.blobs);
  const read = async (store: InMemoryBlobStore) =>
    matchesTreeBlobs(
      skill.tree,
      await store.getMany(listBlobHashes(skill.tree)),
    );
  assert.equal(hasTreeDigest(skill.tree, skill.digest), true);
  assert.equal(await read(blobs), true);
  const beats = must(skill.tree.entries['references/beats.md']);
  const wrongTree = {
    entries: {
      ...skill.tree.entries,
      'references/beats.md': {
        ...beats,
        size: beats.size + 1,
      },
    },
  };
  assert.equal(hasTreeDigest(wrongTree, skill.digest), false);
  assert.equal(
    matchesTreeBlobs(wrongTree, await blobs.getMany(listBlobHashes(wrongTree))),
    false,
  );
  const tampered = new InMemoryBlobStore();
  await tampered.putMany(
    skill.blobs.map((blob) =>
      blob.hash === must(skill.blobs[0]).hash
        ? { ...blob, content: 'tampered bytes\n' }
        : blob,
    ),
  );
  assert.equal(await read(tampered), false);
});

test('a new skill version takes the next number of its name, and none is recorded over altered stored bytes', async () => {
  const skill = await prepared(bundle());
  const persist = (alter: (content: string) => string, recorded: boolean) =>
    createStorytellerPublishingServices(
      scriptedDatabase([
        { statement: 'pg_advisory_xact_lock' },
        { statement: 'from "skill_version"', values: [skill.digest] },
        { statement: 'insert into "skill_blob"' },
        {
          statement: 'from "skill_blob"',
          answer: storedRows(
            skill.blobs.map((blob) =>
              storedRow(skillBlob, {
                hash: blob.hash,
                content: alter(blob.content),
                size: blob.size,
                mime_type: 'text/markdown',
                created_at: '2026-12-09 10:00:00+00',
              }),
            ),
          ),
        },
        ...(recorded
          ? [
              {
                statement: 'from "skill_version"',
                values: [skill.name],
                answer: [{ version: 2 }],
              },
              {
                statement: 'insert into "skill_version"',
                values: [skill.name, 3, skill.digest],
              },
            ]
          : []),
      ]).db,
    ).skillPublishing.persist(skill);
  const result = await persist((content) => content, true);
  assert.ok(result.status === 'published' && result.created);
  assert.equal(result.version, 3);
  // The same length, so only the bytes themselves tell.
  assert.deepEqual(
    await persist((content) => content.replace(/e/g, 'a'), false),
    { status: 'refused', code: 'integrity-mismatch' },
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
  // The stored tree is not the one its digest names, so it is refused before any blob is read.
  const { db } = scriptedDatabase([
    {
      statement: 'pg_advisory_xact_lock',
      values: [`skill_version:${skill.name}`],
    },
    {
      statement: 'from "skill_version"',
      values: [skill.digest],
      answer: [existing],
    },
  ]);
  const result =
    await createStorytellerPublishingServices(db).skillPublishing.persist(
      skill,
    );
  assert.deepEqual(result, { status: 'refused', code: 'integrity-mismatch' });
});

test('skill integrity: a wrong tree digest or bytes that are not the tree are refused before any query', async () => {
  const skill = await prepared(bundle());
  const refused = { status: 'refused', code: 'integrity-mismatch' };
  const extraBlob = (content: string) => ({
    hash: createHash('sha256').update(content, 'utf8').digest('hex'),
    content,
    size: Buffer.byteLength(content, 'utf8'),
    createdAt: new Date(),
  });
  // A declared size that is not the UTF-8 length, consistent everywhere else.
  const [path, entry] = must(Object.entries(skill.tree.entries)[0]);
  const resizedTree = {
    ...skill.tree,
    entries: {
      ...skill.tree.entries,
      [path]: { ...entry, size: entry.size + 1 },
    },
  };
  for (const bad of [
    { ...skill, digest: '0'.repeat(64) },
    { ...skill, blobs: [...skill.blobs, must(skill.blobs[0])] },
    { ...skill, blobs: [...skill.blobs, extraBlob('# Unreferenced\n')] },
    {
      ...skill,
      tree: resizedTree,
      digest: canonicalDigest(resizedTree),
      blobs: skill.blobs.map((blob) =>
        blob.hash === entry.blobHash ? { ...blob, size: entry.size + 1 } : blob,
      ),
    },
    { ...skill, blobs: skill.blobs.slice(1) },
    {
      ...skill,
      blobs: skill.blobs.map((blob, index) =>
        index === 0 ? { ...blob, content: `${blob.content}x` } : blob,
      ),
    },
  ]) {
    assert.deepEqual(
      await createStorytellerPublishingServices(
        scriptedDatabase().db,
      ).skillPublishing.persist(bad),
      refused,
    );
  }
});

test('PostgresBlobStore has no deletion path', async () => {
  const store = new PostgresBlobStore(
    scriptedDatabase().db,
    new SkillBlobRepository(),
  );
  await assert.rejects(store.delete(), /never deleted/);
  await assert.rejects(store.dangerouslyClearAll(), /never cleared/);
});

test('storing or reading no blob asks the database nothing', async () => {
  const store = new PostgresBlobStore(
    scriptedDatabase().db,
    new SkillBlobRepository(),
  );
  await store.putMany([]);
  assert.equal((await store.getMany([])).size, 0);
});

async function refusal(files: Record<string, string>) {
  const result =
    await createSkillPreparationServices().skillPreparation.prepare(
      memorySource(files),
      'pacing',
    );
  assert.equal(result.status, 'refused');
  return result;
}

test('STL-44 a script file is refused', async () => {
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
      `pacing/references/f${String(i)}.md`,
      'x\n',
    ]),
  );
  assert.equal((await refusal(bundle(many))).code, 'too-many-files');
  const heavy = Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => [
      `pacing/references/h${String(i)}.md`,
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
  const badName =
    await createSkillPreparationServices().skillPreparation.prepare(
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

test('a skill whose files cannot be read is refused as unreadable, not as missing', async () => {
  const source = {
    ...memorySource(bundle()),
    readFile: () => Promise.reject(new Error('EACCES')),
  };
  assert.deepEqual(
    await createSkillPreparationServices().skillPreparation.prepare(
      source,
      'pacing',
    ),
    {
      status: 'refused',
      code: 'unreadable-skill',
    },
  );
});

test('Bounds, skill version: paths of at most 256 characters and 4 segments, safe segments only', async () => {
  const refusedPath = async (path: string) => {
    const result = await refusal(bundle({ [`pacing/${path}`]: 'x\n' }));
    assert.equal(result.code, 'invalid-path');
  };
  await refusedPath(`references/${'a'.repeat(250)}.md`);
  await refusedPath('references/a/b/c/d.md');
  await refusedPath('references/has space.md');
  await refusedPath('references/Upper.md');
  await refusedPath('references/con.md');
  await refusedPath('references/trailing.');
});

test('Bounds, skill version: SKILL.md of at most 64 KiB, and a nonblank description of at most 1024 characters', async () => {
  const big = await refusal({
    'pacing/SKILL.md': skillMd('pacing', 'x'.repeat(SKILL_LIMITS.skillMdBytes)),
  });
  assert.equal(big.code, 'file-too-large');
  for (const description of ['   ', 'd'.repeat(1025)]) {
    const result =
      await createSkillPreparationServices().skillPreparation.prepare(
        memorySource({
          'pacing/SKILL.md': `---\nname: pacing\ndescription: "${description}"\n---\nBody\n`,
        }),
        'pacing',
      );
    assert.equal(
      result.status === 'refused' && result.code,
      'invalid-description',
    );
  }
});
