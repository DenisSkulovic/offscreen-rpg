import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StoryWorkflowClient } from '@offscreen/story-play/worker';
import { createStoryPlayWorkload } from '../dist/roles/story-play-workload.module.js';

function setup(create) {
  const created = [];
  const schedule = {
    create: (options) => {
      created.push(options);
      return create?.() ?? Promise.resolve();
    },
  };
  const workload = createStoryPlayWorkload({
    workflows: new StoryWorkflowClient({ schedule }, 'story-play'),
    services: {
      writePassage: { write: () => Promise.reject(new Error('not used')) },
      recovery: { recover: () => Promise.reject(new Error('not used')) },
      imageJobs: undefined,
    },
  });
  return { workload, created };
}

test('WRK-60: the attempt and recovery Activities and the Workflows file are registered', () => {
  const { workload } = setup();
  assert.equal(typeof workload.activities.attemptRun, 'function');
  // The attempt's own Activity publishes; its retry and recovery repeat it (SP-82).
  assert.equal(workload.activities.attemptPublish, undefined);
  assert.equal(typeof workload.activities.recoveryPass, 'function');
  assert.match(workload.workflowsPath, /story-play\.workflow\.js$/);
});

test('WRK-62: illustration Activities are registered only where illustrations are offered', () => {
  const without = setup().workload;
  assert.equal(without.activities.imageJobAuthorize, undefined);
  const workload = createStoryPlayWorkload({
    workflows: {},
    services: {
      writePassage: { write: () => Promise.reject(new Error('unused')) },
      recovery: { recover: () => Promise.reject(new Error('unused')) },
      imageJobs: { submission: {}, completion: {} },
    },
  });
  assert.equal(typeof workload.activities.imageJobAuthorize, 'function');
  assert.equal(typeof workload.activities.imageJobFinish, 'function');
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
