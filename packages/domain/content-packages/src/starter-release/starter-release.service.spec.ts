import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'vitest';
import {
  catalogueEntry,
  catalogueOf,
  inventoryEntry,
  inventoryOf,
  templateDigestOf,
} from '../../test/fixtures/starter-documents.js';
import { createContentPackageServices } from '../content-packages.module.js';
import { StarterReleaseError } from './starter-release.errors.js';
import { StarterReleaseService } from './starter-release.service.js';

const bodies = { one: 'Premise one\n', two: 'Premise two\n' };
const entryFor = (key: 'one' | 'two', fields: object = {}) =>
  inventoryEntry({
    key,
    digest: templateDigestOf(
      key,
      1,
      `Title ${key}`,
      `Summary ${key}`,
      bodies[key],
    ),
    ...fields,
  });
const recorded = [entryFor('one'), entryFor('two')];

/** The service over files held in memory; a read nobody planned fails. */
function releaseTree(replaced: Readonly<Record<string, string>> = {}) {
  const files: Record<string, string> = {
    'releases.json': JSON.stringify(inventoryOf(...recorded)),
    'templates/templates.json': JSON.stringify(
      catalogueOf(catalogueEntry('one'), catalogueEntry('two')),
    ),
    'templates/one.md': bodies.one,
    'templates/two.md': bodies.two,
    ...replaced,
  };
  const reads: [string, string, number][] = [];
  const service = new StarterReleaseService({
    readFile(root, path, maximumBytes) {
      reads.push([root, path, maximumBytes]);
      const content = files[path];
      return content === undefined
        ? Promise.reject(new Error(`unplanned read: ${path}`))
        : Promise.resolve(Buffer.from(content));
    },
  });
  // The current folder is the one path a unit case can name that surely exists.
  return { reads, read: () => service.read('.') };
}
const inventoried = (...entries: readonly object[]) => ({
  'releases.json': JSON.stringify(inventoryOf(...entries)),
});

test('CPK-2 CPK-29 one read takes the inventory, the catalogue and each body from the canonical root, each within its byte bound', async () => {
  const tree = releaseTree();
  await tree.read();
  const root = resolve('.');
  assert.deepEqual(tree.reads, [
    [root, 'releases.json', 65536],
    [root, 'templates/templates.json', 65536],
    [root, 'templates/one.md', 262144],
    [root, 'templates/two.md', 262144],
  ]);
});

test('CPK-3 CPK-4 a matching tree is a release of its listed templates', async () => {
  const release = await releaseTree().read();
  assert.deepEqual(
    release.listTemplates().map((each) => each.key),
    ['one', 'two'],
  );
  assert.equal(release.getTemplate('two')?.text, bodies.two);
});

test('CPK-3 CPK-4 a delisted entry is hidden from the listing and by key', async () => {
  const release = await releaseTree(
    inventoried(entryFor('one'), entryFor('two', { listed: false })),
  ).read();
  assert.deepEqual(
    release.listTemplates().map((each) => each.key),
    ['one'],
  );
  assert.equal(release.getTemplate('two'), undefined);
});

test('CPK-2 CPK-21 one edited byte with an unchanged inventory is refused at read', async () => {
  const tree = releaseTree({ 'templates/two.md': 'Premise two!\n' });
  await assert.rejects(tree.read(), (error) => {
    assert.ok(error instanceof StarterReleaseError);
    assert.equal(error.code, 'release-mismatch');
    assert.match(
      error.message,
      /computed [0-9a-f]{64} but the inventory declares [0-9a-f]{64}/,
    );
    return true;
  });
});

test('CPK-2 CPK-20 an item missing from the inventory refuses the whole tree as unrecorded', async () => {
  await assert.rejects(releaseTree(inventoried(entryFor('one'))).read(), {
    code: 'release-unrecorded',
  });
});

test('CPK-22 a listed entry with no matching item is refused as incomplete', async () => {
  const next = entryFor('one', { version: 2, digest: 'f'.repeat(64) });
  await assert.rejects(releaseTree(inventoried(...recorded, next)).read(), {
    code: 'release-incomplete',
  });
});

test('CPK-22 delisted entries with no files, also of the retired experience kind, are accepted', async () => {
  const release = await releaseTree(
    inventoried(
      ...recorded,
      entryFor('one', {
        version: 2,
        digest: 'f'.repeat(64),
        listed: false,
      }),
      inventoryEntry({ kind: 'experience', key: 'bell', listed: false }),
    ),
  ).read();
  assert.equal(release.listTemplates().length, 2);
});

test('CPK-24 a duplicate inventory entry is refused before any template is read', async () => {
  const tree = releaseTree(inventoried(...recorded, entryFor('one')));
  await assert.rejects(tree.read(), /once in the inventory/);
  assert.deepEqual(
    tree.reads.map(([, path]) => path),
    ['releases.json'],
  );
});

test('CPK-2 CPK-23 an inventory or catalogue that is not JSON is refused by its name', async () => {
  for (const path of ['releases.json', 'templates/templates.json']) {
    await assert.rejects(releaseTree({ [path]: '{' }).read(), {
      message: `${path} is not valid JSON`,
    });
  }
});

test('CPK-2 CPK-18 a refusal of the source boundary refuses the release', async () => {
  const tree = releaseTree({
    'templates/templates.json': JSON.stringify(
      catalogueOf(catalogueEntry('three')),
    ),
  });
  await assert.rejects(tree.read(), {
    message: 'unplanned read: templates/three.md',
  });
});

test('CPK-2 the shipped starter content is accepted as a release', async () => {
  // Tests run from the package folder. The API reads this tree once, when it starts.
  const { starterReleases } = createContentPackageServices();
  const release = await starterReleases.read(
    resolve('../../../content/starter'),
  );
  assert.ok(release.listTemplates().length > 0);
});

test.todo(
  'CPK-33 an error about the content of a descriptor names its file, and a duplicate its key',
);
