import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  catalogueEntry,
  catalogueOf,
} from '../../test/fixtures/starter-documents.js';
import { templateCatalogueSchema } from './template-catalogue.schema.js';

const accepts = (value: unknown) =>
  templateCatalogueSchema.safeParse(value).success;
const withFirst = (fields: object) =>
  catalogueOf({ ...catalogueEntry('one'), ...fields });
const entries = (count: number) =>
  Array.from({ length: count }, (_, i) => catalogueEntry(`k${String(i)}`));

test('CPK-6 CPK-23 a suggested profile, or any other unknown field, is refused', () => {
  assert.equal(accepts(withFirst({})), true);
  assert.equal(accepts(withFirst({ suggestedProfileKey: 'novelist' })), false);
  assert.equal(accepts({ ...withFirst({}), extra: 1 }), false);
});

test('CPK-30 CPK-31 a catalogue holds 1 to 64 templates', () => {
  assert.equal(accepts(catalogueOf(...entries(1))), true);
  assert.equal(accepts(catalogueOf(...entries(64))), true);
  assert.equal(accepts(catalogueOf()), false);
  assert.equal(accepts(catalogueOf(...entries(65))), false);
});

test('CPK-23 CPK-24 a catalogue of another format, a repeated key or a file not named <key>.md is refused', () => {
  assert.equal(
    accepts({
      ...withFirst({}),
      format: 'offscreen.starter-templates.v2',
    }),
    false,
  );
  assert.equal(
    accepts(catalogueOf(catalogueEntry('one'), catalogueEntry('one'))),
    false,
  );
  for (const file of ['two.md', 'one.txt', '../one.md', 'x/one.md']) {
    assert.equal(accepts(withFirst({ file })), false, file);
  }
});

test('CPK-27 a title is at most 160 units and a summary at most 512', () => {
  assert.equal(accepts(withFirst({ title: 't'.repeat(160) })), true);
  assert.equal(accepts(withFirst({ title: 't'.repeat(161) })), false);
  assert.equal(accepts(withFirst({ summary: 's'.repeat(512) })), true);
  assert.equal(accepts(withFirst({ summary: 's'.repeat(513) })), false);
});

test('CPK-8 CPK-27 template metadata refuses NUL, lone surrogates and out-of-range versions', () => {
  for (const fields of [
    { title: 'a\u0000b' },
    { title: '' },
    { summary: 'a\uD800b' },
    { summary: '' },
    { key: 'One', file: 'One.md' },
    { version: 0 },
    { version: 1.5 },
    { version: 2_147_483_648 },
  ]) {
    assert.equal(accepts(withFirst(fields)), false, JSON.stringify(fields));
  }
  assert.equal(
    accepts(
      withFirst({ title: 'Paired \uD83D\uDE00', version: 2_147_483_647 }),
    ),
    true,
  );
});
