// Specification: the shape `submit` accepts and the bounds of a proposal (SP-61, SP-229). The
// counts, option and passage bounds are proved in proposal.rules.spec.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { it } from 'vitest';
import { z } from 'zod';
import { readSealedProposal } from './proposal.rules.js';
import {
  proposalSchema,
  setupInputSchema,
  submitInputSchema,
} from './proposal.schema.js';

const base = {
  passage: { text: 'Fog.' },
  options: [{ label: 'Wait' }, { label: 'Go' }],
  publish: [],
  remove: [],
  atHand: [],
};

it('SP-286 the bounds are no constraint of the tool call: a proposal beyond them still arrives', () => {
  const beyond = {
    ...base,
    passage: { text: 'x'.repeat(100_001) },
    title: 't'.repeat(201),
    options: [],
    atHand: Array.from({ length: 21 }, (_, i) => String(i)),
  };
  assert.ok(submitInputSchema.safeParse(beyond).success);
  assert.ok(!proposalSchema.safeParse(beyond).success);
});

it('SP-61 SP-229 a title is at most 200 characters and a workspace file path 512', () => {
  const accepts = (input: object) => proposalSchema.safeParse(input).success;
  assert.ok(accepts({ ...base, title: 't'.repeat(200) }));
  assert.ok(!accepts({ ...base, title: 't'.repeat(201) }));
  assert.ok(!accepts({ ...base, title: '' }));
  const from = (length: number) => ({
    ...base,
    passage: { file: 'f'.repeat(length) },
    publish: [{ file: 'f'.repeat(length), path: 'a' }],
  });
  assert.ok(accepts(from(512)));
  assert.ok(!accepts({ ...base, passage: from(513).passage }));
  assert.ok(!accepts({ ...base, publish: from(513).publish }));
});

it('SP-61 the passage is its text or a file, never both', () => {
  assert.ok(
    !submitInputSchema.safeParse({
      ...base,
      passage: { text: 'Fog.', file: 'a.md' },
    }).success,
  );
});

it('SP-229 submit says how a document is renamed or moved', () => {
  const { publish } = z.toJSONSchema(submitInputSchema).properties ?? {};
  const told = JSON.stringify(publish);
  assert.match(told, /To rename or move a document, give from/);
  assert.match(told, /Leave out file to keep its text/);
});

it('SP-229 submit says which documents cannot also be removed', () => {
  const { remove } = z.toJSONSchema(submitInputSchema).properties ?? {};
  assert.match(JSON.stringify(remove), /none of them also revised or moved/);
});

const scene = {
  base: '#18232c',
  second: '#49535C',
  light: '#c79b62',
  direction: 'above',
  spread: 'focused',
  haze: 'faint',
  texture: 'rough',
};

it('SP-385 a look is a scene with all its values, or neutral, and nothing else', () => {
  const sealedScene = (given: unknown) =>
    readSealedProposal({ ...base, scene: given })?.scene;
  assert.deepEqual(sealedScene(scene), scene);
  assert.equal(sealedScene('neutral'), 'neutral');
  assert.deepEqual(sealedScene({ ...scene, header: '#000000' }), scene);
  for (const unusable of [
    { ...scene, light: undefined },
    { ...scene, base: 'red' },
    { ...scene, haze: 'thick' },
    'cave',
    7,
    null,
  ]) {
    assert.equal(sealedScene(unusable), undefined, JSON.stringify(unusable));
  }
  assert.ok(
    readSealedProposal({ ...base, scene: 'cave' }),
    'it still publishes',
  );
});

it('SP-386 an option without a style is plain, without glow and sign', () => {
  const sealed = readSealedProposal({
    ...base,
    options: [
      { label: 'Draw', style: { tone: 'red' } },
      { label: 'Listen', style: {} },
      { label: 'Wait' },
    ],
  });
  assert.deepEqual(
    sealed?.options.map((option) => option.style),
    [
      { tone: 'red', glow: false, symbol: 'none' },
      { tone: 'plain', glow: false, symbol: 'none' },
      undefined,
    ],
  );
});

it('SP-229 what submit tells the model is byte for byte what it was before a look was kept', () => {
  const told = (schema: z.ZodType) =>
    createHash('sha256')
      .update(JSON.stringify(z.toJSONSchema(schema)))
      .digest('hex');
  assert.equal(
    told(submitInputSchema),
    '7a4279d46772bb89f184d9b0bfa7823c58835bc3595cdadbd242d9eb5ae7726b',
  );
  assert.equal(
    told(setupInputSchema),
    'b5ccbf5cde115cb7e5e368ca387b025a1b8278f33c485f75c290609be108b80a',
  );
});

// Not built: the Storyteller is not told of a look or a style yet.
it.todo(
  'SP-392 submit names every value of a scene and a style, and a setup neither',
);
it.todo('SP-393 submit asks for words that say all that a style suggests');
