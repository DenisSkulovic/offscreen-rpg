import { expect, test } from 'vitest';
import { SendRecordState } from './send-record.state.js';

const BYTES = new Uint8Array([1]);

/** The record of one send whose ports keep what they were given. */
function setup(permit = true) {
  const asked: Uint8Array[] = [];
  const reported: string[] = [];
  const sendRecordState = new SendRecordState({
    consume: (bytes) => {
      asked.push(bytes);
      return permit;
    },
    onEffectId: (id) => void reported.push(id),
  });
  return { sendRecordState, asked, reported };
}

test('MOD-17 a record starts with a permit neither asked nor refused', () => {
  const { sendRecordState } = setup();

  const { asked, refused } = sendRecordState;

  expect({ asked, refused }).toStrictEqual({ asked: false, refused: false });
});

test.each([
  { permit: true, refused: false },
  { permit: false, refused: true },
])(
  'MOD-3 MOD-17 a permit answered with $permit is asked with the bytes and kept as refused: $refused',
  ({ permit, refused }) => {
    const { sendRecordState, asked } = setup(permit);

    const answered = sendRecordState.consume(BYTES);

    expect(answered).toBe(permit);
    expect(asked).toStrictEqual([BYTES]);
    expect(sendRecordState.asked).toBe(true);
    expect(sendRecordState.refused).toBe(refused);
  },
);

test.each([{ permit: 1 }, { permit: Promise.resolve(true) }])(
  'MOD-43 a permit answered with $permit is refused',
  ({ permit }) => {
    const ports = Object.assign(
      { consume: () => true },
      { consume: () => permit },
    );
    const sendRecordState = new SendRecordState(ports);

    const answered = sendRecordState.consume(BYTES);

    expect(answered).toBe(false);
    expect(sendRecordState.refused).toBe(true);
  },
);

test('MOD-20 MOD-61 MOD-120 the first id is reported once, and the first different one is kept beside it', async () => {
  const { sendRecordState, reported } = setup();

  ['a', 'a', 'b', 'c'].forEach(sendRecordState.onEffectId);
  await Promise.resolve();

  expect(sendRecordState.effectIds).toStrictEqual(['a', 'b']);
  expect(reported).toStrictEqual(['a']);
});

test.each([
  {
    port: 'that throws',
    onEffectId: () => {
      throw new Error('boom');
    },
  },
  {
    port: 'that rejects',
    onEffectId: async () => await Promise.reject(new Error('boom')),
  },
  { port: 'that is missing' },
])('MOD-62 a port $port never reaches the step', async (ports) => {
  const sendRecordState = new SendRecordState({
    consume: () => true,
    ...ports,
  });

  sendRecordState.onEffectId('g');
  // A thrown or unhandled failure would fail the file here.
  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  expect(sendRecordState.effectIds).toStrictEqual(['g']);
});

test('MOD-20 MOD-60 MOD-62 the first response id of the stream that is text is reported once, off the reading path', async () => {
  const { sendRecordState, reported } = setup();

  [
    { type: 'text-start', id: 'text' },
    { type: 'response-metadata' },
    { type: 'response-metadata', id: '' },
    { type: 'response-metadata', id: 7 },
    { type: 'response-metadata', id: 'first' },
    { type: 'response-metadata', id: 'second' },
  ].forEach(sendRecordState.readStreamPart);
  const reportedWhileReading = [...reported];
  await Promise.resolve();

  expect(reportedWhileReading).toStrictEqual([]);
  expect(reported).toStrictEqual(['first']);
  expect(sendRecordState.effectIds).toStrictEqual(['first']);
});
