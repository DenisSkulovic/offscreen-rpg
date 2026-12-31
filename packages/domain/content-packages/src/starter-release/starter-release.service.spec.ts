import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'vitest';
import { z } from 'zod';
import {
  catalogueEntry,
  catalogueOf,
} from '../../test/fixtures/starter-documents.js';
import { createContentPackageServices } from '../content-packages.module.js';
import { StarterReleaseService } from './starter-release.service.js';
import type { SetupCheck } from './starter-release.types.js';

const bodies = { one: 'Premise one\n', two: 'Premise two\n' };
/** The service over files held in memory; a read nobody planned fails. */
function releaseTree(replaced: Readonly<Record<string, string>> = {}) {
  const files: Record<string, string> = {
    'templates/templates.json': JSON.stringify(
      catalogueOf(catalogueEntry('one'), catalogueEntry('two')),
    ),
    'templates/one.md': bodies.one,
    'templates/two.md': bodies.two,
    ...replaced,
  };
  const reads: [string, string, number][] = [];
  const client = {
    readFile(root: string, path: string, maximumBytes: number) {
      reads.push([root, path, maximumBytes]);
      const content = files[path];
      return content === undefined
        ? Promise.reject(new Error(`unplanned read: ${path}`))
        : Promise.resolve(Buffer.from(content));
    },
  };
  const checked = (check: SetupCheck) =>
    new StarterReleaseService(client, check);
  const service = checked(() => []);
  // The current folder is the one path a unit case can name that surely exists.
  return { checked, reads, read: () => service.read('.') };
}
test('CPK-2 CPK-29 one read takes the catalogue and each body from the canonical root, each within its byte bound', async () => {
  const tree = releaseTree();
  await tree.read();
  const root = resolve('.');
  assert.deepEqual(tree.reads, [
    [root, 'templates/templates.json', 65536],
    [root, 'templates/one.md', 262144],
    [root, 'templates/two.md', 262144],
  ]);
});

test('CPK-3 CPK-4 a release lists every template of the catalogue, and answers one by its key', async () => {
  const release = await releaseTree().read();
  assert.deepEqual(release.listTemplates(), [
    { key: 'one', title: 'Title one', summary: 'Summary one' },
    { key: 'two', title: 'Title two', summary: 'Summary two' },
  ]);
  assert.equal(release.getTemplate('two')?.text, bodies.two);
  assert.equal(release.getTemplate('three'), undefined);
});

test('CPK-2 CPK-23 a catalogue that is not JSON is refused by its name', async () => {
  const path = 'templates/templates.json';
  await assert.rejects(releaseTree({ [path]: '{' }).read(), {
    message: `${path} is not valid JSON`,
  });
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
  const { starterReleases } = createContentPackageServices(() => []);
  const release = await starterReleases.read(
    resolve('../../../content/starter'),
  );
  assert.ok(release.listTemplates().length > 0);
});

test('CPK-39 the shipped starter last-lighthouse holds a setup', async () => {
  const { starterReleases } = createContentPackageServices(() => []);
  const release = await starterReleases.read(
    resolve('../../../content/starter'),
  );
  const lighthouse = release.getTemplate('last-lighthouse');
  assert.ok(lighthouse?.setup?.documents.length);
});

test('CPK-33 an error about the content of the catalogue names its file, and a duplicate its key', async () => {
  const path = 'templates/templates.json';
  const catalogue = (...entries: object[]) =>
    releaseTree({ [path]: JSON.stringify(catalogueOf(...entries)) }).read();
  await assert.rejects(
    catalogue({ ...catalogueEntry('one'), titel: 'x' }),
    /^Error: templates\/templates\.json.*titel/s,
  );
  await assert.rejects(
    catalogue(catalogueEntry('one'), catalogueEntry('one')),
    /templates\/templates\.json.*stands twice: one/s,
  );
});

// #280: what a starter may hold beside its prompt.
const prepared = (paths: readonly string[]) => ({
  'templates/templates.json': JSON.stringify(
    catalogueOf(
      {
        ...catalogueEntry('one'),

        storyteller: 'novelist',
        setup: {
          documents: paths.map((path) => ({ path })),
          atHand: paths.slice(0, 1),
        },
      },
      catalogueEntry('two'),
    ),
  ),
  ...Object.fromEntries(paths.map((path) => [`templates/one/${path}`, 'Ada.'])),
});

