import { expect, test } from 'vitest';

import { decideFrameDecoding, isMeteredReconstruction } from './frame.rules.js';
import type { Frame } from './frame.types.js';

const BYTES = Buffer.from('abc');
const PREVIOUS = Buffer.from('before');
const EMPTY = Buffer.alloc(0);

function makeFrame(encoding: Frame['encoding'], payload = BYTES): Frame {
  return { encoding, payload };
}

function makeRaw(length: number): Frame {
  return makeFrame('raw', Buffer.alloc(length));
}

test.each([
  {
    stored: 'a raw frame',
    frame: makeFrame('raw'),
    previous: PREVIOUS,
    decoding: { kind: 'raw', bytes: BYTES },
  },
  {
    stored: 'an empty raw frame',
    frame: makeFrame('raw', EMPTY),
    previous: undefined,
    decoding: { kind: 'raw', bytes: EMPTY },
  },
  {
    stored: 'a compressed frame',
    frame: makeFrame('zstd'),
    previous: PREVIOUS,
    decoding: { kind: 'zstd', dictionary: undefined },
  },
  {
    stored: 'a delta',
    frame: makeFrame('zstd-delta'),
    previous: PREVIOUS,
    decoding: { kind: 'zstd', dictionary: PREVIOUS },
  },
])(
  'TV-2 TV-8 TV-10 $stored is decoded as its encoding says, a delta against the text before it',
  ({ frame, previous, decoding }) => {
    expect(decideFrameDecoding(frame, previous)).toStrictEqual(decoding);
  },
);

test.each([
  {
    fault: 'a payload that is not a Buffer',
    frame: Object.assign(makeFrame('raw'), { payload: 'x' }),
    previous: undefined,
    reason: 'payload is not a Buffer',
  },
  {
    fault: 'an unknown encoding',
    frame: Object.assign(makeFrame('zstd'), { encoding: 'lz4' }),
    previous: undefined,
    reason: 'unknown encoding',
  },
  {
    fault: 'an empty compressed payload',
    frame: makeFrame('zstd', EMPTY),
    previous: PREVIOUS,
    reason: 'empty frame payload',
  },
  {
    fault: 'an empty delta payload',
    frame: makeFrame('zstd-delta', EMPTY),
    previous: PREVIOUS,
    reason: 'empty frame payload',
  },
  {
    fault: 'a delta without a base',
    frame: makeFrame('zstd-delta'),
    previous: undefined,
    reason: 'delta frame has no base',
  },
])('TV-10 TV-80 $fault is corrupt', ({ frame, previous, reason }) => {
  expect(() => decideFrameDecoding(frame, previous)).toThrow(
    expect.objectContaining({
      name: 'CorruptContentError',
      message: `corrupt content: ${reason}`,
    }),
  );
});

test.each([
  {
    input: 'a raw frame and base at it',
    frames: [makeRaw(10)],
    baseBytes: 10,
    metered: false,
  },
  { input: 'no frame', frames: [], baseBytes: 10, metered: false },
  {
    input: 'a raw payload over it',
    frames: [makeRaw(11)],
    baseBytes: 0,
    metered: true,
  },
  {
    input: 'a later raw payload over it',
    frames: [makeRaw(1), makeRaw(11)],
    baseBytes: 0,
    metered: true,
  },
  {
    input: 'a base over it',
    frames: [makeRaw(1)],
    baseBytes: 11,
    metered: true,
  },
  {
    input: 'a compressed frame',
    frames: [makeFrame('zstd')],
    baseBytes: 0,
    metered: true,
  },
  {
    input: 'a later delta frame',
    frames: [makeRaw(1), makeFrame('zstd-delta')],
    baseBytes: 0,
    metered: true,
  },
])(
  'TV-13 TV-51 TV-52 with a threshold of 10, $input is metered: $metered',
  ({ frames, baseBytes, metered }) => {
    expect(isMeteredReconstruction(frames, baseBytes, 10)).toBe(metered);
  },
);
