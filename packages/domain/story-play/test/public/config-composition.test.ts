// Specification: what the composition of the apps' settings decides: the host's change stream and end
// reports are used (SP-148, SP-224).
import assert from 'node:assert/strict';
import { it, onTestFinished, vi } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { composeStoryPlayConfig } from '../../src/story-play-config.module.js';
import { openAccounts } from '../fixtures/open-accounts.js';
import { quietLogger, routes } from '../fixtures/illustration-config.js';

it('SP-181 SP-224 the preview and end reports the host gives are used, and none is made up', () => {
  const host = {
    db: scriptedDatabase().db,
    closures: openAccounts,
    routes,
    deployment: 'development',
    cacheBuiltinStorytellers: true,
    logger: quietLogger,
    startAttempt: () => Promise.resolve(),
    notify: () => undefined,
  } as const;
  const preview = () => () => Promise.resolve();
  const attemptEnded = () => Promise.resolve();
  const recordAttempt = () => undefined;
  const given = composeStoryPlayConfig({
    ...host,
    preview,
    attemptEnded,
    recordAttempt,
  });
  assert.equal(given.preview, preview);
  assert.equal(given.attemptEnded, attemptEnded);
  assert.equal(given.recordAttempt, recordAttempt);
  const bare = composeStoryPlayConfig(host);
  assert.ok(
    !('preview' in bare) &&
      !('attemptEnded' in bare) &&
      !('recordAttempt' in bare),
  );
});

it('SP-110 deadlines are judged by the present time unless the host gives a clock', () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1_000 });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { clock } = composeStoryPlayConfig({
    db: scriptedDatabase().db,
    closures: openAccounts,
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
