// The literal KEY=value lines of a checkout's private files: writing them, and reading exactly the
// expected keys.
import { lstatSync } from 'node:fs';
import type { Stats } from 'node:fs';
import { join } from 'node:path';
import { owned, readPrivateFile } from './private-files.ts';
import {
  EMPTY_ALLOWED,
  FILE_KEYS,
  OPTIONAL_KEYS,
  ROLE_FILES,
} from './role-files.ts';
import type { FileValues, Role, RoleValues } from './role-files.ts';

export function serialize(
  values: Readonly<Record<string, string | number>>,
): string {
  return `${Object.entries(values)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join('\n')}\n`;
}

/** Literal `KEY=value` lines only; no duplicates, quotes, interpolation, comments, escapes or whitespace. */
function parseLiteral(text: string, label: string): Record<string, string> {
  if (text.includes('\0') || text.includes('\r')) {
    throw new Error(`${label} contains forbidden characters`);
  }
  if (!text.endsWith('\n') || text.endsWith('\n\n')) {
    throw new Error(
      `${label} must be literal KEY=value lines; it must end with exactly one newline`,
    );
  }
  const values: Record<string, string> = {};
  // A line is named by its number: what stands on a faulty one may be a secret.
  for (const [index, line] of text.slice(0, -1).split('\n').entries()) {
    const number = String(index + 1);
    const [, key, value] =
      /^([A-Z][A-Z0-9_]*)=([^\s"'`$#\\]*)$/.exec(line) ?? [];
    if (key === undefined || value === undefined) {
      throw new Error(
        `${label} must be literal KEY=value lines; line ${number} is not`,
      );
    }
    if (Object.hasOwn(values, key)) {
      throw new Error(`${label} must not repeat a key; line ${number} does`);
    }
    values[key] = value;
  }
  return values;
}

/** Every required key, and each group of optional ones whole or not at all; nothing else. */
function assertExactly<K extends string>(
  values: Readonly<Record<string, string>>,
  required: readonly K[],
  optional: readonly (readonly string[])[],
  label: string,
): asserts values is FileValues<K> {
  const refusal = `${label} must contain exactly the expected keys`;
  const missing = required.filter((key) => !Object.hasOwn(values, key));
  if (missing.length > 0) {
    throw new Error(`${refusal}; ${missing.join(', ')} is missing`);
  }
  const partial = optional.find((group) => {
    const found = group.filter((key) => Object.hasOwn(values, key)).length;
    return found > 0 && found < group.length;
  });
  if (partial) {
    throw new Error(`${refusal}; ${partial.join(', ')} go all or none`);
  }
  const allowed = new Set<string>([...required, ...optional.flat()]);
  // A file has no empty line, so a key's place is its line. The name itself may be a pasted secret.
  const extra = Object.keys(values).findIndex((key) => !allowed.has(key));
  if (extra >= 0) {
    throw new Error(`${refusal}; line ${String(extra + 1)} is not one of them`);
  }
}

/** The checkout itself is a real directory of this user. */
function assertOwnRoot(root: string): void {
  let stat: Stats;
  try {
    stat = lstatSync(root);
  } catch {
    throw new Error('checkout root is unreadable');
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error('checkout root must be a real directory');
  }
  if (!owned(stat)) {
    throw new Error('checkout root must be owned by this user');
  }
}

export function readPrivateNamed<K extends string>(
  root: string,
  name: string,
  required: readonly K[],
  optional: readonly (readonly string[])[] = [],
): FileValues<K> {
  assertOwnRoot(root);
  const values: Readonly<Record<string, string>> = parseLiteral(
    readPrivateFile(join(root, name), name),
    name,
  );
  assertExactly(values, required, optional, name);
  for (const [key, value] of Object.entries<string>(values)) {
    if (value === '' && !EMPTY_ALLOWED.has(key)) {
      throw new Error(`${name}: ${key} must not be empty`);
    }
  }
  return values;
}

/** Descriptor-safe read of one role file from the canonical root, grammar and key set checked. */
export function readPrivateRole<R extends Role>(
  root: string,
  role: R,
): RoleValues<R> {
  return readPrivateNamed(
    root,
    ROLE_FILES[role],
    FILE_KEYS[role],
    OPTIONAL_KEYS[role],
  );
}
