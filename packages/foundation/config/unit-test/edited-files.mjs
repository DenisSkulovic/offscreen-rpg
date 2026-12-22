import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, join } from 'node:path';

const absent = (path) =>
  Object.assign(new Error(`ENOENT: no such file or directory, '${path}'`), {
    code: 'ENOENT',
  });

const statOf = ({ name, bytes, ino }) => ({
  name,
  dev: -1,
  ino,
  size: bytes?.length ?? 0,
  isFile: () => bytes !== undefined,
  isDirectory: () => bytes === undefined,
  isSymbolicLink: () => false,
});

const handleOf = (file) => ({
  stat: () => Promise.resolve(statOf(file)),
  read: (buffer, offset, length, position) =>
    Promise.resolve({
      bytesRead: file.bytes.copy(buffer, offset, position, position + length),
    }),
  close: () => Promise.resolve(),
});

/** Every named path: a file with its `bytes`, a folder that holds one (no `bytes`), or `null` when removed. */
function entriesOf(root, edits) {
  const entries = new Map();
  const add = (path, entry) =>
    entries.set(path, entry && { ...entry, ino: entries.size });
  for (const [name, content] of Object.entries(edits)) {
    const path = join(root, name);
    if (content === null) {
      add(path, null);
      continue;
    }
    add(path, { bytes: Buffer.from(content) });
    for (let at = dirname(path); at.startsWith(root); at = dirname(at)) {
      if (!fs.existsSync(at)) add(at, {});
    }
  }
  return entries;
}

/**
 * Replaces files under `root` for the reads of one test, in memory (CFG-17); `null` removes one.
 * What is not named is read as it is.
 * @public Only tests of other packages use it.
 */
export function editFiles(t, root, edits) {
  const entries = entriesOf(join(root, '.'), edits);
  const { existsSync, readdirSync } = fs;
  /** Answers a named path from its entry and everything else from the real function. */
  const answer = (target, method, edited) => {
    const original = target[method];
    t.mock.method(target, method, (path, ...rest) => {
      const entry = entries.get(path);
      if (entry === undefined) return original.call(target, path, ...rest);
      return edited(entry, path, ...rest);
    });
  };
  const named = (edited) => (entry, path, options) => {
    if (entry === null) throw absent(path);
    return edited(entry, options);
  };
  const later = (edited) => async (entry, path) => named(edited)(entry, path);
  answer(fs, 'existsSync', (entry) => entry !== null);
  answer(fs, 'lstatSync', named(statOf));
  answer(
    fs,
    'readFileSync',
    named(({ bytes }, options) => {
      const encoding = options?.encoding ?? options;
      return typeof encoding === 'string'
        ? bytes.toString(encoding)
        : Buffer.from(bytes);
    }),
  );
  answer(fs.promises, 'lstat', later(statOf));
  answer(fs.promises, 'open', later(handleOf));
  t.mock.method(fs, 'readdirSync', (path, options) => {
    const folder = join(String(path), '.').replace(/(.)\/$/, '$1');
    const inside = [...entries].filter(([at]) => dirname(at) === folder);
    if (inside.length === 0) return readdirSync(path, options);
    const listed = new Map(
      existsSync(folder)
        ? readdirSync(folder, { withFileTypes: true }).map((entry) => [
            entry.name,
            entry,
          ])
        : [],
    );
    for (const [at, entry] of inside) {
      const name = at.slice(folder.length + 1);
      if (entry === null) listed.delete(name);
      else listed.set(name, statOf({ ...entry, name }));
    }
    const names = [...listed.keys()].sort();
    return options?.withFileTypes
      ? names.map((name) => listed.get(name))
      : names;
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
}
