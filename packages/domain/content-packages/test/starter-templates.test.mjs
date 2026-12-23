import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { TextEncoder } from 'node:util';
import { templateCatalogueSchema } from '../dist/starter-templates/template-catalogue.schema.js';
import { validateTemplates as validate } from '../dist/starter-templates/template.rules.js';

const validateTemplates = (input, bodies) =>
  validate(templateCatalogueSchema.parse(input), bodies);

const enc = (text) => new TextEncoder().encode(text);
const keys = ['one', 'two', 'three', 'four', 'five'];

function catalogue(overrides = {}) {
  return {
    format: 'offscreen.starter-templates.v1',
    templates: keys.map((key) => ({
      key,
      version: 1,
      title: `Title ${key}`,
      summary: `Summary ${key}`,
      file: `${key}.md`,
    })),
    ...overrides,
  };
}

function files(extra = {}) {
  return new Map([
    ...keys.map((key) => [`${key}.md`, enc(`Premise ${key}\n`)]),
    ...Object.entries(extra),
  ]);
}

test('CPK-13 five synthetic templates match a hand-computed digest vector', () => {
  const prepared = validateTemplates(catalogue(), files());
  assert.equal(prepared.length, 5);
  const body = enc('Premise one\n');
  const expected = createHash('sha256')
    .update(
      JSON.stringify([
        'offscreen.starter-templates.v1',
        'one',
        1,
        'Title one',
        'Summary one',
        12,
        createHash('sha256').update(body).digest('hex'),
      ]),
    )
    .digest('hex');
  assert.equal(prepared[0].digest, expected);
  assert.equal(prepared[0].text, 'Premise one\n');
  assert.equal(new Set(prepared.map((t) => t.digest)).size, 5);
});

test('CPK-6 a template is its key, version, title, summary and text; a suggested profile is refused', () => {
  assert.deepEqual(Object.keys(validateTemplates(catalogue(), files())[0]), [
    'key',
    'version',
    'digest',
    'title',
    'summary',
    'text',
  ]);
  const suggesting = catalogue();
  suggesting.templates[0].suggestedProfileKey = 'novelist';
  assert.throws(() => templateCatalogueSchema.parse(suggesting));
});

test('CPK-7 CPK-9 templates refuse oversize, malformed, duplicate and missing input', () => {
  assert.doesNotThrow(() =>
    validateTemplates(catalogue(), files({ 'one.md': enc('a'.repeat(24000)) })),
  );
  assert.throws(() =>
    validateTemplates(catalogue(), files({ 'one.md': enc('a'.repeat(24001)) })),
  );
  assert.throws(() =>
    validateTemplates(
      catalogue(),
      files({ 'one.md': new Uint8Array([0x78, 0xed, 0xa0, 0x80, 0x79]) }),
    ),
  );
  assert.throws(() =>
    validateTemplates(catalogue(), files({ 'one.md': enc('a\u0000b') })),
  );
  assert.throws(() =>
    validateTemplates(catalogue(), files({ 'one.md': enc('  \n') })),
  );
  const dup = catalogue();
  dup.templates[1] = { ...dup.templates[0] };
  assert.throws(() => validateTemplates(dup, files()));
  const missing = files();
  missing.delete('three.md');
  assert.throws(() => validateTemplates(catalogue(), missing));
});

test('CPK-8 template metadata refuses NUL, lone surrogates and out-of-range versions', () => {
  const withFirst = (fields) => {
    const value = catalogue();
    value.templates[0] = { ...value.templates[0], ...fields };
    return value;
  };
  for (const fields of [
    { title: 'a\u0000b' },
    { summary: 'a\uD800b' },
    { version: 0 },
    { version: 1.5 },
    { version: 2_147_483_648 },
  ]) {
    assert.throws(() => validateTemplates(withFirst(fields), files()));
  }
  assert.doesNotThrow(() =>
    validateTemplates(
      withFirst({ title: 'Paired \uD83D\uDE00', version: 2_147_483_647 }),
      files(),
    ),
  );
});
