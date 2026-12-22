import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  builtinManifestSchema,
  type BuiltinManifest,
} from '@offscreen/storyteller';

/** `build/test/fixtures` -> the package root. */
export const packageRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../..',
);
export const contentRoot = join(packageRoot, '../../content/storyteller');

/** A committed manifest, checked against the Storyteller package's own schema. */
export function readManifest(path: string): BuiltinManifest {
  return builtinManifestSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}
