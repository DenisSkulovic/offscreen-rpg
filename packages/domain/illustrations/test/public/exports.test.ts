// Specification: the public surface and what each entry may load (IL-18 to IL-20).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { it } from 'vitest';
import { z } from 'zod';
import * as main from '@offscreen/illustrations';
import * as db from '@offscreen/illustrations/db';
import * as schemas from '@offscreen/illustrations/schemas';

// test/public -> package root.
const PACKAGE = resolve(import.meta.dirname, '../..');

it('IL-18 the export map names exactly the three entries, and each exports exactly its names', () => {
  const manifest = z
    .object({ exports: z.record(z.string(), z.unknown()) })
    .parse(JSON.parse(readFileSync(resolve(PACKAGE, 'package.json'), 'utf8')));
  assert.deepEqual(Object.keys(manifest.exports).sort(), [
    '.',
    './db',
    './schemas',
  ]);
  assert.deepEqual(Object.keys(main).sort(), [
    'createIllustrationGenerators',
    'createIllustrationJobConsumer',
    'createIllustrationServices',
  ]);
  assert.deepEqual(Object.keys(db).sort(), [
    'storyIllustration',
    'storyIllustrationOffer',
  ]);
  assert.deepEqual(Object.keys(schemas).sort(), [
    'OFFER_BOUNDS',
    'OFFER_SHAPES',
    'illustrationSchema',
    'pictureSchema',
  ]);
});

/** What the source files under a folder of src/ import from outside their own folder tree. */
function importsOf(folder: string): string[] {
  const root = resolve(PACKAGE, 'src', folder);
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.ts') && !path.endsWith('.spec.ts'))
    .flatMap((path) => [
      ...readFileSync(join(root, path), 'utf8').matchAll(
        /\bfrom '([^'.][^']*)'/gu,
      ),
    ])
    .map(([, name = '']) => name);
}

it('IL-19 ./schemas loads nothing but Zod', () => {
  assert.deepEqual([...new Set(importsOf('schemas'))], ['zod']);
});

it('IL-20 the package imports no code of Story Play', () => {
  const names = importsOf('.');
  assert.ok(names.length > 0);
  assert.deepEqual(
    names.filter((name) => name.startsWith('@offscreen/story-play')),
    [],
  );
});
