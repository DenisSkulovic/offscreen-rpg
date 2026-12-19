import assert from 'node:assert/strict';
import test from 'node:test';
import { TextEncoder } from 'node:util';
import { experienceDescriptorSchema } from '../dist/narrative-start/schema.js';
import { validateNarrativeStart as validate } from '../dist/narrative-start/validate.js';

const validateNarrativeStart = (input, bodies) =>
  validate(experienceDescriptorSchema.parse(input), bodies);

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
    adjustments: [],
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

test('narrative-start applies the Stories invention, lock and direction rules', () => {
  const accepted = (d, f = files()) =>
    assert.doesNotThrow(() => validateNarrativeStart(d, f));
  const refused = (d, f = files()) =>
    assert.throws(() => validateNarrativeStart(d, f));
  const levels = (level) => ({
    characters: level,
    places: level,
    groups: level,
    worldElements: level,
    history: level,
  });

  refused(descriptor({ inventionPreset: 'freeform' }));
  accepted(
    descriptor({
      inventionPreset: 'canon-bound',
      recommendedInvention: levels('reference-only'),
    }),
  );
  refused(descriptor({ inventionPreset: 'canon-bound' }));
  accepted(
    descriptor({
      inventionPreset: 'open-world',
      recommendedInvention: descriptor().inventionMaximum,
    }),
  );
  refused(
    descriptor({
      inventionPreset: 'open-world',
      recommendedInvention: levels('reference-only'),
    }),
  );

  accepted(descriptor({ locks: ['invention.places', 'invention.history'] }));
  refused(descriptor({ locks: ['invention.places', 'invention.places'] }));
  refused(descriptor({ locks: ['invention.weather'] }));

  accepted(descriptor(), files({ 'START.md': enc('a'.repeat(24000)) }));
  refused(descriptor(), files({ 'START.md': enc('a'.repeat(24001)) }));
});

test('narrative-start metadata refuses NUL, lone surrogates and bad versions', () => {
  const refused = (d) =>
    assert.throws(() => validateNarrativeStart(d, files()));
  const intention = (fields) => ({
    opening: {
      file: 'opening.md',
      offeredIntentions: [{ label: 'Look', text: 'Look around.', ...fields }],
    },
  });
  refused(descriptor({ title: 'a\u0000b' }));
  refused(descriptor({ summary: 'a\uDC00b' }));
  refused(
    descriptor({ documents: [{ path: 'documents/a.md', title: 'a\u0000' }] }),
  );
  refused(descriptor(intention({ label: '\uD800' })));
  refused(descriptor(intention({ text: 'x\u0000' })));
  refused(descriptor({ version: 0 }));
  refused(descriptor({ version: 2_147_483_648 }));
  assert.doesNotThrow(() =>
    validateNarrativeStart(descriptor({ version: 2_147_483_647 }), files()),
  );
});

test('narrative-start states the adjustments it exposes and covers them in its digest', () => {
  const prepared = (adjustments) =>
    validateNarrativeStart(descriptor({ adjustments }), files());
  const refused = (d) =>
    assert.throws(() => validateNarrativeStart(d, files()));

  assert.deepEqual(prepared([]).adjustments, []);
  assert.deepEqual(
    prepared(['writer-settings', 'invention.places']).adjustments,
    ['writer-settings', 'invention.places'],
  );
  assert.notEqual(prepared([]).digest, prepared(['writer-settings']).digest);
  assert.equal(
    prepared(['invention.places', 'writer-settings']).digest,
    prepared(['writer-settings', 'invention.places']).digest,
  );
  refused(descriptor({ adjustments: undefined }));
  refused(descriptor({ adjustments: ['writer-settings', 'writer-settings'] }));
  refused(descriptor({ adjustments: ['invention.weather'] }));
  refused(descriptor({ adjustments: ['tone'] }));
  refused(
    descriptor({
      locks: ['invention.places'],
      adjustments: ['invention.places'],
    }),
  );
});
