import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import { test } from 'vitest';
import { SourceFileClient, type FileSystem } from './source-file.client.js';

type Facts = Awaited<ReturnType<FileSystem['lstat']>>;
type Kind = 'file' | 'directory' | 'link' | 'socket';

const facts = (kind: Kind, over: Partial<Facts> = {}): Facts => ({
  isFile: () => kind === 'file',
  isDirectory: () => kind === 'directory',
  isSymbolicLink: () => kind === 'link',
  size: 0,
  dev: 1,
  ino: 1,
  ...over,
});

/**
 * One file `/source/notes/entry.md` as the file system shows it: when it is found, once it is open
 * and when it is read, at most `chunk` bytes at a time.
 */
function source(
  body: string,
  {
    folder = 'directory',
    found = facts('file', { size: body.length }),
    opened = found,
    canonical = '/source/notes/entry.md',
    chunk = 1024,
  }: {
    folder?: Kind;
    found?: Facts;
    opened?: Facts;
    canonical?: string;
    chunk?: number;
  } = {},
) {
  const events: string[] = [];
  const flags: number[] = [];
  const bytes = Buffer.from(body);
  const client = new SourceFileClient({
    lstat: (path) => {
      events.push(`lstat ${path}`);
      return Promise.resolve(path.endsWith('.md') ? found : facts(folder));
    },
    realpath: () => Promise.resolve(canonical),
    open: (path, flag) => {
      events.push(`open ${path}`);
      flags.push(flag);
      return Promise.resolve({
        stat: () => Promise.resolve(opened),
        read: (buffer, offset, length, position) =>
          Promise.resolve({
            bytesRead: bytes.copy(
              buffer,
              offset,
              position,
              position + Math.min(length, chunk),
            ),
          }),
        close: () => {
          events.push('close');
          return Promise.resolve();
        },
      });
    },
  });
  const read = (maximumBytes = 1024, path = 'notes/entry.md') =>
    client.readFile('/source', path, maximumBytes);
  return { read, events, flags };
}

test('CPK-18 a regular file is read whole, in as many reads as it takes, and closed', async () => {
  const { read, events, flags } = source('alpha-beta', { chunk: 3 });
  assert.equal((await read()).toString('utf8'), 'alpha-beta');
  assert.deepEqual(events, [
    'lstat /source/notes',
    'lstat /source/notes/entry.md',
    'open /source/notes/entry.md',
    'close',
  ]);
  // Opened for reading, following no link and waiting for no pipe.
  assert.deepEqual(flags, [
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ]);
});

test('CPK-29 a file at the byte limit is read, and one byte more is refused before it is opened', async () => {
  assert.equal((await source('12345').read(5)).length, 5);
  const { read, events } = source('123456');
  await assert.rejects(read(5), /exceeds byte limit of 5/);
  assert.ok(!events.some((event) => event.startsWith('open')));
});

test('CPK-29 a limit that is no whole number of bytes is refused', async () => {
  const { read, events } = source('');
  for (const limit of [-1, 1.5, Number.NaN, Infinity]) {
    await assert.rejects(read(limit), /byte limit is invalid/);
  }
  assert.deepEqual(events, []);
  assert.equal((await read(0)).length, 0);
});

test('CPK-18 CPK-28 a link, a folder or a device is never opened, wherever it stands in the path', async () => {
  for (const [options, reason] of [
    [{ found: facts('link') }, /rejects symbolic link/],
    [{ found: facts('directory') }, /requires a regular file/],
    [{ found: facts('socket') }, /requires a regular file/],
    [{ folder: 'link' }, /rejects symbolic link/],
    [{ folder: 'file' }, /requires intermediate directories/],
    [{ canonical: '/source/other/entry.md' }, /escapes source directory/],
  ] as const) {
    const { read, events } = source('body', options);
    await assert.rejects(read(), reason);
    assert.ok(!events.some((event) => event.startsWith('open')));
  }
  await assert.rejects(source('body').read(1024, '../entry.md'));
});

test('CPK-18 a file replaced between the check and the opening is refused and closed', async () => {
  const size = 4;
  for (const [opened, reason] of [
    [facts('file', { size, ino: 2 }), /file identity changed/],
    [facts('file', { size, dev: 2 }), /file identity changed/],
    [facts('socket', { size }), /requires a regular file/],
    [facts('file', { size: 1025 }), /exceeds byte limit/],
  ] as const) {
    const { read, events } = source('body', { opened });
    await assert.rejects(read(), reason);
    assert.equal(events.at(-1), 'close');
  }
});

test('CPK-18 a file that grows or shrinks while it is read is refused and closed', async () => {
  for (const size of [3, 5]) {
    const { read, events } = source('body', {
      opened: facts('file', { size }),
    });
    await assert.rejects(read(), /changed size while reading/);
    assert.equal(events.at(-1), 'close');
  }
});