test('CPK-34 a template is answered with the Storyteller it names and its setup', async () => {
  const release = await releaseTree(prepared(['keeper.md'])).read();
  const one = release.getTemplate('one');
  assert.equal(one?.storyteller, 'novelist');
  assert.deepEqual(one.setup, {
    documents: [{ path: 'keeper.md', text: 'Ada.' }],
    atHand: ['keeper.md'],
  });
});

test('CPK-36 a setup that the check reports refuses the release, naming the file', async () => {
  const { checked } = releaseTree(prepared(['keeper.md']));
  await assert.rejects(
    checked(() => ['too large for a first passage']).read('.'),
    /templates\.json.*too large for a first passage/s,
  );
});

test('CPK-38 a setup of 64 documents is read and one of 65 is refused', async () => {
  const paths = Array.from({ length: 65 }, (_, n) => `${String(n)}.md`);
  await releaseTree(prepared(paths.slice(0, 64))).read();
  await assert.rejects(releaseTree(prepared(paths)).read());
});

test('CPK-37 every Storyteller that a starter of the repository names is a built-in', async () => {
  const content = resolve('../../../content');
  const catalogue: unknown = JSON.parse(
    await readFile(
      resolve(content, 'starter/templates/templates.json'),
      'utf8',
    ),
  );
  const builtins = await readdir(resolve(content, 'storyteller/profiles'));
  const { templates } = z
    .object({
      templates: z.array(z.object({ storyteller: z.string().optional() })),
    })
    .parse(catalogue);
  for (const { storyteller } of templates) {
    assert.ok(storyteller === undefined || builtins.includes(storyteller));
  }
});

test('CPK-38 CPK-36 a setup over a limit, or with a damaged document, is refused by the name of its file', async () => {
  const many = Array.from({ length: 65 }, (_, n) => `${String(n)}.md`);
  await assert.rejects(
    releaseTree(prepared(many)).read(),
    /templates\.json.*starter one.*more than 64/s,
  );
  const big = ['a.md', 'b.md', 'c.md', 'd.md', 'e.md'];
  await assert.rejects(
    releaseTree({
      ...prepared(big),
      ...Object.fromEntries(
        big.map((path) => [`templates/one/${path}`, 'x'.repeat(220_000)]),
      ),
    }).read(),
    /templates\.json.*starter one.*1048576 bytes/s,
  );
  await assert.rejects(
    releaseTree({
      ...prepared(['keeper.md']),
      'templates/one/keeper.md': ' ',
    }).read(),
    /blank: one\/keeper\.md/,
  );
});

test('CPK-38 each document of a setup is read with the bound of 256 KiB', async () => {
  const tree = releaseTree(prepared(['keeper.md']));
  await tree.read();
  assert.deepEqual(
    tree.reads.find(([, path]) => path === 'templates/one/keeper.md'),
    [resolve('.'), 'templates/one/keeper.md', 262144],
  );
});

test('CPK-38 documents of 1 MiB together are read and one byte more is refused', async () => {
  const full = ['a.md', 'b.md', 'c.md', 'd.md'];
  const sized = (paths: readonly string[]) => ({
    ...prepared(paths),
    ...Object.fromEntries(
      paths.map((path) => [
        `templates/one/${path}`,
        'x'.repeat(full.includes(path) ? 262144 : 1),
      ]),
    ),
  });
  await releaseTree(sized(full)).read();
  await assert.rejects(
    releaseTree(sized([...full, 'e.md'])).read(),
    /starter one.*1048576 bytes/s,
  );
});

test('CPK-36 the check is given the prompt, the documents and those at hand', async () => {
  const given: unknown[] = [];
  const { checked } = releaseTree(prepared(['keeper.md']));
  await checked((setup) => {
    given.push(setup);
    return [];
  }).read('.');
  assert.deepEqual(given, [
    {
      prompt: bodies.one,
      documents: [{ path: 'keeper.md', text: 'Ada.' }],
      atHand: ['keeper.md'],
    },
  ]);
});
