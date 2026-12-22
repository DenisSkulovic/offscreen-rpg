import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';

/**
 * Replaces the content of files under `root` for the reads of one test, in memory (CFG-17). Files that are
 * not named are read as they are.
 */
export function editFiles(t, root, edits) {
  const files = new Map(
    Object.entries(edits).map(([name, bytes], ino) => [
      join(root, name),
      { bytes: Buffer.from(bytes), ino },
    ]),
  );
  const statOf = ({ bytes, ino }) => ({
    dev: -1,
    ino,
    size: bytes.length,
    isFile: () => true,
    isDirectory: () => false,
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
  const real = { lstat: fs.lstat, open: fs.open };
  const answer = (method, edited) => {
    t.mock.method(fs, method, (path, ...rest) => {
      const file = files.get(path);
      return file ? Promise.resolve(edited(file)) : real[method](path, ...rest);
    });
  };
  answer('lstat', statOf);
  answer('open', handleOf);
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
}
