import { calculateDigest } from '../../src/encoding/content.rules.js';
import type { Frame } from '../../src/encoding/frame.types.js';
import type { TextEncodingService } from '../../src/encoding/text-encoding.service.js';
import { prose } from './prose.js';

export const SAMPLE = prose(20_000);
export const EDITED = `${SAMPLE}!`;
const OVER_LIMIT = 'x'.repeat(8_388_609);
const JUNK = Buffer.from('junk');

/** Chains that cannot give back the text, built from the frames of SAMPLE and EDITED. */
export const CORRUPT_CHAINS = [
  {
    fault: 'a digest of another text',
    chain: (root: Frame) => [root],
    text: EDITED,
    reason: 'digest mismatch',
  },
  {
    fault: 'a delta first',
    chain: (root: Frame, delta: Frame) => [delta, root],
    text: SAMPLE,
    reason: 'delta frame has no base',
  },
  {
    fault: 'an empty compressed payload',
    chain: () => [{ encoding: 'zstd' as const, payload: Buffer.alloc(0) }],
    text: SAMPLE,
    reason: 'empty frame payload',
  },
  { fault: 'no frame', chain: () => [], text: SAMPLE, reason: 'no frames' },
  {
    fault: 'a delta that does not decode',
    chain: (root: Frame) => [
      root,
      { encoding: 'zstd-delta' as const, payload: JUNK },
    ],
    text: EDITED,
    reason: 'frame does not decode',
  },
  {
    fault: 'a payload that is not a Buffer',
    chain: () => [
      Object.assign(
        { encoding: 'raw' as const, payload: Buffer.alloc(0) },
        { payload: 'x' },
      ),
    ],
    text: 'x',
    reason: 'payload is not a Buffer',
  },
  {
    fault: 'a result over the text limit',
    chain: () => [
      { encoding: 'raw' as const, payload: Buffer.from(OVER_LIMIT) },
    ],
    text: 'x',
    reason: 'decoded text over cap',
  },
];

/** Calls given a text that is not well-formed or is over the limit. */
export const REFUSED_CALLS = [
  {
    input: 'a text that is not well-formed',
    call: (service: TextEncodingService) => service.encodeFull('a\ud800b'),
  },
  {
    input: 'a delta base that is not well-formed',
    call: (service: TextEncodingService) =>
      service.encodeDelta('ok', 'a\ud800b'),
  },
  {
    input: 'a delta text that is not well-formed',
    call: (service: TextEncodingService) =>
      service.encodeDelta('a\ud800b', 'ok'),
  },
  {
    input: 'a text over the limit',
    call: (service: TextEncodingService) => service.encodeFull(OVER_LIMIT),
  },
  {
    input: 'a delta base over the limit',
    call: (service: TextEncodingService) =>
      service.encodeDelta('ok', OVER_LIMIT),
  },
  {
    input: 'a decodeFrom base that is not well-formed',
    call: (service: TextEncodingService) =>
      service.decodeFrom('a\ud800b', [], calculateDigest('ok')),
  },
  {
    input: 'a decodeFrom base over the limit',
    call: (service: TextEncodingService) =>
      service.decodeFrom(OVER_LIMIT, [], calculateDigest('ok')),
  },
];
