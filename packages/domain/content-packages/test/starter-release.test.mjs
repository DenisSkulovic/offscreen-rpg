import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  StarterReleaseError,
  createContentPackageServices,
} from '../dist/index.js';
import { editFiles } from '@offscreen/config/edited-files';

const { starterReleases } = createContentPackageServices();
const readStarterRelease = (dir) => starterReleases.read(dir);

const maximumStarterBodyBytes = 256 * 1024;

const fixture = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'starter',
);
const bodyPath = 'templates/sample-template.md';

/** The fixture release with some of its files replaced for this test. */
const readEdited = (t, edits) => {
  editFiles(t, fixture, edits);
  return readStarterRelease(fixture);
};
/** The fixture inventory after `edit`, as the bytes of its file. */
function inventoryAfter(edit) {
  const inventory = JSON.parse(
    readFileSync(join(fixture, 'releases.json'), 'utf8'),
  );
  edit(inventory);
  return { 'releases.json': JSON.stringify(inventory) };
}

test('CPK-3 CPK-4 the fixture release reads and lists, and offers no pin resolution', async () => {
  const release = await readStarterRelease(fixture);
  assert.equal(Object.isFrozen(release), true);
  assert.equal(release.listTemplates().length, 1);
  assert.equal('text' in release.listTemplates()[0], false);
  assert.equal(release.getTemplate('sample-template').text.length > 0, true);
  assert.equal(release.getTemplate('missing'), undefined);
  assert.equal('resolveTemplate' in release, false);
});

test('CPK-2 CPK-14 one edited byte with an unchanged inventory is refused at read', async (t) => {
  await assert.rejects(
    readEdited(t, { [bodyPath]: 'The tide went out and did not return!\n' }),
    (error) => {
      assert.ok(error instanceof StarterReleaseError);
      assert.equal(error.code, 'release-mismatch');
      assert.match(
        error.message,
        /computed [0-9a-f]{64} but the inventory declares [0-9a-f]{64}/,
      );
      return true;
    },
  );
});

test('an item missing from the inventory is refused as unrecorded', async (t) => {
  const edits = inventoryAfter((inventory) => {
    inventory.entries = inventory.entries.filter(
      (entry) => entry.kind !== 'template',
    );
  });
  await assert.rejects(
    readEdited(t, edits),
    (error) => error.code === 'release-unrecorded',
  );
});

test('CPK-5 a delisted entry is hidden', async (t) => {
  const edits = inventoryAfter(({ entries }) => {
    for (const entry of entries) entry.listed = false;
  });
  const release = await readEdited(t, edits);
  assert.equal(release.listTemplates().length, 0);
  assert.equal(release.getTemplate('sample-template'), undefined);
});

test('a duplicate inventory entry is refused', async (t) => {
  const edits = inventoryAfter(({ entries }) => entries.push(entries[0]));
  await assert.rejects(readEdited(t, edits), /once in the inventory/);
});

for (const [name, edits, problem] of [
  [
    'an inventory that is not UTF-8',
    { 'releases.json': Buffer.from([0xff, 0xfe]) },
    /releases\.json is not/,
  ],
  [
    'an inventory that is not JSON',
    { 'releases.json': '{' },
    /releases\.json is not/,
  ],
  [
    'an oversized body',
    { [bodyPath]: Buffer.alloc(maximumStarterBodyBytes + 1, 0x61) },
    /exceeds byte limit/,
  ],
]) {
  test(`CPK-17 ${name} is refused`, async (t) => {
    await assert.rejects(readEdited(t, edits), problem);
  });
}

const nextVersion = (entry) => ({
  ...entry,
  version: 2,
  digest: 'f'.repeat(64),
});

test('a listed entry with no matching item is refused as incomplete', async (t) => {
  const edits = inventoryAfter(({ entries }) =>
    entries.push(nextVersion(entries[0])),
  );
  await assert.rejects(
    readEdited(t, edits),
    (error) => error.code === 'release-incomplete',
  );
});

test('a delisted entry with no matching item is accepted', async (t) => {
  const edits = inventoryAfter(({ entries }) =>
    entries.push({ ...nextVersion(entries[0]), listed: false }),
  );
  assert.equal((await readEdited(t, edits)).listTemplates().length, 1);
});

test('a delisted entry of the retired experience kind needs no files', async (t) => {
  const edits = inventoryAfter(({ entries }) =>
    entries.push({
      kind: 'experience',
      key: 'bell',
      version: 1,
      digest: 'a'.repeat(64),
      listed: false,
    }),
  );
  assert.equal((await readEdited(t, edits)).listTemplates().length, 1);
});

test('CPK-15 returned values are frozen and later reads are unchanged', async () => {
  const release = await readStarterRelease(fixture);
  const snapshot = () => JSON.stringify(release.listTemplates());
  const before = snapshot();
  const attempts = [
    () => (release.listTemplates()[0].title = 'x'),
    () => release.listTemplates().push({}),
    () => (release.getTemplate('sample-template').text = 'x'),
  ];
  for (const attempt of attempts) {
    assert.throws(attempt, TypeError);
  }
  assert.equal(snapshot(), before);
});
