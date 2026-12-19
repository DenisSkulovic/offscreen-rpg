// Specification: the public surface and the refusal set (SP-39, SP-150).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'node:test';
import { z } from 'zod';
import { loadStoryPlay, STORY_PLAY_REFUSAL_CODES } from '../target.js';

// build/spec/test/spec/unit -> package root.
const PACKAGE = resolve(__dirname, '../../../../..');

it('SP-39 exports exactly the closed refusal set', async () => {
  const { STORY_PLAY_REFUSALS } = await loadStoryPlay();
  assert.deepEqual(
    [...STORY_PLAY_REFUSALS].sort(),
    [...STORY_PLAY_REFUSAL_CODES].sort(),
  );
});

it('SP-150 the export map names exactly the target entries', () => {
  const manifest = z
    .object({ exports: z.record(z.string(), z.unknown()) })
    .parse(JSON.parse(readFileSync(resolve(PACKAGE, 'package.json'), 'utf8')));
  const entries = Object.keys(manifest.exports)
    .filter((k) => k !== './package.json')
    .sort();
  assert.deepEqual(entries, [
    '.',
    './db',
    './inspection',
    './schemas',
    './worker',
    './workflows',
  ]);
});

it('SP-150 the root entry exports the commands, their errors and the configuration composer', async () => {
  const root = await loadStoryPlay();
  // Importing a CommonJS build adds these names to the namespace; they are not exports.
  const interop = new Set(['__esModule', 'default', 'module.exports']);
  assert.deepEqual(
    Object.keys(root)
      .filter((k) => !interop.has(k))
      .sort(),
    [
      'STORY_PLAY_REFUSALS',
      'StoryPlayOutcomeUnknown',
      'StoryPlayUnavailable',
      'SubscriptionLimitReached',
      'composeStoryPlayConfig',
      'createStoryPlay',
    ],
  );
});
