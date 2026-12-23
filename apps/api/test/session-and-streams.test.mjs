import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SessionCheckService } from '../dist/src/modules/auth/session-check.service.js';
import { served } from '../dist/src/modules/story-play/refusal.mapper.js';
import { EventStream } from '../dist/src/modules/story-play/event-stream.state.js';
import { DevFrames } from '../dist/src/modules/dev-stories/dev-frames.state.js';

test('API-18 API-19 API-25 a session is looked up by cookie alone and rechecked against the opener', async () => {
  const seen = [];
  let now = { status: 'authenticated', user: { id: 'u', ownerTag: 't' } };
  const checks = new SessionCheckService(
    {
      resolveSession: async (headers) => {
        seen.push([...headers]);
        return now;
      },
    },
    { run: (operation) => operation() },
  );
  const request = {
    headers: { cookie: 'c=1', authorization: 'Bearer x' },
    user: { id: 'u', ownerTag: 't' },
  };
  const recheck = checks.recheck(request);
  const stands = checks.stillStands(request);
  assert.equal(await recheck(), 'current');
  assert.equal(await stands(), true);
  now = { status: 'authenticated', user: { id: 'u', ownerTag: 'other' } };
  assert.equal(await recheck(), 'changed');
  assert.equal(await stands(), false);
  now = { status: 'unavailable' };
  assert.equal(await recheck(), 'unavailable');
  assert.deepEqual(seen[0], [['cookie', 'c=1']]);
});

test('a Story Play refusal is thrown and a value is returned', () => {
  assert.deepEqual(served({ ok: 1 }), { ok: 1 });
  assert.throws(() => served({ refused: 'not_found' }), { code: 'not_found' });
  assert.throws(() => served({ refused: 'maximum_changed', maximum: '5' }), {
    extra: { maximum: '5' },
  });
});

test('API-25 an event stream ends when its session no longer stands', async () => {
  let checks = 0;
  const stream = new EventStream({
    response: { writableNeedDrain: false },
    abort: new AbortController(),
    stillCurrent: async () => (checks += 1) === 1,
  });
  async function* items() {
    yield 1;
    yield 2;
  }
  const sent = [];
  await new Promise((done) => {
    stream
      .messages(items(), (item) => `n${item}`)
      .subscribe({ next: (m) => sent.push(m.data), complete: done });
  });
  assert.deepEqual(sent, ['n1']);
});

test('API-40 a developer stream names its owner and interleaves its sources', async () => {
  const frames = new DevFrames('owner-1', new AbortController().signal);
  async function* events() {
    yield { type: 'ready', storyId: 's' };
    yield { type: 'changed' };
  }
  const got = [];
  for await (const frame of frames.interleave([
    frames.changes(events()),
    frames.previewUnavailable(),
  ])) {
    got.push(frame);
  }
  assert.equal(got.length, 3);
  assert.deepEqual(
    got.find((frame) => frame.type === 'ready'),
    { type: 'ready', owner: 'owner-1', storyId: 's' },
  );
  assert.ok(got.some((frame) => frame.type === 'preview-unavailable'));
});
