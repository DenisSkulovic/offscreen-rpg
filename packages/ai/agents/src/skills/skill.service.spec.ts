import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import { InMemoryBlobStore } from '@mastra/core/storage';
import { CompositeVersionedSkillSource } from '@mastra/core/workspace';
import { scriptedDatabase, storedRow, storedRows } from '@offscreen/db/testing';
import {
  memorySource,
  skillMd,
} from '../../test/fixtures/skills/memory-source.js';
import { skillBlob, skillVersion } from '../db/tables/index.js';
import { SkillRepository } from './skill.repository.js';
import { SkillService } from './skill.service.js';

const service = new SkillService(new SkillRepository());
const bundle = (extra: Record<string, string> = {}, name = 'pacing') => ({
  [`${name}/SKILL.md`]: skillMd(name),
  [`${name}/references/beats.md`]: '# Beats\nOne beat per scene.\n',
  ...extra,
});

async function prepared(files: Record<string, string>) {
  const result = await service.prepare(memorySource(files), 'pacing');
  assert.equal(result.status, 'prepared');
  return result.skill;
}

async function refusal(files: Record<string, string>, name = 'pacing') {
  const result = await service.prepare(memorySource(files), name);
  assert.equal(result.status, 'refused');
  return result;
}

const storedBlobs = (
  skill: Awaited<ReturnType<typeof prepared>>,
  alter: (content: string) => string = (content) => content,
) => ({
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
});

test('AGT-190 same input gives the same digest and tree, independent of read order and time', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 0 });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const a = await prepared(bundle());
  vi.setSystemTime(5000);
  const reversed = Object.fromEntries(Object.entries(bundle()).reverse());
  const b = await prepared(reversed);
  assert.equal(a.name, 'pacing');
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

// The identity of what is already stored: the digest holds the file types that Mastra detects.
test('AGT-190 a skill of several files keeps the digest it has always had', async () => {
  const skill = await prepared(
    bundle({
      'pacing/assets/notes.txt': 'Plain notes: é 😀\n',
      'pacing/assets/data/beats.json': '{"beats": 1}\n',
    }),
  );
  assert.equal(
    skill.digest,
    '06f6e0a8d04e3a116ba3432786cf488778b17ba8f7a53ed3604214aa291a3a66',
  );
});

