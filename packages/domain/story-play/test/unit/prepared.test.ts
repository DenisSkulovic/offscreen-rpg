import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  INVENTION_DOMAINS as CONTENT_DOMAINS,
  INVENTION_LEVELS as CONTENT_LEVELS,
  type PreparedNarrativeStart,
} from '@offscreen/content-packages';
import { INVENTION_DOMAINS, INVENTION_LEVELS } from '@offscreen/stories';
import {
  builtinManifestSchema,
  builtinReleaseDigest,
} from '@offscreen/storyteller';
import { verifyPreparedRelease } from '../../src/index.js';
import { PublicationRefusal } from '../../src/publication/prepare.js';
import {
  REPO_ROOT,
  TAMPERED_TEXT,
  altered,
  bell,
  bellText,
  delistedRelease,
} from '../fixtures/starter.js';

const corrupt = (error: unknown) =>
  error instanceof PublicationRefusal && error.code === 'corrupt';

test('content-packages and Stories state the same invention vocabulary', () => {
  assert.deepEqual([...CONTENT_DOMAINS], [...INVENTION_DOMAINS]);
  assert.deepEqual([...CONTENT_LEVELS], [...INVENTION_LEVELS]);
});

test('the experience recommends the exact novelist release', async () => {
  const { release, pin } = await bell();
  const found = release.resolveExperience(pin);
  assert.ok(found.status === 'ok');
  const manifest = builtinManifestSchema.parse(
    JSON.parse(
      readFileSync(
        join(REPO_ROOT, 'content/storyteller/profiles/novelist/profile.json'),
        'utf8',
      ),
    ),
  );
  assert.deepEqual(found.value.recommendedProfile, {
    key: 'novelist',
    sourceSequence: manifest.sourceSequence,
    digest: builtinReleaseDigest(manifest),
  });
});

test('the Bell release verifies to the exact reviewed bytes and three intentions', async () => {
  const { release, pin } = await bell();
  const verified = verifyPreparedRelease(release, pin);
  assert.ok(verified.status === 'verified');
  assert.equal(verified.start, bellText('START.md'));
  assert.deepEqual(
    [verified.release.key, verified.release.version, verified.release.digest],
    ['bell-beneath-the-tide', '1', pin.digest],
  );
  assert.deepEqual(verified.release.passage, {
    path: 'passages/0001.md',
    text: bellText('opening.md'),
  });
  assert.deepEqual(
    verified.release.documents,
    [
      ['documents/larkwater.md', 'Larkwater'],
      ['documents/the-bell-custom.md', 'The bell custom'],
      ['documents/caretaker.md', 'The pier caretaker'],
    ].map(([path, title]) => ({ path, title, text: bellText(path!) })),
  );
  assert.deepEqual(
    verified.release.offeredIntentions.map((i) => i.label),
    [
      'Attend to Iona at the pier',
      'Look for the ledger',
      "Stay with the town's morning",
    ],
  );
  // The result shares nothing with the held release.
  (verified.release.offeredIntentions as unknown as { label: string }[])[0]!.label =
    'changed';
  const again = verifyPreparedRelease(release, pin);
  assert.ok(again.status === 'verified');
  assert.equal(
    again.release.offeredIntentions[0]!.label,
    'Attend to Iona at the pier',
  );
});

test('wrong digest, other version, unknown key and delisted pins are stale', async () => {
  const { release, pin } = await bell();
  for (const stale of [
    { ...pin, digest: 'f'.repeat(64) },
    { ...pin, version: pin.version + 1 },
    { ...pin, key: 'another' },
  ])
    assert.deepEqual(verifyPreparedRelease(release, stale), {
      status: 'selection-stale',
    });
  assert.deepEqual(verifyPreparedRelease(await delistedRelease(), pin), {
    status: 'selection-stale',
  });
});

test('held content that differs from the pinned release throws', async () => {
  const { release, pin } = await bell();
  for (const [what, alter] of TAMPERED_TEXT)
    assert.throws(
      () => verifyPreparedRelease(altered(release, pin, alter), pin),
      corrupt,
      what,
    );
  // Metadata rewritten to match the new text still fails the canonical digest.
  const reHashed = (h: PreparedNarrativeStart) => {
    h.opening.passage = 'Another opening.';
    h.opening.bytes = Buffer.byteLength(h.opening.passage);
    h.opening.sha256 = createHash('sha256')
      .update(h.opening.passage)
      .digest('hex');
  };
  for (const alter of [
    reHashed,
    (h: PreparedNarrativeStart) => {
      h.opening.offeredIntentions[0]!.text = 'Leave town.';
    },
    (h: PreparedNarrativeStart) => {
      h.documents[0]!.title = 'Elsewhere';
    },
    (h: PreparedNarrativeStart) => {
      h.digest = 'f'.repeat(64);
    },
  ])
    assert.throws(
      () => verifyPreparedRelease(altered(release, pin, alter), pin),
      corrupt,
    );
});
