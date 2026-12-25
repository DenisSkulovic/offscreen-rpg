import assert from 'node:assert/strict';
import { test } from 'vitest';
import { Sse, type CallHandler, type ExecutionContext } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';
import { stub } from '../../test/fixtures/stub.js';
import { EventStreamDrain } from './event-stream-drain.providers.js';

class Routes {
  @Sse('events')
  events() {
    return undefined;
  }

  read() {
    return undefined;
  }
}

/** One request to `route`, answered by a source the case feeds. */
function requested(drain: EventStreamDrain, route: 'events' | 'read') {
  const source = new Subject<unknown>();
  const followed = { count: 0, left: 0 };
  const next: CallHandler = {
    handle: () =>
      new Observable((subscriber) => {
        followed.count += 1;
        const feed = source.subscribe(subscriber);
        return () => {
          followed.left += 1;
          feed.unsubscribe();
        };
      }),
  };
  const context = stub<ExecutionContext>({
    getHandler: () => Reflect.get(Routes.prototype, route),
  });
  const sent: unknown[] = [];
  const ended = { complete: false, failed: false };
  const open = () =>
    drain.intercept(context, next).subscribe({
      next: (message) => sent.push(message),
      complete: () => (ended.complete = true),
      error: () => (ended.failed = true),
    });
  return { open, source, followed, sent, ended };
}

/** What a stream is sent at the drain: a comment, which a browser reads as no event. */
const COMMENT = { comment: '' };

test('API-65 a drain ends every open event stream and leaves its source, adding no event', () => {
  const drain = new EventStreamDrain();
  const streams = [requested(drain, 'events'), requested(drain, 'events')];
  for (const stream of streams) {
    stream.open();
    stream.source.next({ data: 'a' });
  }
  drain.beforeApplicationShutdown();
  for (const { sent, ended, followed, source } of streams) {
    source.next({ data: 'late' });
    assert.deepEqual(sent, [{ data: 'a' }, COMMENT]);
    assert.deepEqual(ended, { complete: true, failed: false });
    assert.equal(followed.left, 1);
  }
});

test('API-65 a stream opened after the drain began ends at once, without following its source', () => {
  const drain = new EventStreamDrain();
  drain.beforeApplicationShutdown();
  const { open, sent, ended, followed } = requested(drain, 'events');
  open();
  assert.deepEqual(sent, [COMMENT]);
  assert.deepEqual(ended, { complete: true, failed: false });
  assert.equal(followed.count, 0);
});

test('API-38 before a drain an event stream ends or fails as its source does', () => {
  const drain = new EventStreamDrain();
  const ending = requested(drain, 'events');
  ending.open();
  ending.source.complete();
  assert.deepEqual(ending.sent, []);
  assert.deepEqual(ending.ended, { complete: true, failed: false });
  const failing = requested(drain, 'events');
  failing.open();
  failing.source.error(new Error('refused'));
  assert.deepEqual(failing.sent, []);
  assert.deepEqual(failing.ended, { complete: false, failed: true });
});

test('API-58 an admitted ordinary request is answered as ever, during the drain too', () => {
  const drain = new EventStreamDrain();
  const earlier = requested(drain, 'read');
  earlier.open();
  drain.beforeApplicationShutdown();
  const later = requested(drain, 'read');
  later.open();
  for (const { sent, ended, source } of [earlier, later]) {
    source.next('answer');
    source.complete();
    assert.deepEqual(sent, ['answer']);
    assert.deepEqual(ended, { complete: true, failed: false });
  }
});
