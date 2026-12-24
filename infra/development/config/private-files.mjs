// The private files of a checkout: exclusive creation and the literal KEY=value reader.
import {
  closeSync,
  constants,
  fchmodSync,
  lstatSync,
  openSync,
  writeSync,
} from 'node:fs';
import process from 'node:process';
import { join } from 'node:path';
import { readPrivateFile } from '../host-identity.mjs';
import { EMPTY_ALLOWED, ROLE_FILES } from './role-files.mjs';

export function exists(path) {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

/** Exclusive no-follow create with an exact final mode (independent of umask). */
export function writeExclusive(path, text, mode) {
  const fd = openSync(
    path,
    constants.O_WRONLY |
      constants.O_CREAT |
      constants.O_EXCL |
      constants.O_NOFOLLOW,
    mode,
  );
  try {
    fchmodSync(fd, mode);
    writeSync(fd, text);
  } finally {
    closeSync(fd);
  }
}

export function privateDir(path, label) {
  let stat;
  try {
    stat = lstatSync(path);
  } catch {
    throw new Error(`${label} is missing or unreadable`);
  }
  if (!stat.isDirectory() || stat.isSymbolicLink())
    throw new Error(`${label} must be a real directory`);
  if (typeof process.getuid === 'function' && stat.uid !== process.getuid())
    throw new Error(`${label} must be owned by this user`);
  return stat;
}

export function serialize(values) {
  return `${Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')}\n`;
}

/** Literal `KEY=value` lines only; no duplicates, quotes, interpolation, comments, escapes or whitespace. */
function parseLiteral(text, label) {
  if (text.includes('\0') || text.includes('\r'))
    throw new Error(`${label} contains forbidden characters`);
  if (!text.endsWith('\n') || text.endsWith('\n\n'))
    throw new Error(`${label} must be literal KEY=value lines`);
  const values = {};
  for (const line of text.slice(0, -1).split('\n')) {
    const match = /^([A-Z][A-Z0-9_]*)=([^\s"'`$#\\]*)$/.exec(line);
    if (!match) throw new Error(`${label} must be literal KEY=value lines`);
    if (Object.hasOwn(values, match[1]))
      throw new Error(`${label} must not repeat a key`);
    values[match[1]] = match[2];
  }
  return values;
}

export function readPrivateNamed(root, name, keys) {
  let rootStat;
  try {
    rootStat = lstatSync(root);
  } catch {
    throw new Error('checkout root is unreadable');
  }
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink())
    throw new Error('checkout root must be a real directory');
  if (typeof process.getuid === 'function' && rootStat.uid !== process.getuid())
    throw new Error('checkout root must be owned by this user');
  const values = parseLiteral(readPrivateFile(join(root, name), name), name);
  const actual = Object.keys(values).sort();
  if (
    !keys.some(
      (set) => JSON.stringify(actual) === JSON.stringify([...set].sort()),
    )
  )
    throw new Error(`${name} must contain exactly the expected keys`);
  for (const [key, value] of Object.entries(values)) {
    if (value === '' && !EMPTY_ALLOWED.has(key))
      throw new Error(`${name}: ${key} must not be empty`);
  }
  return values;
}

/** Descriptor-safe read of one role file from the canonical root, grammar and key set checked. */
export function readPrivateRole(root, role, keys) {
  return readPrivateNamed(root, ROLE_FILES[role], keys);
}
