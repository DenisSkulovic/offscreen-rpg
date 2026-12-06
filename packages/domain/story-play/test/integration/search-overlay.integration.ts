// WVW-07 T05 acceptance: `search_documents` over the working overlay on a native database. A new
// working file, an edited base document (found by working text only) and a removed base document.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { and, eq, inArray } from 'drizzle-orm';
import { provision, type StoryPlayFixture } from '../fixtures/postgres.js';
import { createReadFence } from '../../src/effects/read-fence.js';
import { workingFile } from '../../src/db/tables.js';
import { createOverlaySearch } from '../../src/writer/search-overlay.js';
import {
  identityOf,
  openWorking,
  type WorkingHarness,
} from '../fixtures/rows.js';

let fx: StoryPlayFixture;
before(async () => {
  fx = await provision();
});
after(async () => {
  await fx?.cleanup();
});

const searchOf = (h: WorkingHarness) =>
  createOverlaySearch({
    db: fx.runtime,
    edition: { collectionId: h.base.collectionId, edition: h.base.edition },
    storyId: h.storyId,
    setId: h.setId,
    readFence: createReadFence(identityOf(h)),
    maskedIds: async (tx) =>
      new Set(
        (
          await tx
            .select({ id: workingFile.documentId })
            .from(workingFile)
            .where(
              and(
                eq(workingFile.workingSetId, h.setId),
                inArray(workingFile.state, ['live', 'removed']),
              ),
            )
        ).map((r) => r.id),
      ),
  });

async function found(h: WorkingHarness, query: string): Promise<string[]> {
  const result = await searchOf(h)(
    { query, mode: 'content', limit: 20 },
    new AbortController().signal,
  );
  assert.equal(result.kind, 'ok');
  if (result.kind !== 'ok') return [];
  assert.equal(result.incomplete, undefined, `incomplete for "${query}"`);
  return result.items.map((i) => i.path);
}

test('a new working file, an edited base document and a removed base document in one overlay', async () => {
  const h = await openWorking(fx, {
    base: {
      'a.md': 'alpha apple orchard',
      'b.md': 'bravo basalt quarry',
      'c.md': 'charlie cinder harbor',
    },
  });
  // Before any change the base answers (discriminating control for the overlay assertions).
  assert.deepEqual(await found(h, 'apple'), ['a.md']);
  assert.deepEqual(await found(h, 'basalt'), ['b.md']);

  await h.mount().fs.writeFile('new.md', 'quasar nebula drift');
  await h.mount().fs.readFile('a.md');
  await h.mount().fs.writeFile('a.md', 'alpha zephyr meadow');
  await h.mount().fs.deleteFile('b.md');

  assert.deepEqual(
    await found(h, 'quasar'),
    ['new.md'],
    'new working file is found',
  );
  assert.deepEqual(
    await found(h, 'zephyr'),
    ['a.md'],
    'edit is found by its working text',
  );
  assert.deepEqual(
    await found(h, 'apple'),
    [],
    'edit is not found by its base text',
  );
  assert.deepEqual(
    await found(h, 'basalt'),
    [],
    'removed base document is not returned',
  );
  assert.deepEqual(
    await found(h, 'cinder'),
    ['c.md'],
    'untouched base document still found',
  );
  assert.deepEqual((await found(h, 'alpha OR charlie OR quasar')).sort(), [
    'a.md',
    'c.md',
    'new.md',
  ]);
});