test('AGT-190 the pinned tree reads back exact bytes through a blob store, and nothing else', async () => {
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

test('AGT-190 AGT-192 AGT-191 a new skill version takes the next number of its name, and none is recorded over altered stored bytes', async () => {
  const skill = await prepared(bundle());
  const persist = (alter: (content: string) => string, recorded: boolean) => {
    const script = scriptedDatabase([
      { statement: 'pg_advisory_xact_lock' },
      { statement: 'from "skill_version"', values: [skill.digest] },
      { statement: 'insert into "skill_blob"' },
      storedBlobs(skill, alter),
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
    ]);
    return { script, result: service.persist(script.db, skill) };
  };
  const kept = persist((content) => content, true);
  const result = await kept.result;
  assert.ok(result.status === 'published' && result.created);
  assert.equal(result.version, 3);
  assert.equal(result.name, 'pacing');
  assert.equal(result.digest, skill.digest);
  assert.match(result.skillVersionId, /^[0-9a-f-]{36}$/);
  // The lock comes before the number is read.
  assert.match(kept.script.queries()[0]?.text ?? '', /pg_advisory_xact_lock/);
  // The same length, so only the bytes themselves tell.
  const refused = persist((content) => content.replace(/e/g, 'a'), false);
  assert.deepEqual(await refused.result, {
    status: 'refused',
    code: 'integrity-mismatch',
  });
  // The blobs inserted before the refusal go with the transaction.
  assert.equal(refused.script.statements.at(-1)?.text, 'rollback');
});

test('AGT-190 an identical version is returned as it is, with nothing written', async () => {
  const skill = await prepared(bundle());
  const { db } = scriptedDatabase([
    {
      statement: 'pg_advisory_xact_lock',
      values: ['skill_version:pacing'],
    },
    {
      statement: 'from "skill_version"',
      values: [skill.digest],
      answer: [
        {
          id: 'v',
          name: 'pacing',
          version: 2,
          digest: skill.digest,
          tree: skill.tree,
          createdAt: '2026-12-09 10:00:00+00',
        },
      ],
    },
    storedBlobs(skill),
  ]);
  assert.deepEqual(await service.persist(db, skill), {
    status: 'published',
    skillVersionId: 'v',
    name: 'pacing',
    version: 2,
    digest: skill.digest,
    created: false,
  });
});

test('AGT-191 reusing a stored version refuses a tree its digest does not name, before any blob is read', async () => {
  const skill = await prepared(bundle());
  const existing = {
    id: 'v',
    name: skill.name,
    version: 1,
    digest: skill.digest,
    tree: {
      entries: {
        'SKILL.md': {
          blobHash: 'f'.repeat(64),
          size: 1,
          encoding: 'utf-8',
        },
      },
    },
    createdAt: '2026-12-09 10:00:00+00',
  };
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
  assert.deepEqual(await service.persist(db, skill), {
    status: 'refused',
    code: 'integrity-mismatch',
  });
});

test('AGT-191 a prepared skill that is not intact is refused before any query', async () => {
  const skill = await prepared(bundle());
  const { db, statements } = scriptedDatabase();
  assert.deepEqual(
    await service.persist(db, { ...skill, digest: '0'.repeat(64) }),
    { status: 'refused', code: 'integrity-mismatch' },
  );
  assert.deepEqual(statements, []);
});

test('AGT-190 a database failure is thrown, not turned into a refusal', async () => {
  const skill = await prepared(bundle());
  const lost = new Error('connection lost');
  const { db } = scriptedDatabase([
    { statement: 'pg_advisory_xact_lock', answer: lost },
  ]);
  await assert.rejects(
    service.persist(db, skill),
    (error) => error instanceof Error && error.cause === lost,
  );
});

test('AGT-190 AGT-191 publishing prepares and then persists, and stores nothing of a refused skill', async () => {
  const skill = await prepared(bundle());
  const { db } = scriptedDatabase([
    { statement: 'pg_advisory_xact_lock' },
    { statement: 'from "skill_version"', values: [skill.digest] },
    { statement: 'insert into "skill_blob"' },
    storedBlobs(skill),
    { statement: 'from "skill_version"', values: ['pacing'] },
    { statement: 'insert into "skill_version"', values: ['pacing', 1] },
  ]);
  const result = await service.publish(db, memorySource(bundle()), 'pacing');
  assert.equal(result.status, 'published');
  const none = scriptedDatabase();
  assert.deepEqual(await service.publish(none.db, memorySource({}), 'pacing'), {
    status: 'refused',
    code: 'missing-skill-md',
  });
  assert.deepEqual(none.statements, []);
});

test('AGT-191 a script file is refused', async () => {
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
  const png = await refusal(bundle({ 'pacing/assets/pic.png': 'x' }));
  assert.ok(['binary-file', 'script-or-unsupported-file'].includes(png.code));
});

test('AGT-197 an oversize file, an oversize bundle and too many files are refused', async () => {
  const big = 'x'.repeat(32 * 1024 + 1);
  assert.equal(
    (await refusal(bundle({ 'pacing/references/big.md': big }))).code,
    'file-too-large',
  );
  const many = Object.fromEntries(
    Array.from({ length: 32 }, (_, i) => [
      `pacing/references/f${String(i)}.md`,
      'x\n',
    ]),
  );
  assert.equal((await refusal(bundle(many))).code, 'too-many-files');
  const heavy = Object.fromEntries(
    Array.from({ length: 9 }, (_, i) => [
      `pacing/references/h${String(i)}.md`,
      'x'.repeat(32 * 1024),
    ]),
  );
  assert.equal((await refusal(bundle(heavy))).code, 'bundle-too-large');
});

test('AGT-191 a missing SKILL.md and a bad name are refused', async () => {
  assert.equal(
    (await refusal({ 'pacing/references/a.md': 'x\n' })).code,
    'missing-skill-md',
  );
  assert.equal(
    (await refusal({ 'Bad_Name/SKILL.md': skillMd('Bad_Name') }, 'Bad_Name'))
      .code,
    'invalid-name',
  );
});

test('AGT-191 a skill whose files cannot be read is refused as unreadable, not as missing', async () => {
  const source = {
    ...memorySource(bundle()),
    readFile: () => Promise.reject(new Error('EACCES')),
  };
  assert.deepEqual(await service.prepare(source, 'pacing'), {
    status: 'refused',
    code: 'unreadable-skill',
  });
});

test('AGT-191 a path the profile refuses is named in the refusal', async () => {
  for (const path of [
    `references/${'a'.repeat(250)}.md`,
    'references/a/b/c/d.md',
    'references/has space.md',
    'references/Upper.md',
    'references/con.md',
    'references/trailing.',
  ]) {
    const result = await refusal(bundle({ [`pacing/${path}`]: 'x\n' }));
    assert.equal(result.code, 'invalid-path');
    assert.equal(result.path, path);
  }
});

test('AGT-191 AGT-197 SKILL.md over 64 KiB and a blank or over-long description are refused', async () => {
  const big = await refusal({
    'pacing/SKILL.md': skillMd('pacing', 'x'.repeat(64 * 1024)),
  });
  assert.equal(big.code, 'file-too-large');
  for (const description of ['   ', 'd'.repeat(1025)]) {
    const result = await refusal({
      'pacing/SKILL.md': `---\nname: pacing\ndescription: "${description}"\n---\nBody\n`,
    });
    assert.equal(result.code, 'invalid-description');
  }
});

const version = (name: string, ident: string) =>
  storedRow(skillVersion, {
    id: ident,
    name,
    tree: { entries: {} },
    created_at: '2026-12-09 10:00:00+00',
  });

test('AGT-193 opening refuses a missing version and two versions of one skill name', async () => {
  const open = (names: readonly string[], ids: readonly string[]) =>
    service.openSkills(
      scriptedDatabase([
        {
          statement: 'from "skill_version"',
          answer: storedRows(names.map((name, i) => version(name, String(i)))),
        },
      ]).db,
      ids,
    );
  await assert.rejects(open([], ['a']), /skill version missing/);
  await assert.rejects(
    open(['craft', 'craft'], ['a', 'b']),
    /share one skill name/,
  );
});

test('AGT-193 opening holds exactly the versions asked for, by name, each asked once', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "skill_version"',
      values: ['b', 'a'],
      answer: ({ text, values }) => {
        assert.equal(values.length, 2);
        return storedRows([version('voice', 'b'), version('beats', 'a')])({
          text,
          values,
        });
      },
    },
  ]);
  const source = await service.openSkills(db, ['b', 'a', 'b']);
  assert.deepEqual(
    (await source.readdir('/')).map((entry) => entry.name),
    ['beats', 'voice'],
  );
});

test('AGT-194 the names of the stored versions among those asked about, one for each', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "skill_version"',
      values: ['a', 'b', 'gone'],
      answer: [{ name: 'pacing' }, { name: 'pacing' }],
    },
  ]);
  await db.transaction(async (tx) => {
    assert.deepEqual(await service.listNames(tx, ['a', 'b', 'gone']), [
      'pacing',
      'pacing',
    ]);
  });
});

test('AGT-194 no version asks the database nothing', async () => {
  const { db, queries } = scriptedDatabase();
  await db.transaction(async (tx) => {
    assert.deepEqual(await service.listNames(tx, []), []);
  });
  assert.deepEqual(queries(), []);
});

// (not built)
test.todo('AGT-195 a stored version gives its name, description and files');

// (not built)
test.todo('AGT-196 what has to go is erased from every version that holds it');

// (not built)
test.todo(
  'AGT-198 a stored file that does not match its digest is not passed on',
);
