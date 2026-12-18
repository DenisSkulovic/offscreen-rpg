import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { join, win32 } from 'node:path';

export class ReleaseValidationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const stripBom = new TextDecoder('utf-8', { fatal: true });
const keepBom = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * Strict UTF-8 decoding. A profile body keeps a leading BOM so its text
 * re-encodes to the exact reviewed bytes; JSON drops it.
 */
export function decodeUtf8Fatal(bytes: Buffer, bom: 'keep' | 'strip'): string {
  if (bytes.includes(0)) {
    throw new ReleaseValidationError('nul-byte', 'file contains a NUL byte');
  }
  try {
    return (bom === 'keep' ? keepBom : stripBom).decode(bytes);
  } catch {
    throw new ReleaseValidationError('invalid-utf8', 'file is not valid UTF-8');
  }
}

export async function readBoundedBytes(
  root: string,
  logicalPath: string,
  maxBytes: number,
): Promise<Buffer> {
  const unsafe = () =>
    new ReleaseValidationError(
      'unsafe-source-path',
      'profile source must be a contained regular file',
    );
  const parts = logicalPath.split('/');
  if (
    logicalPath.includes('\\') ||
    logicalPath.includes('\0') ||
    win32.parse(logicalPath).root !== '' ||
    parts.some((part) => part === '' || part === '.' || part === '..')
  ) {
    throw unsafe();
  }
  if (!(await lstat(root)).isDirectory() || (await realpath(root)) !== root) {
    throw unsafe();
  }

  let filePath = root;
  for (const [index, part] of parts.entries()) {
    filePath = join(filePath, part);
    const metadata = await lstat(filePath);
    if (
      index < parts.length - 1 ? !metadata.isDirectory() : !metadata.isFile()
    ) {
      throw unsafe();
    }
  }
  const expected = await lstat(filePath);
  if (!expected.isFile() || (await realpath(filePath)) !== filePath) {
    throw unsafe();
  }
  if (expected.size > maxBytes) {
    throw new ReleaseValidationError(
      'file-too-large',
      `file exceeds ${String(maxBytes)} bytes`,
    );
  }

  const handle = await open(
    filePath,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await handle.stat();
    if (
      !stat.isFile() ||
      stat.dev !== expected.dev ||
      stat.ino !== expected.ino
    ) {
      throw unsafe();
    }
    if (stat.size > maxBytes) {
      throw new ReleaseValidationError(
        'file-too-large',
        `file exceeds ${String(maxBytes)} bytes`,
      );
    }
    if (stat.size === 0) {
      throw new ReleaseValidationError('empty-file', 'file is empty');
    }
    const buffer = Buffer.alloc(maxBytes + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(
        buffer,
        offset,
        buffer.length - offset,
        offset,
      );
      if (bytesRead === 0) {
        break;
      }
      offset += bytesRead;
    }
    if (offset > maxBytes) {
      throw new ReleaseValidationError(
        'file-too-large',
        `file exceeds ${String(maxBytes)} bytes`,
      );
    }
    if (offset !== stat.size) {
      throw new ReleaseValidationError(
        'read-error',
        'file length changed while reading',
      );
    }
    return buffer.subarray(0, offset);
  } finally {
    await handle.close();
  }
}
