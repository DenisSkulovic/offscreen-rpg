import { expect, test, vi } from 'vitest';
import { EventDispatchService } from './event-dispatch.service.js';

function never(): Promise<void> {
  return new Promise<void>(() => undefined);
}

function dispatching({
  publish = () => Promise.resolve(),
  close = () => Promise.resolve(),
}: {
  publish?: () => Promise<void>;
  close?: () => Promise<void>;
} = {}) {
  vi.useFakeTimers();
  const warnings: unknown[][] = [];
  const broker = { publish: vi.fn(publish), close: vi.fn(close) };
  const service = new EventDispatchService(broker, {
    warn: (...values: unknown[]) => void warnings.push(values),
  });
  return { service, broker, warnings };
}

test('BIL-199 it ends once the broker has confirmed, without a warning', async () => {
  const { service, broker, warnings } = dispatching();

  await service.dispatchEvent('evt_1');

  expect(broker.publish).toHaveBeenCalledOnce();
  expect(warnings).toStrictEqual([]);
  expect(vi.getTimerCount()).toBe(0);
});

test('BIL-199 BIL-200 without a confirmation it warns and returns after 5 seconds, not before', async () => {
  const { service, warnings } = dispatching({ publish: never });
  let ended = false;
  const dispatched = service.dispatchEvent('evt_1').then(() => (ended = true));

  await vi.advanceTimersByTimeAsync(4999);
  expect(ended).toBe(false);
  await vi.advanceTimersByTimeAsync(1);

  await dispatched;
  expect(warnings).toStrictEqual([['billing event dispatch failed']]);
});

test('BIL-200 a refusal of the broker is one fixed warning, and nothing is tried again', async () => {
  const { service, broker, warnings } = dispatching({
    publish: () => Promise.reject(new Error('SECRET')),
  });

  await service.dispatchEvent('evt_1');

  expect(warnings).toStrictEqual([['billing event dispatch failed']]);
  expect(broker.publish).toHaveBeenCalledOnce();
});

test.each([
  { broker: 'never answers', close: never },
  { broker: 'fails', close: () => Promise.reject(new Error('SECRET')) },
])(
  'BIL-204 close of a broker that $broker ends within 5 seconds with one fixed warning',
  async ({ close }) => {
    const { service, warnings } = dispatching({ close });
    const closed = service.close();

    await vi.advanceTimersByTimeAsync(5000);

    await closed;
    expect(warnings).toStrictEqual([['billing broker close failed']]);
  },
);
