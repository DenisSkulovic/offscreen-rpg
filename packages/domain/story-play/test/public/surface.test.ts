// Specification: the public surface and the refusal set (SP-39, SP-150).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { z } from 'zod';
import { imageJobWorkflow } from '@offscreen/image-jobs/workflows';
import * as root from '../../src/index.js';
import * as worker from '../../src/worker/index.js';
import { storyIllustrationWorkflow } from '../../src/worker/story-play.workflow.js';
import { STORY_PLAY_REFUSAL_STATUS } from '../../src/schemas/index.js';
import { STORY_PLAY_REFUSAL_CODES } from '../fixtures/target.js';

// test/public -> package root.
const PACKAGE = resolve(import.meta.dirname, '../..');

it('SP-39 exports exactly the closed refusal set', () => {
  assert.deepEqual(
    Object.keys(STORY_PLAY_REFUSAL_STATUS).sort(),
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

it('SP-150 the root entry exports the commands, their errors, the configuration composer and the notice channel', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'StoryPlayOutcomeUnknown',
    'StoryPlayUnavailable',
    'SubscriptionLimitReached',
    'composeStoryPlayConfig',
    'createStoryPlay',
    'preparedSetupProblems',
    'toNoticeChannel',
  ]);
});

it('SP-338 the illustration Workflow is the image job Workflow of Image Jobs, and Story Play has no Activities of its own for it', () => {
  assert.equal(storyIllustrationWorkflow, imageJobWorkflow);
  assert.ok(!('createIllustrationActivities' in worker));
});

it('SP-447 the check of a prepared setup is offered on the main entry', () => {
  assert.equal(typeof Reflect.get(root, 'preparedSetupProblems'), 'function');
});
