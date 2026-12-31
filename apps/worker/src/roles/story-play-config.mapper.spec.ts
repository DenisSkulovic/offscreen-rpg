import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { Db } from '@offscreen/db';
import type { ObjectStorage } from '@offscreen/object-storage';
import { recordingLogger } from '../../test/fixtures/logger.js';
import { settings } from '../../test/fixtures/settings.js';
import { stub } from '../../test/fixtures/stub.js';
import { toStoryPlayConfig } from './story-play-config.mapper.js';

type Given = Parameters<typeof toStoryPlayConfig>[0];

/** The configuration over connections that record what reaches them. */
function configured(over: Partial<Given> = {}) {
  const calls: unknown[][] = [];
  const db = stub<Db>({});
  const storage = stub<ObjectStorage>({});
  const closures = { isClosed: () => Promise.resolve(false) };
  const { logger, records } = recordingLogger();
  const config = toStoryPlayConfig({
    db,
    closures,
    storage,
    settings: settings(),
    workflows: {
      startAttempt: (id, actorId) => {
        calls.push(['startAttempt', id, actorId]);
        return Promise.resolve();
      },
      lookupExecution: (attempt) => {
        calls.push(['lookupExecution', attempt]);
        return Promise.resolve('running');
      },
      startIllustration: (job) => {
        calls.push(['startIllustration', job]);
        return Promise.resolve();
      },
    },
    notices: {
      previews: undefined,
      publishHint: (storyId) => {
        calls.push(['hint', storyId]);
        return Promise.resolve();
      },
    },
    suppliers: [],
    logger,
    ...over,
  });
  return { config, calls, db, closures, storage, logger, records };
}

test('SP-180: Story Play is given the hint and the starts of the role', async () => {
  const { config, calls, db } = configured();
  assert.equal(config.db, db);
  assert.deepEqual(config.routes, settings().writerRoutes);
  const job = { illustrationId: 'i-1', jobId: 'j-1' };
  const attempt = { attemptId: 'a-1', executionRef: null };
  await config.notify('story-1');
  await config.startAttempt('a-1', 'actor');
  assert.equal(await config.lookupExecution?.(attempt), 'running');
  await config.illustrations?.startIllustration(job);
  assert.deepEqual(calls, [
    ['hint', 'story-1'],
    ['startAttempt', 'a-1', 'actor'],
    ['lookupExecution', attempt],
    ['startIllustration', job],
  ]);
});

test('WRK-53: only the development-poc deployment is a development one for Story Play', () => {
  const of = (deployment: Given['settings']['OFFSCREEN_DEPLOYMENT']) =>
    configured({
      settings: { ...settings(), OFFSCREEN_DEPLOYMENT: deployment },
    }).config.deployment;
  assert.equal(of('development-poc'), 'development');
  for (const deployment of [undefined, 'staging', 'production'] as const) {
    assert.equal(of(deployment), 'release');
  }
});

test('WRK-66: Story Play keeps built-in storytellers in memory as the setting says', () => {
  const of = (cache: 'on' | 'off') =>
    configured({
      settings: { ...settings(), STORYTELLER_REVISION_CACHE: cache },
    }).config.cacheBuiltinStorytellers;
  assert.equal(of('on'), true);
  assert.equal(of('off'), false);
});

test('WRK-52: previews are offered only on their own connection', async () => {
  assert.equal(configured().config.preview, undefined);
  const sent: string[] = [];
  const { config } = configured({
    notices: {
      previews: {
        publish: (channel: string, message: string) => {
          sent.push(`${channel} ${message}`);
          return Promise.resolve();
        },
      },
      publishHint: () => Promise.resolve(),
    },
  });
  await config.preview?.('a-1', 2)('text');
  assert.deepEqual(sent, [
    'preview:a-1 {"step":2,"from":1,"to":1,"text":"text"}',
  ]);
});

test('SP-316: costs are corrected from the suppliers of the role, and images kept in its storage', () => {
  const suppliers: Given['suppliers'] = [];
  const { config, storage } = configured({ suppliers });
  assert.equal(config.suppliers, suppliers);
  assert.equal(config.illustrations?.storage, storage);
});

test('WRK-90: Story Play writes to the logger of the role', () => {
  const { config, logger } = configured();
  assert.equal(config.logger, logger);
});

test('WRK-110 Story Play is given the reader of closed accounts that the role opened', () => {
  const { config, closures } = configured();
  assert.equal(config.closures, closures);
});

test('WRK-64: each attempt-end report is one record with exactly its fields, warn unless published', async () => {
  const { config, records } = configured();
  const identity = {
    storyId: '6f1b3c1e-1111-4222-8333-444455556666',
    attemptId: '6f1b3c1e-7777-4222-8333-444455556666',
    stepKind: 'opening',
    mode: 'scripted',
  } as const;
  await config.attemptEnded?.({ ...identity, outcome: 'published' });
  await config.attemptEnded?.({
    ...identity,
    outcome: 'failed',
    reason: 'model_failure',
  });
  const written = records().map((record) =>
    Object.fromEntries(
      Object.entries(record).filter(
        ([name]) => name !== 'service' && name !== 'time',
      ),
    ),
  );
  const record = (level: string, fields: object) => ({
    level,
    msg: 'story attempt ended',
    ...identity,
    ...fields,
  });
  assert.deepEqual(written, [
    record('info', { outcome: 'published' }),
    record('warn', { outcome: 'failed', reason: 'model_failure' }),
  ]);
});
