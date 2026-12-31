import { expect, test, vi } from 'vitest';
import { EventMessageService } from './event-message.service.js';
import type { ProcessResult } from './event.types.js';

function setup(result: ProcessResult | Error) {
  const limits: number[] = [];
  const warnings: unknown[][] = [];
  const service = new EventMessageService(
    {
      processEvent: vi.fn(() =>
        result instanceof Error
          ? Promise.reject(result)
          : Promise.resolve(result),
      ),
    },
    {
      withinTimeLimit: async (ms, work) => {
        limits.push(ms);
        return await work();
      },
    },
    { warn: (...args: unknown[]) => void warnings.push(args) },
  );
  return { service, limits, warnings };
}

test.each<ProcessResult>([
  { kind: 'processed', outcome: 'synced' },
  { kind: 'processed', outcome: 'ignored' },
  { kind: 'skipped' },
])('BIL-202 it returns without a warning for $kind', async (result) => {
  const { service, warnings } = setup(result);

  await service.settleEvent('evt_1');

  expect(warnings).toStrictEqual([]);
});

test.each<{ result: ProcessResult; code: string }>([
  { result: { kind: 'failed', code: 'api_error' }, code: 'api_error' },
  {
    result: { kind: 'processed', outcome: 'failed' },
    code: 'event_given_up',
  },
])(
  'BIL-202 it returns and warns with the id and $code',
  async ({ result, code }) => {
    const { service, warnings } = setup(result);

    await service.settleEvent('evt_1');

    expect(warnings).toStrictEqual([
      [{ eventId: 'evt_1', code }, 'stripe event failed'],
    ]);
  },
);

test('BIL-202 it throws what processEvent throws', async () => {
  const failure = new Error('the database is gone');
  const { service } = setup(failure);

  await expect(service.settleEvent('evt_1')).rejects.toBe(failure);
});

test('BIL-203 the calls to Stripe are limited to 45 seconds', async () => {
  const { service, limits } = setup({ kind: 'skipped' });

  await service.settleEvent('evt_1');

  expect(limits).toStrictEqual([45_000]);
});
