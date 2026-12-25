import { calculateDigest } from '../../src/encoding/content.rules.js';
import type { Frame } from '../../src/encoding/frame.types.js';

// Frames written once by an earlier build and never regenerated: a failure to decode them means
// stored content became unreadable.

const EARLIER_TEXT =
  'The lighthouse keeper wrote the same line every night. '.repeat(4);

const EARLIER_ROOT: Frame = {
  encoding: 'zstd',
  payload: Buffer.from(
    'KLUv/QBYBQIAdANUaGUgbGlnaHRob3VzZSBrZWVwZXIgd3JvdGUgdGhlIHNhbWUgbGluZSBldmVyeSBuaWdodC4gAQAn0pSCAg==',
    'base64',
  ),
};

const EARLIER_DELTA: Frame = {
  encoding: 'zstd-delta',
  payload: Buffer.from('KLUv/QA4jQAAKHN0b3JtAwADCTQ8pJqOVBA=', 'base64'),
};

/** What each stored chain gives back. */
export const EARLIER_STORED = [
  {
    stored: 'a compressed root',
    frames: [EARLIER_ROOT],
    digest: '013bd1133cd9b879f86933e9656b5bbfe663e78689fa630a221a18062c234787',
    text: EARLIER_TEXT,
  },
  {
    stored: 'a delta',
    frames: [EARLIER_ROOT, EARLIER_DELTA],
    digest: '095761d8bcad5e960da05873842aa383d0b3b0d72edeed0629602bf9b8f55b68',
    text: EARLIER_TEXT.replace('every night', 'every stormy night'),
  },
  {
    stored: 'a raw frame',
    frames: [{ encoding: 'raw', payload: Buffer.from('b2s=', 'base64') }],
    digest: calculateDigest('ok'),
    text: 'ok',
  },
] as const;
