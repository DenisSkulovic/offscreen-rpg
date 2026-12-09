import assert from 'node:assert/strict';
import test from 'node:test';
import { TextEncoder } from 'node:util';
import { validateNarrativeStart } from '../dist/index.js';

const enc = (text) => new TextEncoder().encode(text);

function descriptor(overrides = {}) {
  return {
    format: 'offscreen.narrative-start.v1',
    key: 'sample',
    version: 1,
    title: 'Sample',
    summary: 'A sample.',
    start: 'START.md',
    documents: [{ path: 'documents/a.md', title: 'A' }],
    opening: {
      file: 'opening.md',
      offeredIntentions: [{ label: 'Look', text: 'Look around.' }],
    },
    inventionMaximum: {
      characters: 'broad',
      places: 'compatible-additions',
      groups: 'compatible-additions',
      worldElements: 'compatible-additions',
      history: 'broad',
    },
    recommendedInvention: {
      characters: 'compatible-additions',
      places: 'reference-only',
      groups: 'reference-only',
      worldElements: 'reference-only',
      history: 'compatible-additions',
    },
    inventionPreset: 'custom',
    locks: [],
    recommendedProfile: {
      key: 'novelist',
      sourceSequence: 1,
      digest: 'a'.repeat(64),
    },
    ...overrides,
  };
}

function files(overrides = {}) {
  return new Map(
    Object.entries({
      'START.md': enc('# Start\n'),
      'documents/a.md': enc('# A\nBody\n'),
      'opening.md': enc('The bell rang.\n'),
      ...overrides,
    }),
  );
}

test('a minimal valid package prepares with a stable digest', () => {
  const first = validateNarrativeStart(descriptor(), files());
  const second = validateNarrativeStart(descriptor(), files());
  assert.match(first.digest, /^[0-9a-f]{64}$/);
  assert.equal(first.digest, second.digest);
  assert.equal(first.opening.passage, 'The bell rang.\n');
  assert.equal(first.documents[0].bytes, 9);
});

test('the digest changes when any byte, label or ceiling changes', () => {
  const base = validateNarrativeStart(descriptor(), files()).digest;
  const variants = [
    validateNarrativeStart(
      descriptor(),
      files({ 'START.md': enc('# Starx\n') }),
    ),
    validateNarrativeStart(
      descriptor(),
      files({ 'documents/a.md': enc('# A\nBodz\n') }),
    ),
    validateNarrativeStart(
      descriptor(),
      files({ 'opening.md': enc('The bell rung.\n') }),
    ),
    validateNarrativeStart(
      descriptor({
        opening: {
          file: 'opening.md',
          offeredIntentions: [{ label: 'Loop', text: 'Look around.' }],
        },
      }),
      files(),
    ),
    validateNarrativeStart(
      descriptor({
        inventionMaximum: {
          ...descriptor().inventionMaximum,
          places: 'broad',
        },
      }),
      files(),
    ),
    validateNarrativeStart(
      descriptor({
        recommendedInvention: {
          ...descriptor().recommendedInvention,
          places: 'compatible-additions',
        },
      }),
      files(),
    ),
  ];
  const digests = new Set([base, ...variants.map((v) => v.digest)]);
  assert.equal(digests.size, variants.length + 1);
});

test('narrative-start refuses unsupported or unsafe packages', () => {
  const refused = (d, f = files()) =>
    assert.throws(() => validateNarrativeStart(d, f));
  refused({ ...descriptor(), rules: { key: 'x' } });
  refused(
    descriptor({
      opening: {
        file: 'opening.md',
        offeredIntentions: Array.from({ length: 5 }, (_, i) => ({
          label: `L${i}`,
          text: 'x',
        })),
      },
    }),
  );
  refused(
    descriptor({ opening: { file: 'opening.md', offeredIntentions: [] } }),
  );
  refused(descriptor(), files({ 'opening.md': enc('a\r\nb\r\n') }));
  refused(descriptor(), files({ 'opening.md': enc('a\u0000b\n') }));
  refused(descriptor(), files({ 'opening.md': enc('  \n') }));
  refused(descriptor(), files({ 'opening.md': new Uint8Array([0xff, 0xfe]) }));
  refused(
    descriptor({
      recommendedInvention: {
        ...descriptor().recommendedInvention,
        places: 'broad',
      },
    }),
  );
  refused(descriptor({ locks: ['pace'] }));
  refused(
    descriptor({
      documents: [{ path: 'documents/../START.md', title: 'Escape' }],
    }),
    files({ 'documents/../START.md': enc('# Escape\n') }),
  );
});
