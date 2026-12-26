import { ROOT_CONTEXT, context } from '@opentelemetry/api';
import { expect, onTestFinished, test, vi } from 'vitest';

import {
  PlannedSpanIds,
  SPAN_ID,
  TRACE_ID,
} from './planned-span-ids.client.js';

test('OBS-53 the numbers are new each time while no planned span is written', () => {
  const ids = new PlannedSpanIds();

  const numbers = [ids.generateSpanId(), ids.generateSpanId()];
  const traces = [ids.generateTraceId(), ids.generateTraceId()];

  expect(numbers.join(' ')).toMatch(/^[0-9a-f]{16} [0-9a-f]{16}$/);
  expect(traces.join(' ')).toMatch(/^[0-9a-f]{32} [0-9a-f]{32}$/);
  expect(new Set([...numbers, ...traces]).size).toBe(4);
});

test('OBS-53 the numbers are those of the planned span that is being written', () => {
  const active = vi
    .spyOn(context, 'active')
    .mockReturnValue(
      ROOT_CONTEXT.setValue(TRACE_ID, 'planned trace').setValue(
        SPAN_ID,
        'planned number',
      ),
    );
  onTestFinished(() => {
    active.mockRestore();
  });
  const ids = new PlannedSpanIds();

  const answer = [ids.generateTraceId(), ids.generateSpanId()];

  expect(answer).toStrictEqual(['planned trace', 'planned number']);
});
