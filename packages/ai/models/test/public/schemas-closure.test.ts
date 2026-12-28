import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { expect, test } from 'vitest';

const SPECIFIER =
  /\b(?:import|export)\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]|\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]/g;
const COMMENT = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm;

/** What one built file imports. */
function importsOf(file: string): string[] {
  const source = readFileSync(file, 'utf8').replace(COMMENT, '');
  return [...source.matchAll(SPECIFIER)].map(
    (match) => match[1] ?? match[2] ?? '',
  );
}

/** Every import of a file and of the files it reaches that is not a file of the package. */
function externalsOf(file: string, seen: Set<string>): string[] {
  if (seen.has(file)) {
    return [];
  }
  seen.add(file);
  return importsOf(file).flatMap((specifier) =>
    specifier.startsWith('.')
      ? externalsOf(path.resolve(path.dirname(file), specifier), seen)
      : [specifier],
  );
}

test('MOD-186 the built ./schemas closure loads zod and its own pure modules only', () => {
  const entry = createRequire(import.meta.url).resolve(
    '@offscreen/models/schemas',
  );
  expect(existsSync(entry), 'build the package first').toBe(true);

  const others = new Set(externalsOf(entry, new Set()));

  // An allow list: a module of Node, a model library and every workspace package fail here.
  expect([...others]).toStrictEqual(['zod']);
});
