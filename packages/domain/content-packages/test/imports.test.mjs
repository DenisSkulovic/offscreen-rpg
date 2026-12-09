import assert from 'node:assert/strict';
import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  prepareRulePackageDirectory,
  prepareStartPackageDirectory,
  prepareWorldPackage,
  prepareWorldPackageDirectory,
  maximumWorldImportFileBytes,
} from '../dist/index.js';

test('provider-free world preparation preserves authored pages and exposes section metadata', async () => {
  const worldId = randomUUID();
  const prepared = await prepareWorldPackage({
    worldId,
    operationId: randomUUID(),
    title: 'The Glass Sea',
    files: [
      {
        path: 'WORLD.md',
        content:
          '# The Glass Sea\n\nUse the glossary before reading local histories.',
      },
      {
        path: 'history/first-tide.txt',
        content: '# The First Tide\n\nThe mirrors learned to remember rain.',
      },
    ],
  });
  assert.equal(prepared.bundle.entries.length, 2);
  assert.equal(
    prepared.bundle.orientationDocumentId,
    prepared.bundle.entries.find((entry) => entry.path === 'WORLD.md')
      ?.documentId,
  );
  const history = prepared.bundle.entries.find(
    (entry) => entry.path === 'history/first-tide.md',
  );
  assert.ok(history);
  assert.deepEqual(history?.sections, [
    { heading: 'The First Tide', level: 1, line: 1 },
  ]);
  assert.match(history.body, /mirrors learned to remember rain/);
});

test('local world directory preparation is bounded and reports ignored files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-world-directory-'));
  const source = join(root, 'authored-world');
  await mkdir(join(source, 'places'), { recursive: true });
  await writeFile(
    join(source, 'WORLD.md'),
    '# Small World\n\nRead only what matters.',
  );
  await writeFile(
    join(source, 'places', 'tower.txt'),
    '# Tower\n\nIt has no doors.',
  );
  await writeFile(join(source, 'map.png'), 'not imported');
  const prepared = await prepareWorldPackageDirectory({
    sourceDirectory: source,
    worldId: randomUUID(),
    operationId: randomUUID(),
    title: 'Small World',
  });
  assert.deepEqual(prepared.ignoredPaths, ['map.png']);
  assert.deepEqual(
    prepared.bundle.entries.map((entry) => entry.path).sort(),
    ['places/tower.md', 'WORLD.md'].sort(),
  );
});

test('default rule source prepares focused Markdown pages without inference', async () => {
  const prepared = await prepareRulePackageDirectory(
    join(
      import.meta.dirname,
      '..',
      '..',
      '..',
      '..',
      'content',
      'rules',
      'srd-5.2.1-subset',
    ),
  );
  assert.equal(prepared.bundle.entries.length, 7);
  assert.deepEqual(prepared.bundle.engine, {
    adapterId: 'srd-5.2.1-subset',
    adapterVersion: 1,
  });
  const checks = prepared.bundle.entries.find(
    (entry) => entry.path === 'checks/ability-checks.md',
  );
  assert.ok(checks?.topics.includes('ability-check'));
  assert.ok(checks && checks.sourceBytes < 4096);
  assert.match(checks.body, /d20 \+ ability modifier/);
});

