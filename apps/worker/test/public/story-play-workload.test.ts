// What the Story Play workload module registers (WRK-60, WRK-62).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  createStoryWorkflowClient,
  type StoryWorkflowClient,
} from '@offscreen/story-play/worker';
import { createStoryPlayWorkload } from '../../src/roles/story-play-workload.module.js';
import { stub } from '../fixtures/stub.js';

type Deps = Parameters<typeof createStoryPlayWorkload>[0];

const unused = () => Promise.reject(new Error('not used'));
const services = (imageJobs?: Deps['services']['imageJobs']) =>
  stub<Deps['services']>({
    writePassage: stub<Deps['services']['writePassage']>({
      prepare: unused,
      finish: unused,
    }),
    modelStep: stub<Deps['services']['modelStep']>({ generate: unused }),
    toolCalls: stub<Deps['services']['toolCalls']>({ answerCall: unused }),
    recovery: stub<Deps['services']['recovery']>({ recover: unused }),
    imageJobs,
  });

function setup(create?: () => Promise<void>) {
  const created: unknown[] = [];
  const client = stub<ConstructorParameters<typeof StoryWorkflowClient>[0]>({
    schedule: stub<
      ConstructorParameters<typeof StoryWorkflowClient>[0]['schedule']
    >({
      create: (options) => {
        created.push(options);
        return (create?.() ?? Promise.resolve()).then(() => stub({}));
      },
    }),
  });
  const workload = createStoryPlayWorkload({
    workflows: createStoryWorkflowClient(client, 'story-play'),
    services: services(),
  });
  return { workload, created };
}

test('WRK-60: the attempt and recovery Activities and the Workflows file are registered', () => {
  const { workload } = setup();
  for (const step of [
    'attemptPrepare',
    'attemptModelStep',
    'attemptToolCall',
    'attemptFinish',
  ] as const) {
    assert.equal(typeof workload.activities[step], 'function');
  }
  assert.equal(typeof workload.activities.recoveryPass, 'function');
  assert.match(workload.workflowsPath, /story-play\.workflow\.js$/);
});

test('WRK-62: illustration Activities are registered only where illustrations are offered', () => {
  const without = setup().workload;
  assert.equal(without.activities.imageJobAuthorize, undefined);
  const workload = createStoryPlayWorkload({
    workflows: stub<Deps['workflows']>({}),
    services: services(
      stub<NonNullable<Deps['services']['imageJobs']>>({
        submission: stub({}),
        completion: stub({}),
      }),
    ),
  });
  assert.equal(typeof workload.activities.imageJobAuthorize, 'function');
  assert.equal(typeof workload.activities.imageJobFinish, 'function');
});

test('WRK-60: start ensures the recovery schedule on the task queue', async () => {
  const { workload, created } = setup();
  await workload.start();
  assert.equal(created.length, 1);
  assert.match(
    JSON.stringify(created[0]),
    /"workflowType":"storyRecoveryWorkflow"/,
  );
  assert.match(JSON.stringify(created[0]), /"taskQueue":"story-play"/);
});

test('WRK-60: a schedule that cannot be ensured fails start', async () => {
  const { workload } = setup(() => Promise.reject(new Error('down')));
  await assert.rejects(workload.start(), /down/);
});
