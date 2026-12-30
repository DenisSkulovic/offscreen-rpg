// Specification: the shape `submit` accepts and the bounds of a proposal (SP-61, SP-229). The
// counts, option and passage bounds are proved in proposal.rules.spec.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { z } from 'zod';
import { readSealedProposal } from './proposal.rules.js';
import { proposalSchema, submitInputSchema } from './proposal.schema.js';
import {
  field,
  sentTools,
  type Schema,
} from '../../test/fixtures/model-tools.js';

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

/** The values of a schema as it is told: its words, or its kind. */
const toldValues = (schema: Schema | undefined) =>
  Object.fromEntries(
    Object.entries(schema?.properties ?? {}).map(([name, told]) => [
      name,
      told.enum ?? told.pattern ?? told.type,
    ]),
  );

const COLOR = '^#[0-9a-fA-F]{6}$';

it('SP-392 submit names every value of a scene and a style, and a setup neither', async () => {
  const submit = (await sentTools()).get('submit')?.parameters;
  const scene = field(submit, 'scene');
  const [neutral, object] = scene.anyOf ?? [];
  assert.equal(neutral?.const, 'neutral');
  assert.deepEqual(toldValues(object), {
    base: COLOR,
    second: COLOR,
    light: COLOR,
    direction: ['above', 'below', 'left', 'right', 'around'],
    spread: ['soft', 'focused'],
    haze: ['none', 'faint', 'dense'],
    texture: ['smooth', 'grainy', 'rough', 'organic'],
  });
  assert.deepEqual(object?.required, Object.keys(toldValues(object)));
  assert.match(scene.description ?? '', /leave it out to keep the last/i);
  const options = field(submit, 'options').items;
  const style = field(options, 'style');
  assert.deepEqual(toldValues(style), {
    tone: ['plain', 'red', 'amber', 'green', 'teal', 'blue', 'violet'],
    glow: 'boolean',
    symbol: [
      'none',
      'combat',
      'talk',
      'trade',
      'travel',
      'search',
      'mystery',
      'rest',
      'craft',
    ],
  });
  assert.equal(style.required, undefined);
  assert.ok(!submit?.required?.includes('scene'));
  assert.deepEqual(options?.required, ['label']);
  const setup = (await sentTools({ kind: 'setup' })).get('submit');
  assert.doesNotMatch(JSON.stringify(setup), /scene|style|symbol/);
});

it('SP-393 submit asks for words that say all that a style suggests', async () => {
  const submit = (await sentTools()).get('submit')?.parameters;
  const style = field(field(submit, 'options').items, 'style');
  assert.match(
    style.description ?? '',
    /words must say everything that the style suggests/i,
  );
});

it('SP-415 submit has a field for pictures only for a passage of a mode with a generator', async () => {
  const drawn = (await sentTools({ drawn: true })).get('submit');
  const list = field(drawn?.parameters, 'pictures');
  assert.equal(list.type, 'array');
  assert.equal(list.maxItems, 8);
  assert.ok(!drawn?.parameters.required?.includes('pictures'));
  const picture = list.items?.properties ?? {};
  assert.deepEqual(Object.keys(picture), [
    'place',
    'shape',
    'title',
    'description',
    'prompt',
  ]);
  assert.deepEqual(picture.shape?.enum, ['landscape', 'portrait', 'square']);
  assert.equal(picture.title?.maxLength, 120);
  assert.equal(picture.description?.maxLength, 500);
  assert.match(picture.prompt?.description ?? '', /2,000 bytes/);
  assert.match(picture.place?.description ?? '', /0 is before the text/);

  for (const without of [
    await sentTools(),
    await sentTools({ kind: 'setup', drawn: true }),
  ]) {
    assert.doesNotMatch(JSON.stringify(without.get('submit')), /picture/i);
  }
});

it('SP-416 submit says how many pictures a passage needs and what a prompt holds', async () => {
  const submit = (await sentTools({ drawn: true })).get('submit');
  const list = field(submit?.parameters, 'pictures');
  assert.match(list.description ?? '', /most passages need no picture or one/i);
  const prompt = list.items?.properties?.prompt?.description ?? '';
  for (const said of [
    /one to three sentences/,
    /seen at one moment/,
    /who is there/,
    /how each looks/,
    /the place and the light/,
    /no names and no lettering/i,
  ]) {
    assert.match(prompt, said);
  }
});

it.todo('SP-425 the shape of a passage takes an illustration from C3 to C4');
