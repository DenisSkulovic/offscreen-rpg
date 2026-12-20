import assert from 'node:assert/strict';
import { test } from 'node:test';
import { storyPlayWorkload } from '../dist/roles/story-play-workload.js';

function setup(create) {
  const created = [];
  const client = {
    schedule: {
      create: (options) => {
        created.push(options);
        return create?.() ?? Promise.resolve();
      },
    },
    workflow: {},
  };
  const workload = storyPlayWorkload({
    client,
    taskQueue: 'story-play',
    config: { db: {} },
    depsFor: () => {
      throw new Error('not used');
    },
  });
  return { workload, created };
}

test('WRK-60: the attempt and recovery Activities and the Workflows file are registered', () => {
  const { workload } = setup();
  assert.equal(typeof workload.activities.attemptRun, 'function');
  assert.equal(typeof workload.activities.attemptPublish, 'function');
  assert.equal(typeof workload.activities.recoveryPass, 'function');
  assert.match(workload.workflowsPath, /workflows\.js$/);
});

test('WRK-62: illustration Activities are registered only where illustrations are offered', () => {
  const without = setup().workload;
  assert.equal(without.activities.illustrationAuthorize, undefined);
  const config = {
    db: {},
    clock: () => new Date(),
    notify: () => undefined,
    illustrations: {
      generators: {},
      storage: {},
      startIllustration: async () => undefined,
    },
  };
  const workload = storyPlayWorkload({
    client: { schedule: {}, workflow: {} },
    taskQueue: 'q',
    config,
    depsFor: () => {
      throw new Error('unused');
    },
  });
  assert.equal(typeof workload.activities.illustrationAuthorize, 'function');
  assert.equal(typeof workload.activities.illustrationFinish, 'function');
});

test('WRK-60: start ensures the recovery schedule on the task queue', async () => {
  const { workload, created } = setup();
  await workload.start();
  assert.equal(created.length, 1);
  assert.equal(created[0].action.workflowType, 'storyRecoveryWorkflow');
  assert.equal(created[0].action.taskQueue, 'story-play');
});

test('WRK-60: a schedule that cannot be ensured fails start', async () => {
  const { workload } = setup(() => Promise.reject(new Error('down')));
  await assert.rejects(workload.start(), /down/);
});
