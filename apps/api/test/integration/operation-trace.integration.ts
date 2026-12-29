// Operation child spans over the real application with the real telemetry startup. Telemetry is
// process-global: each test file has a process of its own.
import assert from 'node:assert/strict';
// First: everything below is imported after telemetry started, as `start-api.ts` does.
import { ended } from '../fixtures/observation-telemetry.js';
import { test } from 'vitest';
import type { ReadableSpan } from '@offscreen/observability/startup';
import type { StoryPlay } from '@offscreen/story-play';
import { OPERATION_NAMES } from '../../src/observation/operation-trace.types.js';
import {
  isOperationSpan,
  isRequestSpan,
} from '../../src/observation/span-admission.rules.js';
import { COOKIE, ORIGIN, signedIn, withApp } from '../fixtures/api-app.js';
import { settle } from '../fixtures/in-memory.js';
import { stub } from '../fixtures/stub.js';

type Case = readonly [
  method: string,
  path: string,
  body: object | undefined,
  operations: readonly string[],
];

const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const ME: Case = ['GET', 'me', undefined, []];
const START: Case = [
  'POST',
  'stories',
  { clientKey: 'k1', mode: 'live', maximum: '1', prompt: 'Begin.' },
  ['story.start'],
];
const ILLUSTRATE: Case = [
  'POST',
  `stories/${ID}/passages/1/illustration`,
  { maximum: '1' },
  ['story.illustrate'],
];
const CHOOSE: Case = [
  'POST',
  `stories/${ID}/passages/1/choice`,
  { option: 0, maximum: '1' },
  ['story.choose'],
];
const RETRY: Case = [
  'POST',
  `stories/${ID}/attempts/${OTHER}/retry`,
  { maximum: '1' },
  ['story.retry'],
];
const SETUP: Case = [
  'POST',
  `stories/${ID}/steps/${OTHER}/setup`,
  { revision: 1, maximum: '1' },
  ['story.setup'],
];
const BEGIN: Case = [
  'POST',
  `stories/${ID}/setups/1/first-passage`,
  { revision: 1, maximum: '1' },
  ['story.begin'],
];

async function until(condition: () => boolean) {
  for (let i = 0; i < 200 && !condition(); i++) {
    await settle();
  }
  assert.ok(condition(), 'timed out');
}

/** A Story Play that does no work. */
const storyPlay = stub<StoryPlay>({
  commands: stub<StoryPlay['commands']>({
    start: () =>
      Promise.resolve({ storyId: ID, stepId: OTHER, replayed: false }),
    choose: () => Promise.resolve({ stepId: OTHER, replayed: false }),
    retry: () => Promise.resolve({ attemptId: OTHER, replayed: false }),
    requestSetup: () => Promise.resolve({ stepId: OTHER, replayed: false }),
    beginStory: () => Promise.resolve({ stepId: OTHER, replayed: false }),
  }),
  illustrations: stub<StoryPlay['illustrations']>({
    request: () => Promise.resolve({ illustrationId: OTHER, replayed: false }),
  }),
  reading: stub<StoryPlay['reading']>({
    readStart: () => Promise.resolve({ state: 'not_found' }),
  }),
});

type Call = (
  method: string,
  path: string,
  body: object | undefined,
) => Promise<number>;

const withStories = (run: (call: Call) => Promise<void>) =>
  withApp({ lookup: signedIn, story: { storyPlay } }, ({ fetch, url, owner }) =>
    run(async (method, path, body) => {
      const response = await fetch(`${url}/api/${path}`, {
        method,
        headers: {
          cookie: COOKIE,
          origin: ORIGIN,
          'x-offscreen-owner': owner,
          ...(body && { 'content-type': 'application/json' }),
        },
        body: body ? JSON.stringify(body) : null,
      });
      await response.arrayBuffer();
      return response.status;
    }),
  );

const id = (span: ReadableSpan) => span.spanContext().spanId;

/** The spans of one request: its own, and its children in the order they ended. */
async function traceOf(act: () => Promise<number>) {
  const from = ended.length;
  const status = await act();
  const mine = () => ended.slice(from);
  await until(() => mine().some(isRequestSpan));
  const request = mine().find(isRequestSpan);
  assert.ok(request);
  const children = mine().filter((span) => span !== request);
  for (const child of children) {
    assert.equal(isOperationSpan(child), true, child.name);
    assert.equal(
      child.spanContext().traceId,
      request.spanContext().traceId,
      child.name,
    );
    assert.equal(child.parentSpanContext?.spanId, id(request), child.name);
  }
  return {
    status,
    request,
    children,
    names: children.map((span) => span.name),
    outcomes: children.map(
      (span) =>
        [
          span.name,
          span.attributes['offscreen.operation.outcome'],
          span.status.code,
        ] as const,
    ),
  };
}

test('API-91 every instrumented route has its session check and its operation as children', async () => {
  const seen = new Set<string>();
  await withStories(async (call) => {
    for (const [method, path, body, operations] of [
      ME,
      START,
      CHOOSE,
      RETRY,
      SETUP,
      BEGIN,
      ILLUSTRATE,
    ]) {
      const result = await traceOf(() => call(method, path, body));
      assert.ok(
        result.status < 300,
        `${method} ${path} ${String(result.status)}`,
      );
      assert.deepEqual(result.names, ['auth.verify_session', ...operations]);
      for (const [name, outcome, code] of result.outcomes) {
        assert.deepEqual([outcome, code], ['returned', 0], name);
        seen.add(name);
      }
    }
  });
  assert.deepEqual([...seen].sort(), [...OPERATION_NAMES].sort());
});
