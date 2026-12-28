// Specification: what the composition of the apps' settings decides: provider prices are capped on
// live routes only (SP-206), and the host's change stream and end reports are used (SP-148, SP-224).
import assert from 'node:assert/strict';
import { it, onTestFinished, vi } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { composeStoryPlayConfig } from '../../src/story-play-config.module.js';
import {
  configOver,
  quietLogger,
  routes,
} from '../fixtures/illustration-config.js';

it('SP-181 SP-224 the preview and end reports the host gives are used, and none is made up', () => {
  const host = {
    db: scriptedDatabase().db,
    routes,
    deployment: 'development',
    cacheBuiltinStorytellers: true,
    logger: quietLogger,
    startAttempt: () => Promise.resolve(),
    notify: () => undefined,
  } as const;
  const preview = () => () => Promise.resolve();
  const attemptEnded = () => Promise.resolve();
  const given = composeStoryPlayConfig({ ...host, preview, attemptEnded });
  assert.equal(given.preview, preview);
  assert.equal(given.attemptEnded, attemptEnded);
  const bare = composeStoryPlayConfig(host);
  assert.ok(!('preview' in bare) && !('attemptEnded' in bare));
});

it('SP-110 deadlines are judged by the present time unless the host gives a clock', () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1_000 });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { clock } = composeStoryPlayConfig({
    db: scriptedDatabase().db,
    routes,
    deployment: 'development',
    cacheBuiltinStorytellers: true,
    logger: quietLogger,
    startAttempt: () => Promise.resolve(),
    notify: () => undefined,
  });
  vi.setSystemTime(5_000);
  assert.equal(clock().getTime(), 5_000);
});

it('SP-310 the scripted image is complete half a second after its submission', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1_000 });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { illustrations } = configOver(scriptedDatabase().db).config;
  const read = async (now: number) => {
    vi.setSystemTime(now);
    const status = await illustrations?.generators.scripted?.status(
      'scripted-1000-256x256-00000000-0000-4000-8000-000000000000',
    );
    return status?.kind;
  };
  assert.deepEqual(
    [await read(1_249), await read(1_499), await read(1_500)],
    ['queued', 'running', 'completed'],
  );
});
