import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  catalogueEntry,
  templateDigestOf,
} from '../../test/fixtures/starter-documents.js';
import { validateTemplates } from './template.rules.js';

const encode = (text: string) => Buffer.from(text, 'utf8');
const keys = ['one', 'two', 'three', 'four', 'five'];
const catalogue = {
  format: 'offscreen.starter-templates.v1' as const,
  templates: keys.map(catalogueEntry),
};

/** A body per key, the first one replaced when the case names another. */
const bodies = (first: Uint8Array = encode('Premise one\n')) =>
  new Map<string, Uint8Array>([
    ...keys.map((key): [string, Uint8Array] => [
      `${key}.md`,
      encode(`Premise ${key}\n`),
    ]),
    ['one.md', first],
  ]);

test('CPK-13 five synthetic templates match a hand-computed digest vector', () => {
  const prepared = validateTemplates(catalogue, bodies());
  assert.equal(prepared.length, 5);
  assert.equal(
    prepared[0]?.digest,
    templateDigestOf('one', 1, 'Title one', 'Summary one', 'Premise one\n'),
  );
  assert.equal(prepared[0].text, 'Premise one\n');
  assert.equal(new Set(prepared.map((t) => t.digest)).size, 5);
});

test('CPK-14 the digest counts the body in bytes and keeps a byte order mark', () => {
  const body = '\uFEFFé😀\n';
  const [first] = validateTemplates(catalogue, bodies(encode(body)));
  assert.equal(first?.text, body);
  assert.equal(
    first.digest,
    templateDigestOf('one', 1, 'Title one', 'Summary one', body),
  );
});

test('CPK-6 a prepared template is its key, version, title, summary, text and digest', () => {
  const [first] = validateTemplates(catalogue, bodies());
  assert.deepEqual(
    { ...first, digest: '' },
    {
      key: 'one',
      version: 1,
      digest: '',
      title: 'Title one',
      summary: 'Summary one',
      text: 'Premise one\n',
    },
  );
});

test('CPK-9 a body of 24000 UTF-16 units is accepted and one more is refused', () => {
  assert.doesNotThrow(() =>
    validateTemplates(catalogue, bodies(encode('a'.repeat(24000)))),
  );
  assert.throws(
    () => validateTemplates(catalogue, bodies(encode('a'.repeat(24001)))),
    { message: 'Template exceeds 24000 UTF-16 units: one.md' },
  );
  // An astral character is two units.
  assert.throws(
    () => validateTemplates(catalogue, bodies(encode('😀'.repeat(12001)))),
    { message: 'Template exceeds 24000 UTF-16 units: one.md' },
  );
});

test('CPK-7 templates refuse malformed, NUL, blank and missing input', () => {
  assert.throws(
    () =>
      validateTemplates(
        catalogue,
        bodies(new Uint8Array([0x78, 0xed, 0xa0, 0x80, 0x79])),
      ),
    { message: 'Template file is not valid UTF-8: one.md' },
  );
  assert.throws(
    () => validateTemplates(catalogue, bodies(encode('a\u0000b'))),
    { message: 'Template contains NUL: one.md' },
  );
  assert.throws(() => validateTemplates(catalogue, bodies(encode('  \n'))), {
    message: 'Template is blank: one.md',
  });
  const missing = bodies();
  missing.delete('three.md');
  assert.throws(() => validateTemplates(catalogue, missing), {
    message: 'Template file is missing: three.md',
  });
});

test.todo('CPK-26 a body with line endings other than LF is refused');
