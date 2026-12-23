// Specification: what the composition of the apps' settings decides: provider prices are capped on
// live routes only (SP-206), and the host's change stream and end reports are used (SP-148, SP-224).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { composeStoryPlayConfig } from '../../src/story-play-config.module.js';
import { routes } from '../fixtures/illustration-config.js';

it('SP-181 SP-224 the preview and end reports the host gives are used, and none is made up', () => {
  const host = {
    db: scriptedDatabase().db,
    routes,
    deployment: 'development',
    startAttempt: () => Promise.resolve(),
    notify: () => undefined,
  } as const;
  const preview = () => Promise.resolve();
  const attemptEnded = () => Promise.resolve();
  const given = composeStoryPlayConfig({ ...host, preview, attemptEnded });
  assert.equal(given.preview, preview);
  assert.equal(given.attemptEnded, attemptEnded);
  const bare = composeStoryPlayConfig(host);
  assert.ok(!('preview' in bare) && !('attemptEnded' in bare));
});

it('SP-110 deadlines are judged by the present time unless the host gives a clock', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000 });
  const { clock } = composeStoryPlayConfig({
    db: scriptedDatabase().db,
    routes,
    deployment: 'development',
    startAttempt: () => Promise.resolve(),
    notify: () => undefined,
  });
  t.mock.timers.setTime(5_000);
  assert.equal(clock().getTime(), 5_000);
});
