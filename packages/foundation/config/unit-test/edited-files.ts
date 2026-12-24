import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, join } from 'node:path';

import { atCaseEnd } from '@offscreen/config/case-end';

/** A file's bytes, `undefined` for a folder that only holds one, `null` when removed. */
type Content = Buffer | null | undefined;
type Edits = Readonly<Record<string, string | Uint8Array | null>>;
type Method = (...args: unknown[]) => unknown;

const statOf = (name: string, bytes: Buffer | undefined, ino: number) => ({
  name,
  dev: -1,
  ino,
  size: bytes?.length ?? 0,
  isFile: () => bytes !== undefined,
  isDirectory: () => bytes === undefined,
  isSymbolicLink: () => false,
});

/** An option of a call to node:fs, whose types are not known here. */
const optionOf = (options: unknown, name: string): unknown =>
  typeof options === 'object' && options !== null
    ? Reflect.get(options, name)
    : undefined;

/** As an asynchronous function of Node: what `read` throws is a rejection. */
const promised = <T>(read: () => T): Promise<T> =>
  new Promise((resolve) => {
    resolve(read());
  });

/** Every named path, and each folder above one that does not exist. */
function entriesOf(root: string, edits: Edits): Map<string, Content> {
  const entries = new Map<string, Content>();
  for (const [name, content] of Object.entries(edits)) {
    const path = join(root, name);
    entries.set(path, content === null ? null : Buffer.from(content));
    for (let at = dirname(path); at.startsWith(root); at = dirname(at)) {
      if (content !== null && !fs.existsSync(at)) {
        entries.set(at, undefined);
      }
    }
  }
  return entries;
}

/**
 * Replaces files under `root` for the reads of one test, in memory (CFG-17); `null` removes one.
 * What is not named is read as it is.
 * @public Only tests of other packages use it.
 */
export function editFiles(root: string, edits: Edits): void {
  const entries = entriesOf(join(root, '.'), edits);
  const paths = [...entries.keys()];
  const originals: [target: object, method: string, original: unknown][] = [];
  // Node's types say its functions are read-only.
  const replace = (target: object, method: string, replacement: Method) => {
    originals.push([target, method, Reflect.get(target, method)]);
    Reflect.set(target, method, replacement);
  };
  /** Answers a named path from its bytes and everything else from the real function. */
  const answer = (
    target: object,
    method: string,
    edited: (bytes: Content, path: string, ...rest: unknown[]) => unknown,
  ) => {
    const original: unknown = Reflect.get(target, method);
    if (typeof original !== 'function') {
      throw new TypeError(`${method} is not a function of node:fs`);
    }
    replace(target, method, (path, ...rest) =>
      typeof path === 'string' && entries.has(path)
        ? edited(entries.get(path), path, ...rest)
        : Reflect.apply(original, target, [path, ...rest]),
    );
  };
  const stat = (bytes: Content, path: string) => {
    if (bytes === null) {
      throw Object.assign(new Error(`ENOENT: no such file, '${path}'`), {
        code: 'ENOENT',
      });
    }
    return statOf(path, bytes, paths.indexOf(path));
  };
  const fileAt = (bytes: Content, path: string): Buffer => {
    stat(bytes, path);
    if (!bytes) {
      throw Object.assign(new Error(`EISDIR: a folder, '${path}'`), {
        code: 'EISDIR',
      });
    }
    return bytes;
  };
  answer(fs, 'existsSync', (bytes) => bytes !== null);
  answer(fs, 'lstatSync', stat);
  answer(fs, 'readFileSync', (bytes, path, options) => {
    const file = fileAt(bytes, path);
    const encoding =
      typeof options === 'string' ? options : optionOf(options, 'encoding');
    return typeof encoding === 'string' && Buffer.isEncoding(encoding)
      ? file.toString(encoding)
      : Buffer.from(file);
  });
  answer(fs.promises, 'lstat', (bytes, path) =>
    promised(() => stat(bytes, path)),
  );
  answer(fs.promises, 'open', (bytes, path) =>
    promised(() => {
      const file = fileAt(bytes, path);
      return {
        stat: () => Promise.resolve(stat(bytes, path)),
        read: (
          buffer: Buffer,
          offset: number,
          length: number,
          position: number,
        ) =>
          Promise.resolve({
            bytesRead: file.copy(buffer, offset, position, position + length),
          }),
        close: () => Promise.resolve(),
      };
    }),
  );
  const { readdirSync } = fs;
  replace(fs, 'readdirSync', (path, options) => {
    const folder = join(String(path), '.');
    const inside = paths.filter((at) => dirname(at) === folder);
    if (inside.length === 0) {
      return Reflect.apply(readdirSync, fs, [path, options]);
    }
    const real =
      entries.has(folder) || !fs.existsSync(folder)
        ? []
        : readdirSync(folder, { withFileTypes: true });
    const listed = [
      ...real.filter(({ name }) => !inside.includes(join(folder, name))),
      ...inside
        .filter((at) => entries.get(at) !== null)
        .map((at) =>
          statOf(at.slice(folder.length + 1), entries.get(at) ?? undefined, 0),
        ),
    ].sort((a, b) => (a.name < b.name ? -1 : 1));
    return optionOf(options, 'withFileTypes') === true
      ? listed
      : listed.map(({ name }) => name);
  });
  syncBuiltinESMExports();
  atCaseEnd(() => {
    for (const [target, method, original] of originals.reverse()) {
      Reflect.set(target, method, original);
    }
    syncBuiltinESMExports();
  });
}