test('start package directory preparation preserves authored activation boundaries', async () => {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-start-import-'));
  const source = join(root, 'source');
  await mkdir(join(source, 'possibilities'), { recursive: true });
  await mkdir(join(source, 'obligations'), { recursive: true });
  await writeFile(
    join(source, 'START.md'),
    '# A shore without people\n\nOnly tides and cells.',
  );
  await writeFile(
    join(source, 'possibilities', 'bloom.md'),
    '# Possible bloom\n\nA red bloom may form if the water warms.',
  );
  await writeFile(
    join(source, 'obligations', 'tide.json'),
    JSON.stringify({
      version: 1,
      obligation: {
        id: randomUUID(),
        revision: 1,
        source: { id: 'tidal-start', revision: 1 },
        label: 'The tide rises',
        visibility: { kind: 'hidden' },
        consequence: {
          kind: 'condition.set.v1',
          condition: {
            id: 'high-tide',
            label: 'High tide',
            value: true,
          },
        },
        followUp: 'report',
        due: { kind: 'game-second', gameSecond: 12 },
      },
    }),
  );
  const startPackageId = randomUUID();
  await writeFile(
    join(source, 'start-package.json'),
    JSON.stringify({
      format: 'offscreen.start-package-source.v1',
      startPackageId,
      authorOperationId: randomUUID(),
      title: 'Tidal microbe',
      worlds: [],
      rules: {
        ruleSetId: randomUUID(),
        rootHash: 'a'.repeat(64),
        revision: 1,
        engine: { adapterId: 'offscreen-core', adapterVersion: 1 },
      },
      documents: [
        {
          path: 'START.md',
          kind: 'orientation',
          activation: 'initial-canon',
          authority: 'canon',
          visibility: 'player-known',
        },
        {
          path: 'possibilities/bloom.md',
          kind: 'private-possibility',
          activation: 'private-possibility',
          authority: 'noncanonical',
          visibility: 'storyteller-private',
        },
        {
          path: 'obligations/tide.json',
          kind: 'world-obligation',
          activation: 'executable-obligation',
          authority: 'canon',
          visibility: 'storyteller-private',
          schemaId: 'world-obligation.v1',
        },
      ],
    }),
  );
  const prepared = await prepareStartPackageDirectory(source);
  assert.equal(prepared.bundle.startPackageId, startPackageId);
  assert.deepEqual(
    prepared.bundle.entries.map((entry) => [entry.path, entry.activation]),
    [
      ['obligations/tide.json', 'executable-obligation'],
      ['possibilities/bloom.md', 'private-possibility'],
      ['START.md', 'initial-canon'],
    ],
  );
  const obligation = prepared.bundle.entries.find(
    (entry) => entry.path === 'obligations/tide.json',
  );
  assert.ok(obligation && 'data' in obligation);
  assert.equal(obligation.data.version, 1);
  assert.equal(obligation.data.obligation.due.gameSecond, 12);
  assert.equal(
    obligation.data.obligation.consequence.condition.id,
    'high-tide',
  );
});

test('world preparation rejects symlink, traversal, duplicate paths, missing orientation and oversize files', async () => {
  const worldId = randomUUID();
  const operationId = randomUUID();
  await assert.rejects(
    prepareWorldPackage({
      worldId,
      operationId,
      title: 'Missing orientation',
      files: [{ path: 'notes/only.txt', content: 'no world' }],
    }),
    /WORLD.md/,
  );
  await assert.rejects(
    prepareWorldPackage({
      worldId,
      operationId,
      title: 'Duplicate',
      files: [
        { path: 'WORLD.md', content: '# Same\n' },
        { path: 'notes/a.txt', content: '# Page\n' },
        { path: 'notes/a.md', content: '# Page again\n' },
      ],
    }),
    /unique after normalization/,
  );
  await assert.rejects(
    prepareWorldPackage({
      worldId,
      operationId,
      title: 'Traversal',
      files: [{ path: '../WORLD.md', content: '# Out\n' }],
    }),
    /cannot traverse/,
  );
  await assert.rejects(
    prepareWorldPackage({
      worldId,
      operationId,
      title: 'Oversize',
      files: [
        {
          path: 'WORLD.md',
          content: 'x'.repeat(maximumWorldImportFileBytes + 1),
        },
      ],
    }),
    /size limit/,
  );
  const root = await mkdtemp(join(tmpdir(), 'offscreen-world-negative-'));
  const source = join(root, 'linked');
  await mkdir(source, { recursive: true });
  await writeFile(join(source, 'WORLD.md'), '# Linked\n');
  await symlink(join(source, 'WORLD.md'), join(source, 'alias.md'));
  await assert.rejects(
    prepareWorldPackageDirectory({
      sourceDirectory: source,
      worldId,
      operationId,
      title: 'Linked',
    }),
    /symbolic link/,
  );
});

test('rule preparation rejects an invalid license', async () => {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-rule-license-'));
  const source = join(root, 'rules');
  await mkdir(source, { recursive: true });
  await writeFile(join(source, 'RULES.md'), '# Rules\n\nA check uses a die.');
  await writeFile(
    join(source, 'rule-package.json'),
    JSON.stringify({
      format: 'offscreen.rule-package-source.v1',
      ruleSetId: randomUUID(),
      authorOperationId: randomUUID(),
      title: 'Broken license',
      engine: { adapterId: 'offscreen-core', adapterVersion: 1 },
      license: {
        name: 'Test',
        source: 'not-a-url',
        attribution: 'none',
      },
      pages: [{ path: 'RULES.md', topics: ['orientation'] }],
    }),
  );
  await assert.rejects(prepareRulePackageDirectory(source), /url|invalid/i);
});
