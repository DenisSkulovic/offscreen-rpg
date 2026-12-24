import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, join } from 'node:path';

import { atCaseEnd } from './case-end.mjs';

const statOf = (name, bytes, ino) => ({
  name,
  dev: -1,
  ino,
  size: bytes?.length ?? 0,
  isFile: () => bytes !== undefined,
  isDirectory: () => bytes === undefined,
  isSymbolicLink: () => false,
});

/** Every named path: a file's bytes, `undefined` for a folder that only holds one, `null` when removed. */
function entriesOf(root, edits) {
  const entries = new Map();
  for (const [name, content] of Object.entries(edits)) {
    const path = join(root, name);
    entries.set(path, content === null ? null : Buffer.from(content));
    for (let at = dirname(path); at.startsWith(root); at = dirname(at))
      if (content !== null && !fs.existsSync(at)) entries.set(at, undefined);
  }
  return entries;
}

/**
 * Replaces files under `root` for the reads of one test, in memory (CFG-17); `null` removes one.
 * What is not named is read as it is.
 * @public Only tests of other packages use it.
 */
export function editFiles(root, edits) {
  const entries = entriesOf(join(root, '.'), edits);
  const paths = [...entries.keys()];
  const originals = [];
  const replace = (target, method, replacement) => {
    originals.push([target, method, target[method]]);
    target[method] = replacement;
  };
  /** Answers a named path from its bytes and everything else from the real function. */
  const answer = (target, method, edited) => {
    const original = target[method];
    replace(target, method, (path, ...rest) =>
      entries.has(path)
        ? edited(entries.get(path), path, ...rest)
        : original.call(target, path, ...rest),
    );
  };
  const stat = (bytes, path) => {
    if (bytes === null)
      throw Object.assign(new Error(`ENOENT: no such file, '${path}'`), {
        code: 'ENOENT',
      });
    return statOf(path, bytes, paths.indexOf(path));
  };
  answer(fs, 'existsSync', (bytes) => bytes !== null);
  answer(fs, 'lstatSync', stat);
  answer(fs, 'readFileSync', (bytes, path, options) => {
    stat(bytes, path);
    const encoding = options?.encoding ?? options;
    return encoding ? bytes.toString(encoding) : Buffer.from(bytes);
  });
  answer(fs.promises, 'lstat', async (bytes, path) => stat(bytes, path));
  answer(fs.promises, 'open', async (bytes, path) => {
    const stats = stat(bytes, path);
    return {
      stat: async () => stats,
      read: async (buffer, offset, length, position) => ({
        bytesRead: bytes.copy(buffer, offset, position, position + length),
      }),
      close: () => Promise.resolve(),
    };
  });
  const { readdirSync } = fs;
  replace(fs, 'readdirSync', (path, options) => {
    const folder = join(path, '.');
    const inside = paths.filter((at) => dirname(at) === folder);
    if (inside.length === 0) return readdirSync(path, options);
    const real =
      entries.has(folder) || !fs.existsSync(folder)
        ? []
        : readdirSync(folder, { withFileTypes: true });
    const listed = [
      ...real.filter(({ name }) => !inside.includes(join(folder, name))),
      ...inside
        .filter((at) => entries.get(at) !== null)
        .map((at) => statOf(at.slice(folder.length + 1), entries.get(at))),
    ].sort((a, b) => (a.name < b.name ? -1 : 1));
    return options?.withFileTypes ? listed : listed.map(({ name }) => name);
  });
  syncBuiltinESMExports();
  atCaseEnd(() => {
    for (const [target, method, original] of originals.reverse())
      target[method] = original;
    syncBuiltinESMExports();
  });
}
